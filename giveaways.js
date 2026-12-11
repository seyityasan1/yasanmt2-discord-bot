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
 * Örnekler: "30sn", "30s", "15dk", "15m", "2sa", "2s", "2h", "1g", "1d", "1sa 30dk", "2g 12sa"
 */
function parseDurationMs(input) {
  const raw = (input || '').toLowerCase().trim();
  if (!raw) return null;

  // Sadece sayı girilmişse dakika kabul et (örn. "10" => 10 dk)
  if (/^\d+$/.test(raw)) {
    const mins = Number(raw);
    return mins > 0 ? mins * 60 * 1000 : null;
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
  // Maksimum 30 gün
  if (totalMs > 30 * 24 * 60 * 60 * 1000) return null;
  return totalMs;
}

/**
 * Kriptografik olarak adil (crypto.randomInt) benzersiz kazanan seçimi.
 */
function pickRandomWinners(participants, count, excludeIds = []) {
  const excludeSet = new Set(excludeIds);
  const pool = [...new Set(participants)].filter((id) => !excludeSet.has(id));
  const winners = [];
  const target = Math.min(Math.max(1, count), pool.length);

  for (let i = 0; i < target; i++) {
    const idx = crypto.randomInt(0, pool.length);
    winners.push(pool[idx]);
    pool.splice(idx, 1);
  }
  return winners;
}

module.exports = {
  loadGiveaways,
  saveGiveaways,
  parseDurationMs,
  pickRandomWinners,
};
