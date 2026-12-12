const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = path.join(__dirname, 'data');
const GIVEAWAYS_PATH = path.join(DATA_DIR, 'giveaways.json');

function loadGiveaways() {
  try {
    if (fs.existsSync(GIVEAWAYS_PATH)) {
      const data = JSON.parse(fs.readFileSync(GIVEAWAYS_PATH, 'utf8'));
      if (Array.isArray(data)) return data;
    }
  } catch (err) {
    console.log('⚠️ giveaways.json okunamadı, yeni liste oluşturuluyor:', err.message);
  }
  return [];
}

function saveGiveaways(list) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    // Son 100 çekilişi sakla
    fs.writeFileSync(GIVEAWAYS_PATH, JSON.stringify(list.slice(-100), null, 2), 'utf8');
  } catch (err) {
    console.log('⚠️ giveaways.json yazılamadı:', err.message);
  }
}

/**
 * Türkçe ve İngilizce süre stringlerini milisaniyeye çevirir.
 * Örnekler: "30sn", "30s", "15dk", "15m", "2sa", "2h", "1g", "1d", "1sa 30dk", "2g 12sa"
 */
function parseDurationMs(input) {
  const raw = (input || '').toLowerCase().trim();
  if (!raw) return null;

  const MAX_MS = 30 * 24 * 60 * 60 * 1000;

  // Sadece sayı girilmişse dakika kabul et (örn. "10" => 10 dk, en fazla 30 gün)
  if (/^\d+$/.test(raw)) {
    const mins = Number(raw);
    const ms = mins * 60 * 1000;
    return mins > 0 && ms <= MAX_MS ? ms : null;
  }

  const re = /(\d+)\s*(gün|gun|g|d|day|days|saat|sa|h|hr|hrs|hour|hours|dakika|dk|m|min|mins|minute|minutes|saniye|sn|sec|secs|s)\b/gi;
  let totalMs = 0;
  let matched = false;
  let m;

  while ((m = re.exec(raw)) !== null) {
    matched = true;
    const val = Number(m[1]);
    const unit = m[2].toLowerCase();
    if (['gün', 'gun', 'g', 'd', 'day', 'days'].includes(unit)) {
      totalMs += val * 24 * 60 * 60 * 1000;
    } else if (['saat', 'sa', 'h', 'hr', 'hrs', 'hour', 'hours'].includes(unit)) {
      totalMs += val * 60 * 60 * 1000;
    } else if (['dakika', 'dk', 'm', 'min', 'mins', 'minute', 'minutes'].includes(unit)) {
      totalMs += val * 60 * 1000;
    } else if (['saniye', 'sn', 'sec', 'secs', 's'].includes(unit)) {
      totalMs += val * 1000;
    }
  }

  if (!matched || totalMs < 10_000) return null; // En az 10 saniye
  if (totalMs > MAX_MS) return null; // En fazla 30 gün
  return totalMs;
}

/**
 * Kriptografik olarak adil (crypto.randomInt) benzersiz kazanan seçimi.
 * Opsiyonel weightMap (userId -> 1|2|3...) ile VIP / Mağaza 2x bilet desteği sunar.
 */
function pickRandomWinners(participants, count, excludeIds = [], weightMap = null) {
  const excludeSet = new Set(excludeIds);
  const uniqueUsers = [...new Set(participants)].filter((id) => !excludeSet.has(id));
  const winners = [];
  const target = Math.min(Math.max(1, count), uniqueUsers.length);

  // Ağırlıklı havuz (her kazanan seçilince tüm biletleri havuzdan çıkarılır)
  let pool = [];
  for (const id of uniqueUsers) {
    const w = weightMap && Number(weightMap[id]) > 1 ? Math.min(5, Math.floor(Number(weightMap[id]))) : 1;
    for (let k = 0; k < w; k++) pool.push(id);
  }

  for (let i = 0; i < target && pool.length > 0; i++) {
    const idx = crypto.randomInt(0, pool.length);
    const chosen = pool[idx];
    winners.push(chosen);
    pool = pool.filter((id) => id !== chosen);
  }
  return winners;
}

module.exports = {
  loadGiveaways,
  saveGiveaways,
  parseDurationMs,
  pickRandomWinners,
};
