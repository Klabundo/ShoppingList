const axios = require('axios');
const db = require('./db/init');

function filterLastNTrips(items, n = 2, gapHours = 4) {
  if (items.length === 0) return [];
  let trips = [];
  let currentTrip = [items[0]];

  for (let i = 1; i < items.length; i++) {
    const prevTime = new Date(items[i-1].checked_at).getTime();
    const currTime = new Date(items[i].checked_at).getTime();
    const diffHours = (currTime - prevTime) / (1000 * 60 * 60);

    if (diffHours > gapHours) {
      // Only keep trips with more than 5 items
      if (currentTrip.length > 5) {
        trips.push(currentTrip);
      }
      currentTrip = [items[i]];
    } else {
      currentTrip.push(items[i]);
    }
  }
  if (currentTrip.length > 5) {
    trips.push(currentTrip);
  }

  // Only take the last n trips
  const recentTrips = trips.slice(-n);
  return recentTrips.flat();
}

function groupItemsByTime(items, maxSeconds = 5) {
  if (items.length === 0) return [];
  let grouped = [];
  let currentGroup = [items[0]];

  for (let i = 1; i < items.length; i++) {
    const prevTime = new Date(currentGroup[0].checked_at).getTime();
    const currTime = new Date(items[i].checked_at).getTime();
    const diffSecs = (currTime - prevTime) / 1000;

    if (diffSecs <= maxSeconds) {
      currentGroup.push(items[i]);
    } else {
      grouped.push(currentGroup);
      currentGroup = [items[i]];
    }
  }
  grouped.push(currentGroup);
  return grouped;
}

function getOllamaUrl(customUrl) {
  if (customUrl) {
    let baseUrl = customUrl.replace(/\/+$/, '');
    if (!baseUrl.endsWith('/api/generate')) {
      baseUrl = `${baseUrl}/api/generate`;
    }
    return baseUrl;
  }
  return process.env.OLLAMA_URL || 'http://localhost:11434/api/generate';
}

/**
 * Trigger optimization.
 * This looks at all completed items in a list, sorted by their checked_at timestamp.
 * It sends this chronological flow to Ollama, asking it to suggest a new zone order
 * that minimizes walking back and forth.
 */
