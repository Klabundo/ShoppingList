const cron = require('node-cron');
const db = require('./db/init');
const { optimizeListZones } = require('./ollama');

/**
 * Runs every hour to check for lists that haven't been modified in the last hour
 * but have newly checked items that haven't been optimized.
 */
function startJobScheduler() {
  console.log("[Scheduler] Starting optimization background jobs...");

  // Runs every 15 minutes checking if items were checked > 1 hour ago
  cron.schedule('*/15 * * * *', async () => {
    console.log("[Scheduler] Running optimization check...");

    // Find distinct list IDs that have items checked more than 1 hour ago
    // In a real production app we'd add an `is_optimized` flag to avoid re-running on the same set of items forever.
    // For this MVP, let's keep it simple: we just optimize if we haven't done it recently.

    // We get all lists to check if they need optimization
    const lists = db.prepare('SELECT id, settings FROM lists').all();

    for (const list of lists) {
      // Find the most recently checked item
      const latestChecked = db.prepare(`
        SELECT checked_at FROM items
        WHERE list_id = ? AND checked = 1
        ORDER BY checked_at DESC LIMIT 1
      `).get(list.id);

      if (latestChecked && latestChecked.checked_at) {
        const checkedTime = new Date(latestChecked.checked_at).getTime();
        const now = Date.now();
        const oneHour = 60 * 60 * 1000;

        // If the last item was checked more than an hour ago, run optimization!
        // We'll also update the list settings to record when we last optimized to avoid spamming.
        let settings = {};
        try {
          settings = JSON.parse(list.settings);
        } catch(e) {}

        const lastOptimized = settings.lastOptimized || 0;

        // Condition:
        // 1. The last checked item is older than 1 hour
        // 2. We haven't optimized since that item was checked
        if ((now - checkedTime > oneHour) && (lastOptimized < checkedTime)) {
          console.log(`[Scheduler] List ${list.id} is ready for optimization!`);
          const model = settings.ollamaModel || 'qwen:30b';
          const url = settings.ollamaUrl || null;

          await optimizeListZones(list.id, model, url);

          // Save the timestamp so we don't re-optimize until new items are checked
          settings.lastOptimized = Date.now();
          db.prepare('UPDATE lists SET settings = ? WHERE id = ?').run(JSON.stringify(settings), list.id);
        }
      }
    }
  });
}

module.exports = { startJobScheduler };
