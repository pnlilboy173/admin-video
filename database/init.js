const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const DB_PATH = path.join(__dirname, 'video_admin.db');

function getDatabase() {
  const db = new Database(DB_PATH);
  db.pragma('foreign_keys = ON');
  db.pragma('journal_mode = WAL');
  return db;
}

function initDatabase() {
  const schemaPath = path.join(__dirname, 'schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf-8');
  const db = getDatabase();
  db.exec(schemaSql);
  db.close();
  console.log(`Initialized SQLite database at: ${DB_PATH}`);
}

if (require.main === module) {
  initDatabase();
}

module.exports = { DB_PATH, getDatabase, initDatabase };
