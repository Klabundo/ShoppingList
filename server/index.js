require('dotenv').config();
const express = require('express');
const cors = require('cors');
const db = require('./db/init');
const { classifyItem } = require('./ollama');
const foodAPI = require('./foodApi');

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3000;

// =======================
// ROUTES
// =======================

// --- Lists ---
app.post('/api/lists', (req, res) => {
  const { id } = req.body;
  if (!id) return res.status(400).json({ error: 'ID is required' });

  try {
    const stmt = db.prepare('INSERT OR IGNORE INTO lists (id) VALUES (?)');
    stmt.run(id);

    // Create default zones for new list
    const defaultZones = ['Eingang / Obst & Gemüse', 'Kühlregal', 'Tiefkühl', 'Getränke', 'Kasse / Unbekannt'];
    const zoneStmt = db.prepare('INSERT OR IGNORE INTO zones_order (list_id, zone_name, sort_order) VALUES (?, ?, ?)');

    db.transaction(() => {
      defaultZones.forEach((zone, index) => {
        zoneStmt.run(id, zone, index);
      });
    })();

    res.json({ success: true, id });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/lists/:id/items', (req, res) => {
  const { id } = req.params;
  try {
    const items = db.prepare('SELECT * FROM items WHERE list_id = ?').all(id);
    const zones = db.prepare('SELECT * FROM zones_order WHERE list_id = ? ORDER BY sort_order ASC').all(id);
    res.json({ items, zones });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/lists/:id/settings', (req, res) => {
    const { id } = req.params;
    const { settings } = req.body; // Expect JSON string
    try {
        const stmt = db.prepare('UPDATE lists SET settings = ? WHERE id = ?');
        stmt.run(JSON.stringify(settings), id);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.get('/api/lists/:id/settings', (req, res) => {
    const { id } = req.params;
    try {
        const list = db.prepare('SELECT settings FROM lists WHERE id = ?').get(id);
        res.json({ settings: list ? JSON.parse(list.settings) : {} });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});


// --- Items Sync (Frontend sends offline changes) ---
app.post('/api/lists/:id/sync', async (req, res) => {
  const { id } = req.params;
  const { changes } = req.body; // Array of operations: { type: 'ADD'|'UPDATE'|'DELETE', payload: { ... } }

  try {
    // Determine AI classification for new items asynchronously if they are unclassified
    for (const change of changes) {
        if (change.type === 'ADD' && change.payload.zone === 'Kasse / Unbekannt') {
            try {
                // Determine model from list settings
                const list = db.prepare('SELECT settings FROM lists WHERE id = ?').get(id);
                const settings = list ? JSON.parse(list.settings || '{}') : {};
                const model = settings.ollamaModel || 'qwen:30b';

                console.log(`[AI Classification] Classifying new item: ${change.payload.name} using ${model}`);
                let zone = 'Kasse / Unbekannt';

                // 1. Try Food API first
                const productData = await foodAPI.lookupProduct(change.payload.name);
                if (productData && productData.zone) {
                   zone = productData.zone;
                   change.payload.raw_api_data = productData.raw;
                } else {
                   // 2. Fallback to AI Classification
                   zone = await classifyItem(change.payload.name, model);
                }

                change.payload.zone = zone;
                console.log(`[AI Classification] Item: ${change.payload.name} mapped to ${zone}`);
            } catch (err) {
                console.error("[AI Classification] Failed, using fallback.", err);
            }
        }
    }

    db.transaction(() => {
      changes.forEach(change => {
        const { type, payload } = change;
        if (type === 'ADD' || type === 'UPDATE') {
          // Merge logic (upsert)
          const stmt = db.prepare(`
            INSERT INTO items (id, list_id, name, quantity, checked, checked_at, zone, raw_api_data, updated_at)
            VALUES (@id, @list_id, @name, @quantity, @checked, @checked_at, @zone, @raw_api_data, CURRENT_TIMESTAMP)
            ON CONFLICT(id) DO UPDATE SET
              name=excluded.name,
              quantity=excluded.quantity,
              checked=excluded.checked,
              checked_at=excluded.checked_at,
              zone=excluded.zone,
              raw_api_data=excluded.raw_api_data,
              updated_at=CURRENT_TIMESTAMP
          `);

          stmt.run({
            id: payload.id,
            list_id: id,
            name: payload.name,
            quantity: payload.quantity || '',
            checked: payload.checked ? 1 : 0,
            checked_at: payload.checked_at || null,
            zone: payload.zone || 'Kasse / Unbekannt',
            raw_api_data: payload.raw_api_data ? JSON.stringify(payload.raw_api_data) : null
          });
        } else if (type === 'DELETE') {
          db.prepare('DELETE FROM items WHERE id = ? AND list_id = ?').run(payload.id, id);
        }
      });
    })();

    // After sync, return latest state to confirm
    const items = db.prepare('SELECT * FROM items WHERE list_id = ?').all(id);
    const zones = db.prepare('SELECT * FROM zones_order WHERE list_id = ? ORDER BY sort_order ASC').all(id);
    res.json({ success: true, items, zones });
  } catch (error) {
    console.error("Sync error:", error);
    res.status(500).json({ error: error.message });
  }
});

// --- Ollama Models ---
app.get('/api/models', async (req, res) => {
  try {
    // In a real scenario, this fetches from http://localhost:11434/api/tags
    // We'll mock it for now since Ollama might not be running locally in this env
    const mockModels = {
      models: [
        { name: "qwen:30b", size: 18000000000 },
        { name: "llama3:latest", size: 4700000000 },
        { name: "mistral:latest", size: 4100000000 }
      ]
    };
    res.json(mockModels);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

const { startJobScheduler } = require('./jobScheduler');
startJobScheduler();

// Start server
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});

module.exports = app;
