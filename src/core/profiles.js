const { getDb } = require('./db');

function getCurrentSeasonKey() {
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function calcLevel(xp) {
  const safe = Math.max(0, Number(xp) || 0);
  // Lv 1: 0, Lv 2: 120, Lv 5: ~850, Lv 15: ~6700, Lv 30: ~26000...
  let level = 1;
  while (xpForLevel(level + 1) <= safe && level < 120) {
    level++;
  }
  return level;
}

function xpForLevel(level) {
  if (level <= 1) return 0;
  const n = level - 1;
  return Math.floor(100 * n + 25 * n * n);
}

function getRankTitle(level) {
  if (level >= 75) return '🐍 Yohara Şampiyonu';
  if (level >= 50) return '🐉 Hidra Kesici';
  if (level >= 30) return '🔥 Sürgün Fatihi';
  if (level >= 15) return '🌙 Dolunay Avcısı';
  if (level >= 5) return '🪵 1. Köy Savaşçısı';
  return '🌱 Acemi Maceracı';
}

function ensureProfile(guildId, userId) {
  const db = getDb();
  const season = getCurrentSeasonKey();
  const now = Date.now();
  let row = db.prepare('SELECT * FROM user_profiles WHERE guild_id = ? AND user_id = ?').get(guildId, userId);
  if (!row) {
    db.prepare(
      `INSERT INTO user_profiles (guild_id, user_id, season_key, updated_at) VALUES (?, ?, ?, ?)`
    ).run(guildId, userId, season, now);
    row = db.prepare('SELECT * FROM user_profiles WHERE guild_id = ? AND user_id = ?').get(guildId, userId);
  } else if (row.season_key !== season) {
    db.prepare('UPDATE user_profiles SET season_key = ?, season_xp = 0, updated_at = ? WHERE guild_id = ? AND user_id = ?').run(
      season,
      now,
      guildId,
      userId
    );
    row.season_key = season;
    row.season_xp = 0;
  }
  return row;
}

function addWon(guildId, userId, delta) {
  const p = ensureProfile(guildId, userId);
  const nextWon = Math.max(0, (p.won || 0) + Math.floor(delta));
  getDb()
    .prepare('UPDATE user_profiles SET won = ?, updated_at = ? WHERE guild_id = ? AND user_id = ?')
    .run(nextWon, Date.now(), guildId, userId);
  return nextWon;
}

function addXp(guildId, userId, amount, { isMessage = false, voiceMins = 0 } = {}) {
  const p = ensureProfile(guildId, userId);
  const oldLevel = calcLevel(p.xp);
  const newXp = (p.xp || 0) + amount;
  const newSeasonXp = (p.season_xp || 0) + amount;
  const newLevel = calcLevel(newXp);
  getDb()
    .prepare(
      `UPDATE user_profiles
       SET xp = ?, season_xp = ?, messages = messages + ?, voice_minutes = voice_minutes + ?, updated_at = ?
       WHERE guild_id = ? AND user_id = ?`
    )
    .run(newXp, newSeasonXp, isMessage ? 1 : 0, voiceMins, Date.now(), guildId, userId);
  return { oldLevel, newLevel, leveledUp: newLevel > oldLevel, xp: newXp };
}

function getGiveawayTickets(guildId, userId) {
  const row = getDb()
    .prepare('SELECT giveaway_tickets FROM user_profiles WHERE guild_id = ? AND user_id = ?')
    .get(guildId, userId);
  return row ? Number(row.giveaway_tickets || 0) : 0;
}

function consumeGiveawayTicket(guildId, userId) {
  const count = getGiveawayTickets(guildId, userId);
  if (count <= 0) return false;
  getDb()
    .prepare('UPDATE user_profiles SET giveaway_tickets = giveaway_tickets - 1, updated_at = ? WHERE guild_id = ? AND user_id = ? AND giveaway_tickets > 0')
    .run(Date.now(), guildId, userId);
  return true;
}

module.exports = {
  getCurrentSeasonKey,
  calcLevel,
  xpForLevel,
  getRankTitle,
  ensureProfile,
  addWon,
  addXp,
  getGiveawayTickets,
  consumeGiveawayTicket,
};
