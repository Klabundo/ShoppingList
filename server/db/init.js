const Database = require('better-sqlite3');
const path = require('path');

const dbDir = process.env.DATABASE_DIR || path.resolve(__dirname, '..');
const dbPath = path.join(dbDir, 'database.sqlite');
const db = new Database(dbPath, { verbose: console.log });

// Enable WAL mode for better concurrency
db.pragma('journal_mode = WAL');

const initDB = () => {
  // Table: lists
  db.exec(`
    CREATE TABLE IF NOT EXISTS lists (
      id TEXT PRIMARY KEY,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      settings TEXT DEFAULT '{}'
    )
  `);

  // Table: items
  db.exec(`
    CREATE TABLE IF NOT EXISTS items (
      id TEXT PRIMARY KEY,
      list_id TEXT NOT NULL,
      name TEXT NOT NULL,
      quantity TEXT,
      checked BOOLEAN DEFAULT 0,
      checked_at DATETIME,
      zone TEXT,
      raw_api_data TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (list_id) REFERENCES lists(id) ON DELETE CASCADE
    )
  `);

  // Table: zones_order (stores the smart sorting layout for a list)
  db.exec(`
    CREATE TABLE IF NOT EXISTS zones_order (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      list_id TEXT NOT NULL,
      zone_name TEXT NOT NULL,
      sort_order INTEGER NOT NULL,
      UNIQUE(list_id, zone_name),
      FOREIGN KEY (list_id) REFERENCES lists(id) ON DELETE CASCADE
    )
  `);

  // Table: standardized_items
  db.exec(`
    CREATE TABLE IF NOT EXISTS standardized_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      list_id TEXT NOT NULL,
      name TEXT NOT NULL,
      UNIQUE(list_id, name),
      FOREIGN KEY (list_id) REFERENCES lists(id) ON DELETE CASCADE
    )
  `);

  // Table: ai_knowledge (stores context/insights for RAG)
  db.exec(`
    CREATE TABLE IF NOT EXISTS ai_knowledge (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      list_id TEXT NOT NULL,
      trip_id TEXT NOT NULL,
      knowledge_text TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (list_id) REFERENCES lists(id) ON DELETE CASCADE
    )
  `);

  console.log("Database initialized successfully.");
};

initDB();

module.exports = db;
