const axios = require('axios');
const db = require('./db/init');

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

async function callAI(prompt, settings = {}, formatJson = false) {
  const provider = settings.provider || 'ollama';
  const model = provider === 'openai' ? (settings.ollamaModel || 'gpt-4o') : (settings.ollamaModel || 'qwen:30b');

  if (provider === 'openai') {
    const apiKey = settings.apiKey;
    if (!apiKey) throw new Error("OpenAI API key missing");

    console.log(`[AI] Requesting from OpenAI (${model})...`);
    const response = await axios.post('https://api.openai.com/v1/chat/completions', {
      model: model,
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.3,
      response_format: formatJson ? { type: "json_object" } : undefined
    }, {
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      }
    });

    return response.data.choices[0].message.content.trim();
  } else {
    // Ollama
    const finalUrl = getOllamaUrl(settings.ollamaUrl);
    console.log(`[AI] Requesting from Ollama ${finalUrl} (${model})...`);
    const response = await axios.post(finalUrl, {
      model: model,
      prompt: prompt,
      stream: false,
      format: formatJson ? "json" : undefined
    });
    return response.data.response.trim();
  }
}

/**
 * Trigger optimization.
 */
async function optimizeListZones(listId, settings = {}) {
  const model = settings.provider === 'openai' ? (settings.ollamaModel || 'gpt-4o') : (settings.ollamaModel || 'qwen:30b');
  console.log(`[Optimizer] Starting optimization for list: ${listId} using model: ${model}`);

  const checkedItems = db.prepare(`
    SELECT name, zone, checked_at
    FROM items
    WHERE list_id = ? AND checked = 1 AND checked_at IS NOT NULL
    ORDER BY checked_at ASC
  `).all(listId);

  if (checkedItems.length < 5) {
     console.log(`[Optimizer] Not enough checked items (${checkedItems.length}) to optimize.`);
     return;
  }

  const currentZones = db.prepare(`
    SELECT zone_name FROM zones_order WHERE list_id = ? ORDER BY sort_order ASC
  `).all(listId).map(z => z.zone_name);

  const journey = checkedItems.map((item, idx) => `${idx + 1}. ${item.name} (${item.zone})`).join('\n');
  const zonesList = currentZones.join(', ');

  const prompt = `
Du bist ein Datenanalyst für Supermarkt-Layouts. Hier ist der zeitliche Ablauf, wie ein Nutzer beim letzten Einkauf Artikel abgehakt hat (in chronologischer Reihenfolge, von Anfang bis Ende):

${journey}

Die aktuell verfügbaren Kategorien/Zonen sind:
${zonesList}

Deine Aufgaben:
1. Erstelle eine optimierte Reihenfolge dieser Kategorien, basierend darauf, wann die meisten Artikel der jeweiligen Kategorie abgehakt wurden.
2. Identifiziere Artikel, die völlig außerhalb ihrer typischen Zone abgehakt wurden (z. B. "Milch" wurde ganz am Anfang bei "Obst & Gemüse" abgehakt). Weise diesen Artikeln eine passendere Kategorie aus der Liste zu, damit der Nutzer beim nächsten Mal nicht mehr kreuz und quer laufen muss.

Antworte **AUSSCHLIESSLICH** in folgendem validen JSON-Format. Keine anderen Wörter, kein Markdown (z.B. keine \`\`\`json Blöcke), keine Erklärungen:
{
  "zoneOrder": ["Kategorie 1", "Kategorie 2", ...],
  "itemReassignments": [{"itemName": "Artikelname", "newZone": "Kategorie X"}]
}
  `.trim();

  try {
    let output = await callAI(prompt, settings, true);
    console.log("[Optimizer] AI Response:", output);

    if (output.startsWith("\`\`\`json")) {
       output = output.replace(/^\`\`\`json/, "").replace(/\`\`\`$/, "").trim();
    }

    let result;
    try {
      result = JSON.parse(output);
    } catch (e) {
      console.error("[Optimizer] Failed to parse AI JSON response:", e.message);
      return;
    }

    const aiOrder = result.zoneOrder || [];
    const reassignments = result.itemReassignments || [];

    const newOrder = aiOrder.map(s => s.trim()).filter(s => currentZones.includes(s));
    currentZones.forEach(z => {
      if (!newOrder.includes(z)) {
        newOrder.push(z);
      }
    });

    console.log("[Optimizer] Final applied order:", newOrder);
    console.log("[Optimizer] Applied reassignments:", reassignments);

    const stmtUpdateZoneOrder = db.prepare('UPDATE zones_order SET sort_order = ? WHERE list_id = ? AND zone_name = ?');
    const stmtUpdateItemZone = db.prepare('UPDATE items SET zone = ? WHERE list_id = ? AND name = ?');

    db.transaction(() => {
       newOrder.forEach((zoneName, index) => {
         stmtUpdateZoneOrder.run(index, listId, zoneName);
       });
       reassignments.forEach((reassignment) => {
          if (reassignment.itemName && currentZones.includes(reassignment.newZone)) {
            stmtUpdateItemZone.run(reassignment.newZone, listId, reassignment.itemName);
          }
       });
    })();

    console.log("[Optimizer] Done.");

  } catch (error) {
    console.error("[Optimizer] Failed to run optimization:", error.message);
  }
}

async function classifyItem(itemName, settings = {}) {
  const defaultZones = ['Eingang / Obst & Gemüse', 'Kühlregal', 'Tiefkühl', 'Getränke', 'Kasse / Unbekannt'];
  const prompt = `
Ordne den Artikel "${itemName}" einer der folgenden Supermarkt-Kategorien zu:
${defaultZones.join(', ')}

Antworte NUR mit dem exakten Namen der Kategorie. Keine Erklärungen.
  `.trim();

  try {
    let answer = await callAI(prompt, settings, false);
    if (defaultZones.includes(answer)) {
      return answer;
    }
    const matched = defaultZones.find(z => answer.includes(z));
    return matched || 'Kasse / Unbekannt';
  } catch (error) {
    console.log("[Ollama] Fallback for item classification used due to error", error.message);
    return 'Kasse / Unbekannt';
  }
}

async function classifyItemsBulk(itemNames, settings = {}) {
  const defaultZones = ['Eingang / Obst & Gemüse', 'Kühlregal', 'Tiefkühl', 'Getränke', 'Kasse / Unbekannt'];
  const itemsList = itemNames.map((name, idx) => `${idx + 1}. ${name}`).join('\n');
  const prompt = `
Ordne die folgenden Artikel in die entsprechenden Supermarkt-Kategorien ein:
Verfügbare Kategorien: ${defaultZones.join(', ')}

Artikel:
${itemsList}

Antworte **AUSSCHLIESSLICH** in folgendem validen JSON-Format. Keine anderen Wörter, kein Markdown (z.B. keine \`\`\`json Blöcke), keine Erklärungen:
{
  "classifications": [{"itemName": "Artikelname", "zone": "Kategorie"}]
}
  `.trim();

  try {
    console.log(`[Bulk Classification] Requesting AI classification for ${itemNames.length} items...`);
    let output = await callAI(prompt, settings, true);
    
    if (output.startsWith("\`\`\`json")) {
       output = output.replace(/^\`\`\`json/, "").replace(/\`\`\`$/, "").trim();
    }

    let result;
    try {
      result = JSON.parse(output);
    } catch (e) {
      console.error("[Bulk Classification] Failed to parse AI JSON response:", e.message);
      return [];
    }

    const classifications = result.classifications || [];
    return classifications.map(c => {
      let zone = c.zone;
      if (!defaultZones.includes(zone)) {
         const matched = defaultZones.find(z => zone.includes(z));
         zone = matched || 'Kasse / Unbekannt';
      }
      return { itemName: c.itemName, zone };
    });

  } catch (error) {
    console.error("[Bulk Classification] Fallback for item classification used due to error", error.message);
    return [];
  }
}

async function analyzeShoppingTrip(listId, settings = {}) {
  const model = settings.provider === 'openai' ? (settings.ollamaModel || 'gpt-4o') : (settings.ollamaModel || 'qwen:30b');
  console.log(`[Analyzer] Starting analysis for list: ${listId} using model: ${model}`);

  const checkedItems = db.prepare(`
    SELECT name, zone, checked_at
    FROM items
    WHERE list_id = ? AND checked = 1 AND checked_at IS NOT NULL
    ORDER BY checked_at ASC
  `).all(listId);

  if (checkedItems.length < 2) {
    return "Nicht genug abgehakte Artikel für eine Analyse vorhanden (mindestens 2 benötigt).";
  }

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
    console.log(`[Analyzer] Requesting AI analysis...`);
    return await callAI(prompt, settings, false);
  } catch (error) {
    console.error("[Analyzer] Failed to run analysis:", error.message);
    return "Fehler bei der KI-Analyse. Bitte überprüfe die API/Ollama-Verbindung.";
  }
}

module.exports = {
  optimizeListZones,
  classifyItem,
  classifyItemsBulk,
  analyzeShoppingTrip
};