async function optimizeListZones(listId, model = 'qwen:30b', ollamaUrl = null) {
  console.log(`[Optimizer] Starting optimization for list: ${listId} using model: ${model}`);

  // 1. Get all checked items ordered by time
  const rawCheckedItems = db.prepare(`
    SELECT name, zone, checked_at
    FROM items
    WHERE list_id = ? AND checked = 1 AND checked_at IS NOT NULL
    ORDER BY checked_at ASC
  `).all(listId);

  const checkedItems = filterLastNTrips(rawCheckedItems, 2, 4);

  if (checkedItems.length < 5) {
     console.log(`[Optimizer] Not enough checked items in the last 2 trips (${checkedItems.length}) to optimize.`);
     return;
  }

  // 2. Get current zones
  const currentZones = db.prepare(`
    SELECT zone_name FROM zones_order WHERE list_id = ? ORDER BY sort_order ASC
  `).all(listId).map(z => z.zone_name);

  // 3. Prepare prompt
  const groupedItems = groupItemsByTime(checkedItems, 5);
  const journey = groupedItems.map((group, idx) => {
    const itemNames = group.map(i => `${i.name} (${i.zone})`).join(', ');
    return `${idx + 1}. Gleichzeitig abgehakt: ${itemNames}`;
  }).join('\n');
  const zonesList = currentZones.join(', ');

  const knowledgeRecord = db.prepare(`SELECT knowledge_text FROM ai_knowledge WHERE list_id = ? AND trip_id = 'global'`).get(listId);
  const currentKnowledge = knowledgeRecord ? knowledgeRecord.knowledge_text : "Noch keine Erkenntnisse gespeichert.";
  const contextSection = knowledgeRecord ? `\nHistorisches Wissen über das Layout:\n\`\`\`text\n${currentKnowledge}\n\`\`\`\nBitte beziehe diese Informationen in deine Optimierung ein.` : "";

  const prompt = `
Du bist ein Datenanalyst für Supermarkt-Layouts. Hier ist der zeitliche Ablauf, wie ein Nutzer beim letzten Einkauf Artikel abgehakt hat (in chronologischer Reihenfolge, von Anfang bis Ende). Artikel, die innerhalb von 5 Sekunden abgehakt wurden, werden als "Gleichzeitig abgehakt" gruppiert.

${journey}${contextSection}

Die aktuell verfügbaren Kategorien/Zonen sind:
${zonesList}

Deine Aufgaben:
1. Erstelle eine optimierte Reihenfolge dieser Kategorien, basierend darauf, wann die meisten Artikel der jeweiligen Kategorie abgehakt wurden.
2. Identifiziere Artikel, die völlig außerhalb ihrer typischen Zone abgehakt wurden (z. B. "Milch" wurde ganz am Anfang bei "Obst & Gemüse" abgehakt). Weise diesen Artikeln eine passendere Kategorie aus der Liste zu, damit der Nutzer beim nächsten Mal nicht mehr kreuz und quer laufen muss. SEI HIERBEI SEHR KONSERVATIV! Behalte logische Waren-Gruppen (wie Äpfel und Ananas) nach Möglichkeit immer in derselben Kategorie, auch wenn sie einmal etwas abweichend abgehakt wurden. Schlage einen Wechsel nur vor, wenn ein Artikel offensichtlich und systematisch in der völlig falschen Kategorie eingeordnet ist. Berücksichtige, dass manchmal Artikel auch vergessen und später geholt wurden.

Antworte **AUSSCHLIESSLICH** in folgendem validen JSON-Format. Keine anderen Wörter, kein Markdown (z.B. keine \`\`\`json Blöcke), keine Erklärungen:
{
  "zoneOrder": ["Kategorie 1", "Kategorie 2", ...],
  "itemReassignments": [{"itemName": "Artikelname", "newZone": "Kategorie X"}]
}
  `.trim();

  // 4. Call Ollama
  try {
    const finalUrl = getOllamaUrl(ollamaUrl);
    console.log(`[Optimizer] Requesting AI optimization from ${finalUrl}...`);
    const response = await axios.post(finalUrl, {
      model: model,
      prompt: prompt,
      stream: false,
      format: "json"
    });

    let output = response.data.response.trim();
    console.log("[Optimizer] AI Response:", output);

    // Sometimes models wrap in markdown anyway
    if (output.startsWith("\`\`\`json")) {
       output = output.replace(/^\`\`\`json/, "").replace(/\`\`\`$/, "").trim();
    }

    // 5. Parse and update DB
    let result;
    try {
      result = JSON.parse(output);
    } catch (e) {
      console.error("[Optimizer] Failed to parse AI JSON response:", e.message);
      return;
    }

    const aiOrder = result.zoneOrder || [];
    const reassignments = result.itemReassignments || [];

    // Filter valid zones
    const newOrder = aiOrder.map(s => s.trim()).filter(s => currentZones.includes(s));

    // Add any missing zones to the end
    currentZones.forEach(z => {
      if (!newOrder.includes(z)) {
        newOrder.push(z);
      }
    });

    console.log("[Optimizer] Final applied order:", newOrder);

    // Strike system logic
    const listData = db.prepare('SELECT settings FROM lists WHERE id = ?').get(listId);
    let settings = {};
    if (listData && listData.settings) {
      try {
        settings = JSON.parse(listData.settings);
      } catch (e) {}
    }

    if (!settings.reassignmentStrikes) {
      settings.reassignmentStrikes = {};
    }

    // Use the timestamp of the FIRST checked item to represent this unique shopping "trip"
    // Extract just the Date part (YYYY-MM-DD) so it groups nearby checks naturally
    let tripId = 'unknown';
    if (checkedItems && checkedItems.length > 0 && checkedItems[checkedItems.length - 1].checked_at) {
      tripId = new Date(checkedItems[checkedItems.length - 1].checked_at).toISOString().split('T')[0];
    }

    const finalReassignments = [];

    reassignments.forEach((reassignment) => {
      if (reassignment.itemName && currentZones.includes(reassignment.newZone)) {
        const itemKey = reassignment.itemName.toLowerCase();
        const existingStrike = settings.reassignmentStrikes[itemKey];

        if (existingStrike && existingStrike.suggestedZone === reassignment.newZone) {
          if (existingStrike.tripId !== tripId) {
            existingStrike.strikeCount = (existingStrike.strikeCount || 1) + 1;
            existingStrike.tripId = tripId; // Update to latest trip

            // Require 2 previous strikes (meaning this is the 3rd time, or 2nd time depending on preference - user asked for 2, so let's trigger on 2nd time: meaning existingStrike + this new one = 2. So if count is 2, we change)
            if (existingStrike.strikeCount >= 2) {
              finalReassignments.push(reassignment);
              delete settings.reassignmentStrikes[itemKey];
              console.log(`[Optimizer] Strike threshold reached for: ${reassignment.itemName} -> ${reassignment.newZone} (migrating)`);
            } else {
              console.log(`[Optimizer] Strike count increased for: ${reassignment.itemName} -> ${reassignment.newZone} (now ${existingStrike.strikeCount})`);
            }
          }
        } else {
          // Record the first strike
          settings.reassignmentStrikes[itemKey] = {
            tripId: tripId,
            suggestedZone: reassignment.newZone,
            timestamp: new Date().toISOString(),
            strikeCount: 1
          };
          console.log(`[Optimizer] Strike recorded for: ${reassignment.itemName} -> ${reassignment.newZone} (needs 1 more trip)`);
        }
      }
    });

    db.prepare('UPDATE lists SET settings = ? WHERE id = ?').run(JSON.stringify(settings), listId);

    console.log("[Optimizer] Final Reassignments to Apply:", finalReassignments);

    const stmtUpdateZoneOrder = db.prepare('UPDATE zones_order SET sort_order = ? WHERE list_id = ? AND zone_name = ?');
    const stmtUpdateItemZone = db.prepare('UPDATE items SET zone = ? WHERE list_id = ? AND name = ?');

    db.transaction(() => {
       // 1. Update Zone Order
       newOrder.forEach((zoneName, index) => {
         stmtUpdateZoneOrder.run(index, listId, zoneName);
       });

       // 2. Update Item Zones (re-assignment based on learning)
       finalReassignments.forEach((reassignment) => {
          stmtUpdateItemZone.run(reassignment.newZone, listId, reassignment.itemName);
       });
    })();

    console.log("[Optimizer] Done.");

  } catch (error) {
    console.error("[Optimizer] Failed to run optimization:", error.message);
  }
}

// Function to classify a single new item (can be called synchronously when adding)
async function classifyItem(itemName, model = 'qwen:30b', ollamaUrl = null, availableZones = null, contextItems = '', knownItems = []) {
  const defaultZones = ['Eingang / Obst & Gemüse', 'Kühlregal', 'Tiefkühl', 'Getränke', 'Kasse / Unbekannt'];
  const zonesToUse = availableZones && availableZones.length > 0 ? availableZones : defaultZones;

  const contextStr = contextItems ? `Zur Orientierung, hier sind einige bereits einsortierte Artikel. Sortiere Artikel primär nach logischen, warenkundlichen Kategorien. (z. B. wenn du weißt, wo Ananas liegt, lege Äpfel im Zweifel in dieselbe Kategorie):\n${contextItems}\n\n` : '';
  const knownItemsStr = knownItems.length > 0 ? `Bekannte Artikelnamen (verwende nach Möglichkeit einen dieser Namen für "newName", falls er semantisch passt, z.B. "Möhren" -> "Karotte"): ${knownItems.join(', ')}\n\n` : '';

  const prompt = `
${contextStr}${knownItemsStr}Ordne den Artikel "${itemName}" einer der folgenden Supermarkt-Kategorien zu.
Falls der Artikelname ungeschickt formatiert ist oder unnötige Beschreibungen enthält (z. B. "reife banane zerdrückt"), korrigiere den Namen auf eine saubere, standardisierte Form (z. B. "Banane"). Andernfalls behalte den Originalnamen bei.

Verfügbare Kategorien: ${zonesToUse.join(', ')}

Antworte **AUSSCHLIESSLICH** in folgendem validen JSON-Format. Keine anderen Wörter, kein Markdown, keine Erklärungen:
{
  "zone": "Exakter Kategoriename",
  "newName": "Bereinigter Artikelname"
}
  `.trim();

  try {
    const finalUrl = getOllamaUrl(ollamaUrl);
    const response = await axios.post(finalUrl, {
      model: model,
      prompt: prompt,
      stream: false,
      format: "json"
    });

    let output = response.data.response.trim();
    if (output.startsWith("\`\`\`json")) {
       output = output.replace(/^\`\`\`json/, "").replace(/\`\`\`$/, "").trim();
    }
    if (output.startsWith("\`\`\`")) {
       output = output.replace(/^\`\`\`/, "").replace(/\`\`\`$/, "").trim();
    }

    let result;
    try {
      result = JSON.parse(output);
    } catch (e) {
      // Fallback fallback if JSON fails
      let answer = output;
      const matched = zonesToUse.find(z => answer.includes(z));
      return { zone: matched || 'Kasse / Unbekannt', newName: itemName };
    }

    let zone = result.zone || 'Kasse / Unbekannt';
    if (!zonesToUse.includes(zone)) {
       const matched = zonesToUse.find(z => zone.includes(z));
       zone = matched || 'Kasse / Unbekannt';
    }
    let newName = result.newName || itemName;

    return { zone, newName };
  } catch (error) {
    console.log("[Ollama] Fallback for item classification used due to error");
    return { zone: 'Kasse / Unbekannt', newName: itemName }; // fallback
  }
}

async function classifyItemsBulk(itemNames, model = 'qwen:30b', ollamaUrl = null, availableZones = null, contextItems = '', knownItems = []) {
  const defaultZones = ['Eingang / Obst & Gemüse', 'Kühlregal', 'Tiefkühl', 'Getränke', 'Kasse / Unbekannt'];
  const zonesToUse = availableZones && availableZones.length > 0 ? availableZones : defaultZones;

  const contextStr = contextItems ? `Zur Orientierung, hier sind einige bereits einsortierte Artikel. Sortiere die neuen Artikel primär nach logischen, warenkundlichen Kategorien. (z. B. wenn du weißt, wo Ananas liegt, lege Äpfel im Zweifel in dieselbe Kategorie):\n${contextItems}\n\n` : '';
  const knownItemsStr = knownItems.length > 0 ? `Bekannte Artikelnamen (verwende nach Möglichkeit einen dieser Namen für "newName", falls er semantisch passt, z.B. "Möhren" -> "Karotte"): ${knownItems.join(', ')}\n\n` : '';

  const itemsList = itemNames.map((name, idx) => `${idx + 1}. ${name}`).join('\n');
  const prompt = `
${contextStr}${knownItemsStr}Ordne die folgenden Artikel in die entsprechenden Supermarkt-Kategorien ein.
Falls ein Artikelname ungeschickt formatiert ist oder unnötige Beschreibungen enthält (z. B. "reife banane zerdrückt"), korrigiere den Namen im Feld "newName" auf eine saubere, standardisierte Form (z. B. "Banane"). Andernfalls übernimm den Originalnamen in "newName".

Verfügbare Kategorien: ${zonesToUse.join(', ')}

Artikel:
${itemsList}

Antworte **AUSSCHLIESSLICH** in folgendem validen JSON-Format. Keine anderen Wörter, kein Markdown (z.B. keine \`\`\`json Blöcke), keine Erklärungen:
{
  "classifications": [{"originalName": "Exakter Originalname", "newName": "Bereinigter Name", "zone": "Kategorie"}]
}
  `.trim();

  try {
    const finalUrl = getOllamaUrl(ollamaUrl);
    console.log(`[Bulk Classification] Requesting AI classification for ${itemNames.length} items from ${finalUrl}...`);
    const response = await axios.post(finalUrl, {
      model: model,
      prompt: prompt,
      stream: false,
      format: "json"
    });

    let output = response.data.response.trim();
    if (output.startsWith("\`\`\`json")) {
       output = output.replace(/^\`\`\`json/, "").replace(/\`\`\`$/, "").trim();
    }
    if (output.startsWith("\`\`\`")) {
       output = output.replace(/^\`\`\`/, "").replace(/\`\`\`$/, "").trim();
    }

    let classifications = [];
    try {
      let result = JSON.parse(output);
      classifications = result.classifications || [];
    } catch (e) {
      console.error("[Bulk Classification] Failed to parse AI JSON response natively:", e.message);
      // Fallback: try to extract JSON array using Regex if it wrapped it weirdly
      const match = output.match(/\[\s*\{.*\}\s*\]/s);
      if (match) {
         try {
           classifications = JSON.parse(match[0]);
         } catch (err) {}
      }
    }

    if (!Array.isArray(classifications)) classifications = [];

    // Clean up valid zones
    return classifications.map(c => {
      let zone = String(c.zone || 'Kasse / Unbekannt');
      if (!zonesToUse.includes(zone)) {
         const matched = zonesToUse.find(z => zone.includes(z));
         zone = matched || 'Kasse / Unbekannt';
      }
      return {
        originalName: String(c.originalName || c.itemName || ''),
        newName: String(c.newName || c.originalName || c.itemName || ''),
        zone
      };
    });

  } catch (error) {
    console.error("[Bulk Classification] Fallback for item classification used due to error", error.message);
    return [];
  }
}

async function analyzeShoppingTrip(listId, model = 'qwen:30b', ollamaUrl = null) {
  console.log(`[Analyzer] Starting analysis for list: ${listId} using model: ${model}`);

  const rawCheckedItems = db.prepare(`
    SELECT name, zone, checked_at
    FROM items
    WHERE list_id = ? AND checked = 1 AND checked_at IS NOT NULL
    ORDER BY checked_at ASC
  `).all(listId);

  const checkedItems = filterLastNTrips(rawCheckedItems, 2, 4);

  if (checkedItems.length < 2) {
    return "Nicht genug abgehakte Artikel in den letzten 2 Einkäufen für eine Analyse vorhanden (mindestens 2 benötigt).";
  }

  // Calculate time deltas
  const groupedItems = groupItemsByTime(checkedItems, 5);

  const journeyWithDeltas = groupedItems.map((group, idx) => {
    let deltaText = "";
    if (idx > 0) {
      const prevTime = new Date(groupedItems[idx - 1][0].checked_at).getTime();
      const currTime = new Date(group[0].checked_at).getTime();
      const diffSecs = Math.floor((currTime - prevTime) / 1000);
      const diffMins = Math.floor(diffSecs / 60);
      const remainingSecs = diffSecs % 60;
      deltaText = ` (Dauer seit letzter Aktion: ${diffMins}m ${remainingSecs}s)`;
    }
    const itemNames = group.map(i => `${i.name} (${i.zone})`).join(', ');
    return `${idx + 1}. Gleichzeitig abgehakt: ${itemNames}${deltaText}`;
  }).join('\n');

  // Fetch past insights (RAG as a single file)
  const knowledgeRecord = db.prepare(`SELECT knowledge_text FROM ai_knowledge WHERE list_id = ? AND trip_id = 'global'`).get(listId);
  const currentKnowledge = knowledgeRecord ? knowledgeRecord.knowledge_text : "Noch keine Erkenntnisse gespeichert.";

  const contextSection = `\nHier ist die aktuelle Datei mit dem historischen Wissen über das Supermarkt-Layout und das Einkaufsverhalten:\n\`\`\`text\n${currentKnowledge}\n\`\`\`\nBitte beziehe diese Informationen in deine Analyse ein.`;

  const prompt = `
Du bist ein Datenanalyst für Supermarkt-Layouts. Hier ist der zeitliche Ablauf, wie ein Nutzer beim letzten Einkauf Artikel abgehakt hat (in chronologischer Reihenfolge):
Hinweis: Artikel, die innerhalb von 5 Sekunden abgehakt wurden, werden als "Gleichzeitig abgehakt" gruppiert.
Ein einzelner Artikel, der komplett falsch liegt, sollte nicht direkt das ganze Layout verändern. Suche nach echten Mustern.

${journeyWithDeltas}${contextSection}

Deine Aufgaben:
1. Erstelle einen kurzen Bericht über den Einkauf.
2. Identifiziere Laufweg-Ineffizienzen (z.B. lange Pausen oder Sprünge).
3. Erstelle einen einfachen strukturierten Text oder Markdown, die den Laufweg und die Ineffizienzen visualisiert.
4. Du bist auch ein KI-Agent, der die Wissensdatei bearbeiten kann. Wenn du durch diesen Einkauf etwas Neues gelernt hast oder ein altes Wissen korrigieren musst, füge am ENDE deines Berichts einen JSON-Block an, der exakt wie folgt formatiert ist (dieser wird programmatisch ausgelesen, um die Datei zu aktualisieren):

\`\`\`json
{
  "edits": [
    {
      "action": "replace",
      "search": "alter Text, der ersetzt werden soll",
      "replace": "neuer Text"
    },
    {
      "action": "append",
      "text": "Neuer Absatz mit neuen Erkenntnissen, der am Ende hinzugefügt wird."
    }
  ]
}
\`\`\`
WICHTIG: Erstelle den JSON-Block NUR, wenn Änderungen oder Ergänzungen am bestehenden Wissen sinnvoll sind. Achte auf valides JSON.
  `.trim();

  try {
    const finalUrl = getOllamaUrl(ollamaUrl);
    console.log(`[Analyzer] Requesting AI analysis from ${finalUrl}...`);
    const response = await axios.post(finalUrl, {
      model: model,
      prompt: prompt,
      stream: false
    });

    const responseText = response.data.response.trim();

    // Extract JSON block for edits
    const jsonMatch = responseText.match(/\`\`\`json\s*(\{[\s\S]*?\})\s*\`\`\`/);
    if (jsonMatch && jsonMatch[1]) {
      try {
        const editsObj = JSON.parse(jsonMatch[1]);
        if (editsObj && Array.isArray(editsObj.edits)) {
          let updatedKnowledge = currentKnowledge;

          editsObj.edits.forEach(edit => {
            if (edit.action === 'replace' && edit.search && edit.replace) {
              updatedKnowledge = updatedKnowledge.replace(edit.search, edit.replace);
            } else if (edit.action === 'append' && edit.text) {
              updatedKnowledge += (updatedKnowledge.length > 0 ? "\n\n" : "") + edit.text;
            }
          });

          // Save the updated global knowledge
          if (knowledgeRecord) {
             db.prepare(`UPDATE ai_knowledge SET knowledge_text = ? WHERE list_id = ? AND trip_id = 'global'`).run(updatedKnowledge, listId);
          } else {
             db.prepare(`INSERT INTO ai_knowledge (list_id, trip_id, knowledge_text) VALUES (?, 'global', ?)`).run(listId, updatedKnowledge);
          }
          console.log("[Analyzer] Knowledge base updated via agent edits.");
        }
      } catch (err) {
        console.error("[Analyzer] Failed to parse knowledge edits JSON:", err.message);
      }
    }

    // Return the report without the JSON block for the user UI
    const finalReport = responseText.replace(/\`\`\`json\s*\{[\s\S]*?\}\s*\`\`\`/g, '').trim();
    return finalReport;
  } catch (error) {
    console.error("[Analyzer] Failed to run analysis:", error.message);
    return "Fehler bei der KI-Analyse. Bitte überprüfe die Ollama-Verbindung.";
  }
}

async function generateSuggestions(listId, model = 'qwen:30b', ollamaUrl = null) {
  console.log(`[Suggestions] Generating suggestions for list: ${listId} using model: ${model}`);

  // Fetch past insights (RAG as a single file)
  const knowledgeRecord = db.prepare(`SELECT knowledge_text FROM ai_knowledge WHERE list_id = ? AND trip_id = 'global'`).get(listId);
  const currentKnowledge = knowledgeRecord ? knowledgeRecord.knowledge_text : "Noch keine Erkenntnisse gespeichert.";

  // Fetch recent items to avoid suggesting things they just bought recently
  const recentItemsQuery = db.prepare(`
    SELECT name
    FROM items
    WHERE list_id = ? AND checked = 1 AND checked_at IS NOT NULL
    ORDER BY checked_at DESC
    LIMIT 30
  `).all(listId);

  const recentItemsList = recentItemsQuery.map(i => i.name).join(', ');

  const prompt = `
Du bist ein intelligenter Einkaufsassistent. Basierend auf dem bisherigen Einkaufsverhalten des Nutzers sollst du 5 bis 8 Artikel vorschlagen, die der Nutzer vielleicht bald wieder einkaufen muss oder gerne kauft.

Historisches Wissen über das Einkaufsverhalten:
\`\`\`text
${currentKnowledge}
\`\`\`

Kürzlich gekaufte Artikel (diese eher NICHT vorschlagen, es sei denn, sie werden sehr häufig gekauft):
${recentItemsList}

Aufgabe:
Generiere eine Liste von 5 bis 8 Lebensmittel- oder Haushaltsartikeln als Vorschläge.
Antworte **AUSSCHLIESSLICH** in folgendem validen JSON-Format. Keine anderen Wörter, kein Markdown, keine Erklärungen:
{
  "suggestions": ["Artikel 1", "Artikel 2", "Artikel 3"]
}
  `.trim();

  try {
    const finalUrl = getOllamaUrl(ollamaUrl);
    console.log(`[Suggestions] Requesting AI suggestions from ${finalUrl}...`);
    const response = await axios.post(finalUrl, {
      model: model,
      prompt: prompt,
      stream: false,
      format: "json"
    });

    let output = response.data.response.trim();
    if (output.startsWith("\`\`\`json")) {
       output = output.replace(/^\`\`\`json/, "").replace(/\`\`\`$/, "").trim();
    }
    if (output.startsWith("\`\`\`")) {
       output = output.replace(/^\`\`\`/, "").replace(/\`\`\`$/, "").trim();
    }

    let result = { suggestions: [] };
    try {
      result = JSON.parse(output);
    } catch (e) {
      console.error("[Suggestions] Failed to parse AI JSON response:", e.message);
    }

    return result.suggestions || [];
  } catch (error) {
    console.error("[Suggestions] Failed to generate suggestions:", error.message);
    return [];
  }
}

/**
 * AI-powered category management.
 * Analyzes all items on the list and suggests:
 * - New zones to create (for items that don't fit existing ones)
 * - Zones to delete (empty or redundant ones)
 * - Which items should move to which new zones
 */
async function manageCategories(listId, model = 'qwen:30b', ollamaUrl = null) {
  console.log(`[CategoryManager] Starting category management for list: ${listId} using model: ${model}`);

  // Get current zones
  const currentZones = db.prepare(
    `SELECT zone_name FROM zones_order WHERE list_id = ? ORDER BY sort_order ASC`
  ).all(listId).map(z => z.zone_name);

  // Get all unchecked items
  const allItems = db.prepare(
    `SELECT name, zone FROM items WHERE list_id = ? AND checked = 0`
  ).all(listId);

  if (allItems.length === 0) {
    return { createZones: [], deleteZones: [], moveItems: [], summary: 'Keine Artikel auf der Liste.' };
  }

  // Count items per zone
  const zoneItemCounts = {};
  currentZones.forEach(z => { zoneItemCounts[z] = 0; });
  allItems.forEach(item => {
    if (zoneItemCounts[item.zone] !== undefined) {
      zoneItemCounts[item.zone]++;
    }
  });

  const zonesSummary = currentZones.map(z => `- "${z}": ${zoneItemCounts[z]} Artikel`).join('\n');
  const itemsSummary = allItems.map(i => `- "${i.name}" (Zone: "${i.zone}")`).join('\n');

  const prompt = `
Du bist ein KI-Assistent für einen Supermarkt-Einkaufszettel. Deine Aufgabe ist es, die Kategorien (Zonen) der Liste intelligent zu verwalten.

Aktuelle Kategorien und ihre Artikelanzahl:
${zonesSummary}

Alle Artikel auf der aktuellen Einkaufsliste:
${itemsSummary}

Deine Aufgaben:
1. Prüfe, ob es Artikel gibt, die in keine der bestehenden Kategorien gut passen und für die eine neue Kategorie sinnvoll wäre. Erstelle nur eine neue Kategorie, wenn mindestens 2 Artikel dort hineinpassen.
2. Prüfe, ob es leere Kategorien oder sehr redundante Kategorien gibt, die gelöscht werden sollten. Die Kategorie "Kasse / Unbekannt" darf NIEMALS gelöscht werden.
3. Wenn du neue Kategorien erstellst, gib an, welche Artikel dorthin verschoben werden sollen.

Antworte **AUSSCHLIESSLICH** in folgendem validen JSON-Format. Keine anderen Wörter, kein Markdown, keine Erklärungen:
{
  "createZones": [{"name": "Neuer Kategoriename", "items": ["Artikel 1", "Artikel 2"]}],
  "deleteZones": [{"name": "Zu löschende Kategorie", "reason": "Kurze Begründung"}],
  "summary": "Kurze Zusammenfassung der vorgeschlagenen Änderungen auf Deutsch"
}

Wichtige Regeln:
- "Kasse / Unbekannt" darf NIEMALS in deleteZones erscheinen
- Erstelle nur neue Kategorien wenn wirklich sinnvoll (min. 2 passende Artikel)
- Schlage Löschungen nur für leere oder klar redundante Kategorien vor
- Wenn keine Änderungen nötig sind, gib leere Arrays zurück
  `.trim();

  try {
    const finalUrl = getOllamaUrl(ollamaUrl);
    console.log(`[CategoryManager] Requesting AI suggestions from ${finalUrl}...`);
    const response = await axios.post(finalUrl, {
      model: model,
      prompt: prompt,
      stream: false,
      format: "json"
    });

    let output = response.data.response.trim();
    console.log("[CategoryManager] AI Response:", output);

    if (output.startsWith("\`\`\`json")) {
      output = output.replace(/^\`\`\`json/, "").replace(/\`\`\`$/, "").trim();
    }
    if (output.startsWith("\`\`\`")) {
      output = output.replace(/^\`\`\`/, "").replace(/\`\`\`$/, "").trim();
    }

    let result;
    try {
      result = JSON.parse(output);
    } catch (e) {
      console.error("[CategoryManager] Failed to parse AI JSON response:", e.message);
      return { createZones: [], deleteZones: [], moveItems: [], summary: 'KI-Antwort konnte nicht verarbeitet werden.' };
    }

    const createZones = Array.isArray(result.createZones) ? result.createZones : [];
    const deleteZones = Array.isArray(result.deleteZones)
      ? result.deleteZones.filter(z => z.name !== 'Kasse / Unbekannt')
      : [];
    const summary = result.summary || '';

    return { createZones, deleteZones, summary };
  } catch (error) {
    console.error("[CategoryManager] Failed to manage categories:", error.message);
    return { createZones: [], deleteZones: [], moveItems: [], summary: 'Fehler beim Verbinden mit der KI.' };
  }
}

module.exports = {
  optimizeListZones,
  classifyItem,
  classifyItemsBulk,
  analyzeShoppingTrip,
  generateSuggestions,
  manageCategories
};
