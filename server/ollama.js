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
      trips.push(currentTrip);
      currentTrip = [items[i]];
    } else {
      currentTrip.push(items[i]);
    }
  }
  trips.push(currentTrip);

  // Only take the last n trips
  const recentTrips = trips.slice(-n);
  return recentTrips.flat();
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
  const journey = checkedItems.map((item, idx) => `${idx + 1}. ${item.name} (${item.zone})`).join('\n');
  const zonesList = currentZones.join(', ');

  const prompt = `
Du bist ein Datenanalyst für Supermarkt-Layouts. Hier ist der zeitliche Ablauf, wie ein Nutzer beim letzten Einkauf Artikel abgehakt hat (in chronologischer Reihenfolge, von Anfang bis Ende):

${journey}

Die aktuell verfügbaren Kategorien/Zonen sind:
${zonesList}

Deine Aufgaben:
1. Erstelle eine optimierte Reihenfolge dieser Kategorien, basierend darauf, wann die meisten Artikel der jeweiligen Kategorie abgehakt wurden.
2. Identifiziere Artikel, die völlig außerhalb ihrer typischen Zone abgehakt wurden (z. B. "Milch" wurde ganz am Anfang bei "Obst & Gemüse" abgehakt). Weise diesen Artikeln eine passendere Kategorie aus der Liste zu, damit der Nutzer beim nächsten Mal nicht mehr kreuz und quer laufen muss. SEI HIERBEI SEHR KONSERVATIV! Behalte logische Waren-Gruppen (wie Äpfel und Ananas) nach Möglichkeit immer in derselben Kategorie, auch wenn sie einmal etwas abweichend abgehakt wurden. Schlage einen Wechsel nur vor, wenn ein Artikel offensichtlich und systematisch in der völlig falschen Kategorie eingeordnet ist.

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

        // Ensure we have a prior strike from a completely different shopping trip
        if (existingStrike && existingStrike.tripId !== tripId && existingStrike.suggestedZone === reassignment.newZone) {
          finalReassignments.push(reassignment);
          // Optional: clear the strike after successfully migrating
          delete settings.reassignmentStrikes[itemKey];
        } else {
          // Record the first strike
          settings.reassignmentStrikes[itemKey] = {
            tripId: tripId,
            suggestedZone: reassignment.newZone,
            timestamp: new Date().toISOString()
          };
          console.log(`[Optimizer] Strike recorded for: ${reassignment.itemName} -> ${reassignment.newZone} (needs one more trip)`);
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
async function classifyItem(itemName, model = 'qwen:30b', ollamaUrl = null, availableZones = null, contextItems = '') {
  const defaultZones = ['Eingang / Obst & Gemüse', 'Kühlregal', 'Tiefkühl', 'Getränke', 'Kasse / Unbekannt'];
  const zonesToUse = availableZones && availableZones.length > 0 ? availableZones : defaultZones;

  const contextStr = contextItems ? `Zur Orientierung, hier sind einige bereits einsortierte Artikel. Sortiere Artikel primär nach logischen, warenkundlichen Kategorien. (z. B. wenn du weißt, wo Ananas liegt, lege Äpfel im Zweifel in dieselbe Kategorie):\n${contextItems}\n\n` : '';

  const prompt = `
${contextStr}Ordne den Artikel "${itemName}" einer der folgenden Supermarkt-Kategorien zu:
${zonesToUse.join(', ')}

Antworte NUR mit dem exakten Namen der Kategorie. Keine Erklärungen.
  `.trim();

  try {
    const finalUrl = getOllamaUrl(ollamaUrl);
    const response = await axios.post(finalUrl, {
      model: model,
      prompt: prompt,
      stream: false
    });

    let answer = response.data.response.trim();
    if (zonesToUse.includes(answer)) {
      return answer;
    }
    // Fallback if AI hallucinates
    const matched = zonesToUse.find(z => answer.includes(z));
    return matched || 'Kasse / Unbekannt';
  } catch (error) {
    console.log("[Ollama] Fallback for item classification used due to error");
    return 'Kasse / Unbekannt'; // fallback
  }
}

async function classifyItemsBulk(itemNames, model = 'qwen:30b', ollamaUrl = null, availableZones = null, contextItems = '') {
  const defaultZones = ['Eingang / Obst & Gemüse', 'Kühlregal', 'Tiefkühl', 'Getränke', 'Kasse / Unbekannt'];
  const zonesToUse = availableZones && availableZones.length > 0 ? availableZones : defaultZones;

  const contextStr = contextItems ? `Zur Orientierung, hier sind einige bereits einsortierte Artikel. Sortiere die neuen Artikel primär nach logischen, warenkundlichen Kategorien. (z. B. wenn du weißt, wo Ananas liegt, lege Äpfel im Zweifel in dieselbe Kategorie):\n${contextItems}\n\n` : '';

  const itemsList = itemNames.map((name, idx) => `${idx + 1}. ${name}`).join('\n');
  const prompt = `
${contextStr}Ordne die folgenden Artikel in die entsprechenden Supermarkt-Kategorien ein:
Verfügbare Kategorien: ${zonesToUse.join(', ')}

Artikel:
${itemsList}

Antworte **AUSSCHLIESSLICH** in folgendem validen JSON-Format. Keine anderen Wörter, kein Markdown (z.B. keine \`\`\`json Blöcke), keine Erklärungen:
{
  "classifications": [{"itemName": "Artikelname", "zone": "Kategorie"}]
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
      return { itemName: String(c.itemName || ''), zone };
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
  const journeyWithDeltas = checkedItems.map((item, idx) => {
    let deltaText = "";
    if (idx > 0) {
      const prevTime = new Date(checkedItems[idx - 1].checked_at).getTime();
      const currTime = new Date(item.checked_at).getTime();
      const diffSecs = Math.floor((currTime - prevTime) / 1000);
      const diffMins = Math.floor(diffSecs / 60);
      const remainingSecs = diffSecs % 60;
      deltaText = ` (Dauer seit letztem: ${diffMins}m ${remainingSecs}s)`;
    }
    return `${idx + 1}. ${item.name} in Zone: ${item.zone}${deltaText}`;
  }).join('\n');

  const prompt = `
Du bist ein Datenanalyst für Supermarkt-Layouts. Hier ist der zeitliche Ablauf, wie ein Nutzer beim letzten Einkauf Artikel abgehakt hat (in chronologischer Reihenfolge, von Anfang bis Ende):

${journeyWithDeltas}

Deine Aufgaben:
1. Erstelle einen kurzen Bericht über den Einkauf.
2. Identifiziere Laufweg-Ineffizienzen (z.B. lange Pausen zwischen Artikeln oder Sprünge zwischen nicht zusammenhängenden Zonen).
3. Erstelle eine einfache strukturierten Text oder Markdown (idealerweise ein Mermaid-Flowchart, falls du das kannst), die den Laufweg und die Ineffizienzen visualisiert.

Antworte bitte in einfachem und übersichtlichem Markdown.
  `.trim();

  try {
    const finalUrl = getOllamaUrl(ollamaUrl);
    console.log(`[Analyzer] Requesting AI analysis from ${finalUrl}...`);
    const response = await axios.post(finalUrl, {
      model: model,
      prompt: prompt,
      stream: false
    });

    return response.data.response.trim();
  } catch (error) {
    console.error("[Analyzer] Failed to run analysis:", error.message);
    return "Fehler bei der KI-Analyse. Bitte überprüfe die Ollama-Verbindung.";
  }
}

module.exports = {
  optimizeListZones,
  classifyItem,
  classifyItemsBulk,
  analyzeShoppingTrip
};
