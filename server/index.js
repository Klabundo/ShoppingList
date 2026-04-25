require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const db = require('./db/init');
const { classifyItem, classifyItemsBulk } = require('./ollama');
const axios = require('axios');
const foodAPI = require('./foodApi');
const alexaApi = require('./alexa');

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 8762;

// Strip sensitive Alexa tokens before sending settings to the frontend
function sanitizeSettings(settings) {
  if (!settings) return {};
  const { alexaAccessToken, alexaRefreshToken, alexaTokenExpiry, alexaShoppingListId, ...safe } = settings;
  safe.alexaConnected = !!(alexaAccessToken && alexaRefreshToken);
  return safe;
}

// =======================
// API ROUTES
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
    // Ensure the list exists, especially for shared links
    const listExists = db.prepare('SELECT id FROM lists WHERE id = ?').get(id);
    if (!listExists) {
      db.prepare('INSERT OR IGNORE INTO lists (id) VALUES (?)').run(id);
      const defaultZones = ['Eingang / Obst & Gemüse', 'Kühlregal', 'Tiefkühl', 'Getränke', 'Kasse / Unbekannt'];
      const zoneStmt = db.prepare('INSERT OR IGNORE INTO zones_order (list_id, zone_name, sort_order) VALUES (?, ?, ?)');
      db.transaction(() => {
        defaultZones.forEach((zone, index) => {
          zoneStmt.run(id, zone, index);
        });
      })();
    }

    const items = db.prepare('SELECT * FROM items WHERE list_id = ?').all(id).map(item => ({ ...item, checked: item.checked === 1 }));
    const zones = db.prepare('SELECT * FROM zones_order WHERE list_id = ? ORDER BY sort_order ASC').all(id);
    const list = db.prepare('SELECT settings FROM lists WHERE id = ?').get(id);
    const settings = sanitizeSettings(list && list.settings ? JSON.parse(list.settings) : {});
    res.json({ items, zones, settings });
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
        res.json({ settings: sanitizeSettings(list ? JSON.parse(list.settings) : {}) });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});


