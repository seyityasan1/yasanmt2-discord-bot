const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = path.join(__dirname, '..', '..', 'data');
const DB_PATH = path.join(DATA_DIR, 'yasan.db');

let dbInstance = null;

function getDb() {
  if (dbInstance) return dbInstance;
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

  const db = new DatabaseSync(DB_PATH);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS kv_store (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS temp_voice_channels (
      channel_id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS posted_m2_news (
      guid TEXT PRIMARY KEY,
      board_id TEXT NOT NULL,
      title TEXT NOT NULL,
      posted_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS boss_parties (
      message_id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      host_id TEXT NOT NULL,
      boss TEXT NOT NULL,
      server_name TEXT NOT NULL,
      max_players INTEGER NOT NULL,
      time_text TEXT NOT NULL,
      note TEXT NOT NULL,
      members_json TEXT NOT NULL,
      backups_json TEXT NOT NULL,
      voice_channel_id TEXT DEFAULT '',
      closed INTEGER DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_profiles (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      xp INTEGER DEFAULT 0,
      season_key TEXT DEFAULT '',
      season_xp INTEGER DEFAULT 0,
      messages INTEGER DEFAULT 0,
      voice_minutes INTEGER DEFAULT 0,
      won INTEGER DEFAULT 250,
      daily_streak INTEGER DEFAULT 0,
      last_daily_at INTEGER DEFAULT 0,
      last_hunt_at INTEGER DEFAULT 0,
      blessings INTEGER DEFAULT 2,
      magic_metals INTEGER DEFAULT 0,
      manuals INTEGER DEFAULT 0,
      giveaway_tickets INTEGER DEFAULT 0,
      best_plus INTEGER DEFAULT 0,
      best_item TEXT DEFAULT '',
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (guild_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS blacksmith_items (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      item_key TEXT NOT NULL,
      plus_level INTEGER DEFAULT 0,
      attempts INTEGER DEFAULT 0,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (guild_id, user_id, item_key)
    );

    CREATE TABLE IF NOT EXISTS hall_of_fame (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      category TEXT NOT NULL,
      value_text TEXT NOT NULL,
      note TEXT NOT NULL,
      image_url TEXT DEFAULT '',
      approved INTEGER DEFAULT 0,
      approved_by TEXT DEFAULT '',
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_warnings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      mod_id TEXT NOT NULL,
      reason TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS suggestions (
      message_id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      author_id TEXT NOT NULL,
      text TEXT NOT NULL,
      status TEXT DEFAULT 'open',
      upvotes_json TEXT DEFAULT '[]',
      downvotes_json TEXT DEFAULT '[]',
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS clip_submissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      link TEXT NOT NULL,
      status TEXT DEFAULT 'pending',
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS invite_stats (
      guild_id TEXT NOT NULL,
      code TEXT NOT NULL,
      inviter_id TEXT DEFAULT '',
      uses INTEGER DEFAULT 0,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (guild_id, code)
    );
  `);

  dbInstance = db;
  return db;
}

function getDbFileSizeBytes() {
  try {
    return fs.existsSync(DB_PATH) ? fs.statSync(DB_PATH).size : 0;
  } catch {
    return 0;
  }
}

function getKv(key, fallback = null) {
  try {
    const row = getDb().prepare('SELECT value FROM kv_store WHERE key = ?').get(key);
    return row ? JSON.parse(row.value) : fallback;
  } catch {
    return fallback;
  }
}

function setKv(key, value) {
  try {
    getDb()
      .prepare('INSERT INTO kv_store (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at')
      .run(key, JSON.stringify(value), Date.now());
  } catch (err) {
    console.log(`⚠️ SQLite KV yazma uyarısı (${key}): ${err.message}`);
  }
}

function closeDb() {
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch {}
    dbInstance = null;
  }
}

module.exports = {
  DB_PATH,
  getDb,
  getDbFileSizeBytes,
  getKv,
  setKv,
  closeDb,
};