// --- Reset List ---
app.delete('/api/lists/:id/items', (req, res) => {
  const { id } = req.params;
  try {
    const stmt = db.prepare('DELETE FROM items WHERE list_id = ?');
    stmt.run(id);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/lists/:id/all', (req, res) => {
  const { id } = req.params;
  try {
    db.transaction(() => {
      // Delete all items
      db.prepare('DELETE FROM items WHERE list_id = ?').run(id);

      // Delete all knowledge
      db.prepare('DELETE FROM ai_knowledge WHERE list_id = ?').run(id);

      // Reset settings
      db.prepare('UPDATE lists SET settings = ? WHERE id = ?').run('{}', id);

      // Delete all custom zones order
      db.prepare('DELETE FROM zones_order WHERE list_id = ?').run(id);

      // Recreate default zones
      const defaultZones = ['Eingang / Obst & Gemüse', 'Kühlregal', 'Tiefkühl', 'Getränke', 'Kasse / Unbekannt'];
      const zoneStmt = db.prepare('INSERT OR IGNORE INTO zones_order (list_id, zone_name, sort_order) VALUES (?, ?, ?)');
      defaultZones.forEach((zone, index) => {
        zoneStmt.run(id, zone, index);
      });
    })();

    res.json({ success: true });
  } catch (error) {
    console.error("Hard reset error:", error);
    res.status(500).json({ error: error.message });
  }
});

// --- Trips Management ---
app.get('/api/lists/:id/trips', (req, res) => {
  const { id } = req.params;
  try {
    const rawCheckedItems = db.prepare(`
      SELECT id, name, zone, checked_at
      FROM items
      WHERE list_id = ? AND checked = 1 AND checked_at IS NOT NULL
      ORDER BY checked_at ASC
    `).all(id);

    if (rawCheckedItems.length === 0) {
      return res.json({ trips: [], knowledge: [] });
    }

    let trips = [];
    let currentTrip = [rawCheckedItems[0]];
    const gapHours = 4;

    for (let i = 1; i < rawCheckedItems.length; i++) {
      const prevTime = new Date(rawCheckedItems[i-1].checked_at).getTime();
      const currTime = new Date(rawCheckedItems[i].checked_at).getTime();
      const diffHours = (currTime - prevTime) / (1000 * 60 * 60);

      if (diffHours > gapHours) {
        if (currentTrip.length > 5) {
          trips.push(currentTrip);
        }
        currentTrip = [rawCheckedItems[i]];
      } else {
        currentTrip.push(rawCheckedItems[i]);
      }
    }
    if (currentTrip.length > 5) {
      trips.push(currentTrip);
    }

    const aiKnowledge = db.prepare('SELECT knowledge_text FROM ai_knowledge WHERE list_id = ? AND trip_id = ?').get(id, 'global');

    const formattedTrips = trips.map(trip => {
      const tripId = new Date(trip[trip.length - 1].checked_at).toISOString().split('T')[0];
      return {
        tripId,
        date: trip[0].checked_at,
        itemCount: trip.length,
        itemIds: trip.map(item => item.id),
        items: trip.map(item => ({
          id: item.id,
          name: item.name,
          zone: item.zone,
          checked_at: item.checked_at
        }))
      };
    }).reverse();

    res.json({ trips: formattedTrips, knowledge: aiKnowledge ? aiKnowledge.knowledge_text : null });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/lists/:id/trips', (req, res) => {
  const { id } = req.params;
  const { itemIds, tripId } = req.body;
  try {
    if (itemIds && Array.isArray(itemIds)) {
      const stmt = db.prepare('DELETE FROM items WHERE id = ? AND list_id = ?');
      db.transaction(() => {
        itemIds.forEach(itemId => {
          stmt.run(itemId, id);
        });
      })();
  }
    // Note: We no longer delete knowledge by tripId as it's a global file now
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});


// --- Items Sync (Frontend sends offline changes) ---
app.post('/api/lists/:id/sync', async (req, res) => {
  const { id } = req.params;
  const { changes } = req.body;

  try {
    // Ensure the list exists, especially for shared links when a new user adds items before fetching
    const listExists = db.prepare('SELECT id FROM lists WHERE id = ?').get(id);
    if (!listExists) {
      db.prepare('INSERT OR IGNORE INTO lists (id) VALUES (?)').run(id);
      const defaultZones = ['Eingang / Obst & Gemüse', 'Kühlregal', 'Tiefkühl', 'Getränke', 'Kasse / Unbekannt'];
      const zoneStmt = db.prepare('INSERT OR IGNORE INTO zones_order (list_id, zone_name, sort_order) VALUES (?, ?, ?)');
      db.transaction(() => {
        defaultZones.forEach((zone, index) => {
          zoneStmt.run(id, zone, index);
        });
      })();
    }

    db.transaction(() => {
      changes.forEach(change => {
        const { type, payload } = change;
        if (type === 'ADD' || type === 'UPDATE') {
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

    // After transaction, sync with Norish for updated items
    try {
      const listSettingsRow = db.prepare('SELECT settings FROM lists WHERE id = ?').get(id);
      if (listSettingsRow && listSettingsRow.settings) {
        const settings = JSON.parse(listSettingsRow.settings);
        if (settings.norishUrl && settings.norishApiKey) {
          let baseUrl = settings.norishUrl.replace(/\/+$/, '');
          const norishToggleUrl = `${baseUrl}/api/trpc/groceries.toggle`;

          for (const change of changes) {
            const { type, payload } = change;
            if (type === 'UPDATE' && payload.id && payload.id.startsWith('norish-') && payload.checked !== undefined) {
              const norishId = payload.id.replace('norish-', '');

              // Fire and forget to avoid blocking sync response
              axios.post(norishToggleUrl, {
                json: {
                  groceryIds: [norishId],
                  isDone: !!payload.checked
                }
              }, {
                headers: {
                  'x-api-key': settings.norishApiKey,
                  'Authorization': `Bearer ${settings.norishApiKey}`,
                  'Content-Type': 'application/json'
                }
              }).catch(err => {
                console.error(`[Norish Sync] Failed to toggle grocery ${norishId}:`, err.message);
              });
            }
          }
        }
      }
    } catch (err) {
      console.error("[Norish Sync] Failed to process Norish sync:", err);
    }

    // Sync checked state back to Alexa (fire-and-forget)
    try {
      const listSettingsRow2 = db.prepare('SELECT settings FROM lists WHERE id = ?').get(id);
      if (listSettingsRow2 && listSettingsRow2.settings) {
        const s = JSON.parse(listSettingsRow2.settings);
        if (s.alexaAccessToken && s.alexaShoppingListId) {
          const clientId = process.env.ALEXA_CLIENT_ID;
          const clientSecret = process.env.ALEXA_CLIENT_SECRET;
          let accessToken = s.alexaAccessToken;

          // Refresh token if expired
          if (s.alexaTokenExpiry && Date.now() > s.alexaTokenExpiry - 60000 && clientId && clientSecret) {
            try {
              const newTokens = await alexaApi.refreshAccessToken(clientId, clientSecret, s.alexaRefreshToken);
              accessToken = newTokens.access_token;
              s.alexaAccessToken = newTokens.access_token;
              if (newTokens.refresh_token) s.alexaRefreshToken = newTokens.refresh_token;
              s.alexaTokenExpiry = Date.now() + (newTokens.expires_in * 1000);
              db.prepare('UPDATE lists SET settings = ? WHERE id = ?').run(JSON.stringify(s), id);
            } catch (refreshErr) {
              console.error('[Alexa Sync] Token refresh failed:', refreshErr.message);
            }
          }

          for (const change of changes) {
            const { type, payload } = change;
            if (type === 'UPDATE' && payload.id && payload.id.startsWith('alexa-') && payload.checked !== undefined) {
              const rawData = payload.raw_api_data ? (typeof payload.raw_api_data === 'string' ? JSON.parse(payload.raw_api_data) : payload.raw_api_data) : null;
              if (rawData && rawData.id && rawData.version !== undefined) {
                alexaApi.updateListItem(
                  accessToken,
                  s.alexaShoppingListId,
                  rawData.id,
                  rawData.value || payload.name,
                  payload.checked ? 'completed' : 'active',
                  rawData.version
                ).catch(err => console.error(`[Alexa Sync] Failed to update item ${rawData.id}:`, err.message));
              }
            }
          }
        }
      }
    } catch (err) {
      console.error("[Alexa Sync] Failed to process Alexa sync:", err);
    }

    const items = db.prepare('SELECT * FROM items WHERE list_id = ?').all(id).map(item => ({ ...item, checked: item.checked === 1 }));
    const zones = db.prepare('SELECT * FROM zones_order WHERE list_id = ? ORDER BY sort_order ASC').all(id);
    const listRow = db.prepare('SELECT settings FROM lists WHERE id = ?').get(id);
    const updatedSettings = sanitizeSettings(listRow && listRow.settings ? JSON.parse(listRow.settings) : {});
    res.json({ success: true, items, zones, settings: updatedSettings });
  } catch (error) {
    console.error("Sync error:", error);
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/lists/:id/sort-item', async (req, res) => {
  const { id } = req.params;
  const { itemId } = req.body;

  try {
    if (!itemId) {
      return res.status(400).json({ error: 'itemId is required' });
    }

    const list = db.prepare('SELECT settings FROM lists WHERE id = ?').get(id);
    const settings = list ? JSON.parse(list.settings || '{}') : {};
    const model = settings.ollamaModel || 'qwen:30b';
    const url = settings.ollamaUrl || null;

    const item = db.prepare('SELECT id, name FROM items WHERE list_id = ? AND id = ? AND checked = 0 AND zone = ?').get(id, itemId, 'Kasse / Unbekannt');

    if (!item) {
       const items = db.prepare('SELECT * FROM items WHERE list_id = ?').all(id).map(item => ({ ...item, checked: item.checked === 1 }));
       const zones = db.prepare('SELECT * FROM zones_order WHERE list_id = ? ORDER BY sort_order ASC').all(id);
       return res.json({ success: true, message: 'Item already sorted or not found', items, zones });
    }

    // Get current available zones
    const availableZones = db.prepare('SELECT zone_name FROM zones_order WHERE list_id = ? ORDER BY sort_order ASC').all(id).map(z => z.zone_name);

    // Get a sample of currently categorized items to provide logical context
    const contextItemsData = db.prepare(`
       SELECT name, zone FROM items
       WHERE list_id = ? AND zone != 'Kasse / Unbekannt'
       ORDER BY updated_at DESC LIMIT 30
    `).all(id);
    const contextItems = contextItemsData.map(i => `- ${i.name} -> ${i.zone}`).join('\n');

    const knownItemsData = db.prepare('SELECT name FROM standardized_items WHERE list_id = ?').all(id);
    const knownItems = knownItemsData.map(i => i.name);

    const classification = await classifyItem(item.name, model, url, availableZones, contextItems, knownItems);

    if (classification && classification.zone) {
      if (classification.newName && classification.newName !== item.name) {
         db.prepare('INSERT OR IGNORE INTO standardized_items (list_id, name) VALUES (?, ?)').run(id, classification.newName);
      } else if (classification.newName) {
         db.prepare('INSERT OR IGNORE INTO standardized_items (list_id, name) VALUES (?, ?)').run(id, item.name);
      }

       const finalName = classification.newName || item.name;
       const stmtUpdate = db.prepare('UPDATE items SET zone = ?, name = ?, updated_at = CURRENT_TIMESTAMP WHERE list_id = ? AND id = ?');
       stmtUpdate.run(classification.zone, finalName, id, item.id);
    }

    const items = db.prepare('SELECT * FROM items WHERE list_id = ?').all(id).map(item => ({ ...item, checked: item.checked === 1 }));
    const zones = db.prepare('SELECT * FROM zones_order WHERE list_id = ? ORDER BY sort_order ASC').all(id);
    res.json({ success: true, items, zones });

  } catch (error) {
    console.error("Sort Item error:", error);
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/lists/:id/sort', async (req, res) => {
  const { id } = req.params;

  try {
    const list = db.prepare('SELECT settings FROM lists WHERE id = ?').get(id);
    const settings = list ? JSON.parse(list.settings || '{}') : {};
    const model = settings.ollamaModel || 'qwen:30b';
    const url = settings.ollamaUrl || null;

    // Get all unchecked items in the unknown zone
    const itemsToSort = db.prepare('SELECT id, name FROM items WHERE list_id = ? AND checked = 0 AND zone = ?').all(id, 'Kasse / Unbekannt');

    if (itemsToSort.length === 0) {
      const items = db.prepare('SELECT * FROM items WHERE list_id = ?').all(id).map(item => ({ ...item, checked: item.checked === 1 }));
      const zones = db.prepare('SELECT * FROM zones_order WHERE list_id = ? ORDER BY sort_order ASC').all(id);
      return res.json({ success: true, message: 'Nothing to sort', items, zones });
    }

    // Get current available zones
    const availableZones = db.prepare('SELECT zone_name FROM zones_order WHERE list_id = ? ORDER BY sort_order ASC').all(id).map(z => z.zone_name);

    // Get a sample of currently categorized items to provide logical context
    const contextItemsData = db.prepare(`
       SELECT name, zone FROM items
       WHERE list_id = ? AND zone != 'Kasse / Unbekannt'
       ORDER BY updated_at DESC LIMIT 30
    `).all(id);
    const contextItems = contextItemsData.map(i => `- ${i.name} -> ${i.zone}`).join('\n');

    const knownItemsData = db.prepare('SELECT name FROM standardized_items WHERE list_id = ?').all(id);
    const knownItems = knownItemsData.map(i => i.name);

    const itemNames = itemsToSort.map(item => item.name);
    const classifications = await classifyItemsBulk(itemNames, model, url, availableZones, contextItems, knownItems);

    if (classifications && classifications.length > 0) {
       db.transaction(() => {
         const stmtUpdate = db.prepare('UPDATE items SET zone = ?, name = ?, updated_at = CURRENT_TIMESTAMP WHERE list_id = ? AND name = ? AND checked = 0 AND zone = ?');
         const stmtInsertKnown = db.prepare('INSERT OR IGNORE INTO standardized_items (list_id, name) VALUES (?, ?)');

         classifications.forEach(c => {
           if (c.originalName && c.zone) {
             const finalName = c.newName || c.originalName;
             stmtUpdate.run(c.zone, finalName, id, c.originalName, 'Kasse / Unbekannt');
             stmtInsertKnown.run(id, finalName);
           }
         });
       })();
    }

    const items = db.prepare('SELECT * FROM items WHERE list_id = ?').all(id).map(item => ({ ...item, checked: item.checked === 1 }));
    const zones = db.prepare('SELECT * FROM zones_order WHERE list_id = ? ORDER BY sort_order ASC').all(id);
    res.json({ success: true, items, zones });

  } catch (error) {
    console.error("Sort error:", error);
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/models', async (req, res) => {
  try {
    const mockModels = {
      models: [
        { name: "qwen:30b", size: 18000000000 },
        { name: "llama3:latest", size: 4700000000 },
        { name: "mistral:latest", size: 4100000000 }
      ]
    };

    let baseUrl = req.query.url;
    if (!baseUrl) {
      const ollamaUrlEnv = process.env.OLLAMA_URL || 'http://localhost:11434/api/generate';
      try {
        const urlObj = new URL(ollamaUrlEnv);
        baseUrl = `${urlObj.protocol}//${urlObj.host}`;
      } catch (e) {
        baseUrl = 'http://localhost:11434';
      }
    }

    // Ensure no trailing slash
    baseUrl = baseUrl.replace(/\/+$/, '');

    try {
      const response = await axios.get(`${baseUrl}/api/tags`, { timeout: 3000 });
      if (response.data && response.data.models) {
        return res.json({ models: response.data.models });
      }
    } catch (fetchError) {
      console.error(`[Models API] Failed to fetch models from Ollama at ${baseUrl}. Error:`, fetchError.message);
      if (req.query.url) {
        return res.status(400).json({ error: `Failed to connect to provided Ollama URL: ${baseUrl}` });
      }
      console.log("[Models API] Using mocks as fallback.");
    }

    res.json(mockModels);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/lists/:id/analyze', async (req, res) => {
  const { id } = req.params;
  try {
    const list = db.prepare('SELECT settings FROM lists WHERE id = ?').get(id);
    if (!list) return res.status(404).json({ error: 'List not found' });

    const settings = JSON.parse(list.settings || '{}');
    const model = settings.ollamaModel || 'qwen:30b';
    const url = settings.ollamaUrl || null;

    const { analyzeShoppingTrip } = require('./ollama');
    const analysis = await analyzeShoppingTrip(id, model, url);

    if (analysis) {
      settings.lastAnalysis = analysis;
      db.prepare('UPDATE lists SET settings = ? WHERE id = ?').run(JSON.stringify(settings), id);
      res.json({ success: true, analysis });
    } else {
      res.status(500).json({ error: 'Failed to generate analysis' });
    }
  } catch (error) {
    console.error("Analyze error:", error);
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/lists/:id/suggestions', async (req, res) => {
  const { id } = req.params;
  try {
    const list = db.prepare('SELECT settings FROM lists WHERE id = ?').get(id);
    if (!list) return res.status(404).json({ error: 'List not found' });

    const settings = JSON.parse(list.settings || '{}');
    const model = settings.ollamaModel || 'qwen:30b';
    const url = settings.ollamaUrl || null;

    const { generateSuggestions } = require('./ollama');
    const suggestions = await generateSuggestions(id, model, url);

    res.json({ success: true, suggestions });
  } catch (error) {
    console.error("Suggestions error:", error);
    res.status(500).json({ error: error.message });
  }
});

// --- Zone Management ---

// Create a new zone
app.post('/api/lists/:id/zones', (req, res) => {
  const { id } = req.params;
  const { zoneName } = req.body;
  if (!zoneName || !zoneName.trim()) {
    return res.status(400).json({ error: 'zoneName is required' });
  }
  try {
    const name = zoneName.trim();
    const existing = db.prepare('SELECT id FROM zones_order WHERE list_id = ? AND zone_name = ?').get(id, name);
    if (existing) {
      return res.status(409).json({ error: 'Zone already exists' });
    }
    const maxOrder = db.prepare('SELECT MAX(sort_order) as maxOrder FROM zones_order WHERE list_id = ?').get(id);
    const newOrder = (maxOrder && maxOrder.maxOrder !== null) ? maxOrder.maxOrder + 1 : 0;
    db.prepare('INSERT INTO zones_order (list_id, zone_name, sort_order) VALUES (?, ?, ?)').run(id, name, newOrder);
    const zones = db.prepare('SELECT * FROM zones_order WHERE list_id = ? ORDER BY sort_order ASC').all(id);
    res.json({ success: true, zones });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Delete a zone (moves all its items to "Kasse / Unbekannt")
app.delete('/api/lists/:id/zones', (req, res) => {
  const { id } = req.params;
  const { zoneName } = req.body;
  if (!zoneName) {
    return res.status(400).json({ error: 'zoneName is required' });
  }
  if (zoneName === 'Kasse / Unbekannt') {
    return res.status(400).json({ error: '"Kasse / Unbekannt" cannot be deleted' });
  }
  try {
    db.transaction(() => {
      // Move items in this zone to fallback
      db.prepare(`UPDATE items SET zone = 'Kasse / Unbekannt', updated_at = CURRENT_TIMESTAMP WHERE list_id = ? AND zone = ?`).run(id, zoneName);
      // Remove the zone
      db.prepare('DELETE FROM zones_order WHERE list_id = ? AND zone_name = ?').run(id, zoneName);
    })();
    const zones = db.prepare('SELECT * FROM zones_order WHERE list_id = ? ORDER BY sort_order ASC').all(id);
    const items = db.prepare('SELECT * FROM items WHERE list_id = ?').all(id).map(item => ({ ...item, checked: item.checked === 1 }));
    res.json({ success: true, zones, items });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// AI-powered category management
app.post('/api/lists/:id/manage-categories', async (req, res) => {
  const { id } = req.params;
  try {
    const list = db.prepare('SELECT settings FROM lists WHERE id = ?').get(id);
    if (!list) return res.status(404).json({ error: 'List not found' });

    const settings = JSON.parse(list.settings || '{}');
    const model = settings.ollamaModel || 'qwen:30b';
    const url = settings.ollamaUrl || null;

    const { manageCategories } = require('./ollama');
    const result = await manageCategories(id, model, url);

    const { createZones = [], deleteZones = [], summary = '' } = result;

    db.transaction(() => {
      // 1. Create new zones
      createZones.forEach(({ name, items: zoneItems }) => {
        if (!name || !name.trim()) return;
        const zoneName = name.trim();
        const existing = db.prepare('SELECT id FROM zones_order WHERE list_id = ? AND zone_name = ?').get(id, zoneName);
        if (!existing) {
          const maxOrder = db.prepare('SELECT MAX(sort_order) as maxOrder FROM zones_order WHERE list_id = ?').get(id);
          const newOrder = (maxOrder && maxOrder.maxOrder !== null) ? maxOrder.maxOrder + 1 : 0;
          db.prepare('INSERT INTO zones_order (list_id, zone_name, sort_order) VALUES (?, ?, ?)').run(id, zoneName, newOrder);
          console.log(`[CategoryManager] Created zone: ${zoneName}`);
        }
        // Move suggested items to new zone
        if (Array.isArray(zoneItems)) {
          zoneItems.forEach(itemName => {
            if (itemName) {
              db.prepare(`UPDATE items SET zone = ?, updated_at = CURRENT_TIMESTAMP WHERE list_id = ? AND name = ? AND checked = 0`).run(zoneName, id, itemName);
            }
          });
        }
      });

      // 2. Delete zones (move items to fallback first)
      deleteZones.forEach(({ name }) => {
        if (!name || name === 'Kasse / Unbekannt') return;
        db.prepare(`UPDATE items SET zone = 'Kasse / Unbekannt', updated_at = CURRENT_TIMESTAMP WHERE list_id = ? AND zone = ?`).run(id, name);
        db.prepare('DELETE FROM zones_order WHERE list_id = ? AND zone_name = ?').run(id, name);
        console.log(`[CategoryManager] Deleted zone: ${name}`);
      });
    })();

    const zones = db.prepare('SELECT * FROM zones_order WHERE list_id = ? ORDER BY sort_order ASC').all(id);
    const items = db.prepare('SELECT * FROM items WHERE list_id = ?').all(id).map(item => ({ ...item, checked: item.checked === 1 }));

    res.json({ success: true, zones, items, summary, createZones, deleteZones });
  } catch (error) {
    console.error("Manage categories error:", error);
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/lists/:id/optimize', async (req, res) => {
  const { id } = req.params;
  try {
    const list = db.prepare('SELECT settings FROM lists WHERE id = ?').get(id);
    if (!list) return res.status(404).json({ error: 'List not found' });

    const settings = JSON.parse(list.settings || '{}');
    const model = settings.ollamaModel || 'qwen:30b';
    const url = settings.ollamaUrl || null;

    const { optimizeListZones } = require('./ollama');
    await optimizeListZones(id, model, url);
    
    // Return updated zones
    const zones = db.prepare('SELECT * FROM zones_order WHERE list_id = ? ORDER BY sort_order ASC').all(id);
    // Return updated items (in case of reassignments)
    const items = db.prepare('SELECT * FROM items WHERE list_id = ?').all(id).map(item => ({ ...item, checked: item.checked === 1 }));
    res.json({ success: true, zones, items });
  } catch (error) {
    console.error("Optimize error:", error);
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/lists/:id/norish-import', async (req, res) => {
  const { id } = req.params;
  const { url, token } = req.body;

  if (!url || !token) {
    return res.status(400).json({ error: 'URL and token are required' });
  }

  try {
    let baseUrl = url.replace(/\/+$/, '');
    const norishApiUrl = `${baseUrl}/api/trpc/groceries.list`;

    console.log(`[Norish] Fetching groceries from ${norishApiUrl}`);

    const response = await axios.get(norishApiUrl, {
      headers: {
        'x-api-key': token,
        'Authorization': `Bearer ${token}`,
        'Accept': 'application/json'
      },
      timeout: 10000
    });

    if (response.data && response.data.result && response.data.result.data && response.data.result.data.json) {
       let groceries = response.data.result.data.json;

       // Norish tRPC returns an object { groceries, recurringGroceries, recipeMap }
       if (groceries && !Array.isArray(groceries) && Array.isArray(groceries.groceries)) {
         groceries = groceries.groceries;
       }

       if (!Array.isArray(groceries)) {
         console.error("[Norish] Expected an array of groceries but got:", typeof groceries);
         return res.status(500).json({ error: 'Unexpected API response format from Norish' });
       }

       let addedCount = 0;

       db.transaction(() => {
         const stmtInsert = db.prepare(`
            INSERT INTO items (id, list_id, name, quantity, checked, checked_at, zone, raw_api_data, updated_at)
            VALUES (@id, @list_id, @name, @quantity, @checked, null, @zone, @raw_api_data, CURRENT_TIMESTAMP)
            ON CONFLICT(id) DO NOTHING
         `);

         groceries.forEach(grocery => {
           // Skip groceries that are marked as done
           if (grocery.done || grocery.isDone) return;

           const itemName = grocery.name || 'Unbekannt';

           // Generate a pseudo-random ID to avoid conflicts, or use Norish ID if we want to sync
           const itemId = grocery.id ? `norish-${grocery.id}` : Math.random().toString(36).substring(2, 9);

           const amount = grocery.amount != null ? grocery.amount : '';
           const unit = grocery.unit ? grocery.unit : '';
           const quantityStr = [amount, unit].filter(Boolean).join(' ');

           stmtInsert.run({
             id: itemId,
             list_id: id,
             name: itemName,
             quantity: quantityStr,
             checked: 0,
             zone: 'Kasse / Unbekannt',
             raw_api_data: JSON.stringify(grocery)
           });

           addedCount++;
         });
       })();

       console.log(`[Norish] Imported ${addedCount} items into list ${id}`);

       const items = db.prepare('SELECT * FROM items WHERE list_id = ?').all(id).map(item => ({ ...item, checked: item.checked === 1 }));
       const zones = db.prepare('SELECT * FROM zones_order WHERE list_id = ? ORDER BY sort_order ASC').all(id);

       res.json({ success: true, items, zones, addedCount });
    } else {
       console.error("[Norish] Unexpected API response format:", response.data);
       res.status(500).json({ error: 'Unexpected API response format from Norish' });
    }

  } catch (error) {
    console.error("[Norish] Failed to fetch or import groceries:", error.message);
    res.status(500).json({ error: 'Failed to import from Norish' });
  }
});

// =======================
// ALEXA INTEGRATION
// =======================

// Step 1: Frontend calls this to get the Amazon OAuth URL
app.get('/api/alexa/oauth/start', (req, res) => {
  const { listId } = req.query;
  const clientId = process.env.ALEXA_CLIENT_ID;

  if (!clientId) {
    return res.status(400).json({ error: 'ALEXA_CLIENT_ID ist nicht auf dem Server konfiguriert.' });
  }

  const redirectUri = process.env.ALEXA_REDIRECT_URI || `${req.protocol}://${req.get('host')}/api/alexa/oauth/callback`;

  const authUrl = new URL('https://www.amazon.com/ap/oa');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('scope', 'alexa::household:lists:read alexa::household:lists:write');
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('state', listId || 'default');

  res.json({ authUrl: authUrl.toString(), redirectUri });
});

// Step 2: Amazon redirects here after user grants permission
app.get('/api/alexa/oauth/callback', async (req, res) => {
  const { code, state: listId, error } = req.query;

  if (error) {
    return res.redirect(`/settings?alexa_error=${encodeURIComponent(error)}`);
  }

  if (!code || !listId) {
    return res.redirect('/settings?alexa_error=missing_code');
  }

  const clientId = process.env.ALEXA_CLIENT_ID;
  const clientSecret = process.env.ALEXA_CLIENT_SECRET;
  const redirectUri = process.env.ALEXA_REDIRECT_URI || `${req.protocol}://${req.get('host')}/api/alexa/oauth/callback`;

  if (!clientId || !clientSecret) {
    return res.redirect('/settings?alexa_error=server_not_configured');
  }

  try {
    const tokens = await alexaApi.exchangeCodeForTokens(clientId, clientSecret, code, redirectUri);

    const list = db.prepare('SELECT settings FROM lists WHERE id = ?').get(listId);
    const settings = list && list.settings ? JSON.parse(list.settings) : {};

    settings.alexaAccessToken = tokens.access_token;
    settings.alexaRefreshToken = tokens.refresh_token;
    settings.alexaTokenExpiry = Date.now() + (tokens.expires_in * 1000);

    db.prepare('INSERT OR IGNORE INTO lists (id) VALUES (?)').run(listId);
    db.prepare('UPDATE lists SET settings = ? WHERE id = ?').run(JSON.stringify(settings), listId);

    console.log(`[Alexa] OAuth successful for list ${listId}`);
    res.redirect('/settings?alexa_connected=true');
  } catch (err) {
    console.error('[Alexa] OAuth callback error:', err.message);
    res.redirect(`/settings?alexa_error=${encodeURIComponent('Token-Austausch fehlgeschlagen')}`);
  }
});

// Check whether Alexa is connected for a list
app.get('/api/lists/:id/alexa-status', (req, res) => {
  const { id } = req.params;
  const list = db.prepare('SELECT settings FROM lists WHERE id = ?').get(id);
  const settings = list && list.settings ? JSON.parse(list.settings) : {};
  res.json({
    connected: !!(settings.alexaAccessToken && settings.alexaRefreshToken),
    configured: !!(process.env.ALEXA_CLIENT_ID && process.env.ALEXA_CLIENT_SECRET),
  });
});

// Import items from Alexa shopping list
app.post('/api/lists/:id/alexa-import', async (req, res) => {
  const { id } = req.params;

  const list = db.prepare('SELECT settings FROM lists WHERE id = ?').get(id);
  const settings = list && list.settings ? JSON.parse(list.settings) : {};

  if (!settings.alexaAccessToken || !settings.alexaRefreshToken) {
    return res.status(401).json({ error: 'Alexa nicht verbunden. Bitte zuerst autorisieren.' });
  }

  const clientId = process.env.ALEXA_CLIENT_ID;
  const clientSecret = process.env.ALEXA_CLIENT_SECRET;
  let accessToken = settings.alexaAccessToken;

  // Refresh token if close to expiry
  if (settings.alexaTokenExpiry && Date.now() > settings.alexaTokenExpiry - 60000 && clientId && clientSecret) {
    try {
      const newTokens = await alexaApi.refreshAccessToken(clientId, clientSecret, settings.alexaRefreshToken);
      accessToken = newTokens.access_token;
      settings.alexaAccessToken = newTokens.access_token;
      if (newTokens.refresh_token) settings.alexaRefreshToken = newTokens.refresh_token;
      settings.alexaTokenExpiry = Date.now() + (newTokens.expires_in * 1000);
      db.prepare('UPDATE lists SET settings = ? WHERE id = ?').run(JSON.stringify(settings), id);
    } catch (err) {
      console.error('[Alexa] Token refresh failed:', err.message);
      return res.status(401).json({ error: 'Token abgelaufen. Bitte Alexa erneut verbinden.' });
    }
  }

  try {
    // Fetch all household lists and find the shopping list
    const listsData = await alexaApi.getHouseholdLists(accessToken);
    const allLists = listsData.lists || [];
    const shoppingList = allLists.find(l =>
      l.name === 'Alexa shopping list' || l.name === 'Alexa-Einkaufsliste' || l.defaultList
    ) || allLists[0];

    if (!shoppingList) {
      return res.status(404).json({ error: 'Keine Alexa-Einkaufsliste gefunden.' });
    }

    // Store the Alexa list ID for sync-back
    settings.alexaShoppingListId = shoppingList.listId;
    db.prepare('UPDATE lists SET settings = ? WHERE id = ?').run(JSON.stringify(settings), id);

    // Fetch active items
    const itemsData = await alexaApi.getListItems(accessToken, shoppingList.listId, 'active');
    const alexaItems = itemsData.items || [];

    let addedCount = 0;

    db.transaction(() => {
      const stmtInsert = db.prepare(`
        INSERT INTO items (id, list_id, name, quantity, checked, checked_at, zone, raw_api_data, updated_at)
        VALUES (@id, @list_id, @name, @quantity, @checked, null, @zone, @raw_api_data, CURRENT_TIMESTAMP)
        ON CONFLICT(id) DO NOTHING
      `);

      alexaItems.forEach(item => {
        stmtInsert.run({
          id: `alexa-${item.id}`,
          list_id: id,
          name: item.value,
          quantity: '',
          checked: 0,
          zone: 'Kasse / Unbekannt',
          raw_api_data: JSON.stringify(item),
        });
        addedCount++;
      });
    })();

    console.log(`[Alexa] Imported ${addedCount} items into list ${id}`);

    const items = db.prepare('SELECT * FROM items WHERE list_id = ?').all(id).map(item => ({ ...item, checked: item.checked === 1 }));
    const zones = db.prepare('SELECT * FROM zones_order WHERE list_id = ? ORDER BY sort_order ASC').all(id);

    res.json({ success: true, items, zones, addedCount });
  } catch (err) {
    console.error('[Alexa] Import failed:', err.message);
    res.status(500).json({ error: 'Import von Alexa fehlgeschlagen: ' + err.message });
  }
});

// Disconnect Alexa
app.delete('/api/lists/:id/alexa-disconnect', (req, res) => {
  const { id } = req.params;
  try {
    const list = db.prepare('SELECT settings FROM lists WHERE id = ?').get(id);
    const settings = list && list.settings ? JSON.parse(list.settings) : {};

    delete settings.alexaAccessToken;
    delete settings.alexaRefreshToken;
    delete settings.alexaTokenExpiry;
    delete settings.alexaShoppingListId;

    db.prepare('UPDATE lists SET settings = ? WHERE id = ?').run(JSON.stringify(settings), id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// =======================
// STATIC FILES
// =======================
if (process.env.NODE_ENV === 'production') {
  console.log('Running in production mode: serving static files from /app/client/dist');
  app.use(express.static(path.join(__dirname, '../client/dist')));

  // In Express 5 path-to-regexp changed wildcards. We can use a catch-all route instead.
  app.use((req, res, next) => {
    // Only intercept requests not starting with /api/
    if (req.path.startsWith('/api/')) {
        return next();
    }
    res.sendFile(path.join(__dirname, '../client/dist/index.html'));
  });
} else {
  console.log('Running in development mode: API only');
}

// Start server
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on port ${PORT} (0.0.0.0)`);
});

module.exports = app;
