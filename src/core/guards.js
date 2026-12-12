const { MessageFlags } = require('discord.js');

function isValidHttpUrl(raw) {
  if (!raw || typeof raw !== 'string') return false;
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

async function safeReply(interaction, payload) {
  try {
    const data = typeof payload === 'string' ? { content: payload } : { ...payload };
    if (data.flags === undefined && data.ephemeral !== false && !interaction.deferred && !interaction.replied) {
      // Varsayılan gizli bırakma sadece açıkça istenmişse
    }
    if (interaction.deferred || interaction.replied) {
      delete data.flags;
      delete data.ephemeral;
      return await interaction.editReply(data).catch(() => interaction.followUp({ ...data, flags: MessageFlags.Ephemeral }).catch(() => null));
    }
    return await interaction.reply(data).catch(() => null);
  } catch {
    return null;
  }
}

function installGlobalErrorHandlers() {
  if (global.__yasanGuardsInstalled) return;
  global.__yasanGuardsInstalled = true;

  process.on('unhandledRejection', (reason) => {
    const msg = reason instanceof Error ? reason.stack || reason.message : String(reason);
    console.error('🛡️ [Global Guard] Yakalanan unhandledRejection:', msg.slice(0, 600));
  });

  process.on('uncaughtException', (err) => {
    const msg = err instanceof Error ? err.stack || err.message : String(err);
    console.error('🛡️ [Global Guard] Yakalanan uncaughtException:', msg.slice(0, 600));
  });
}

// Kullanıcı bazlı basit anti-spam soğuma süresi (otomatik temizlenen)
const cooldownMap = new Map();
function checkCooldown(bucket, userId, cooldownMs) {
  const key = `${bucket}:${userId}`;
  const now = Date.now();
  const expiresAt = cooldownMap.get(key) || 0;
  if (now < expiresAt) {
    return Math.ceil((expiresAt - now) / 1000);
  }
  cooldownMap.set(key, now + cooldownMs);
  if (cooldownMap.size > 4000) {
    for (const [k, exp] of cooldownMap) {
      if (exp <= now) cooldownMap.delete(k);
    }
  }
  return 0;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatProgressBar(current, max, len = 10) {
  const ratio = max > 0 ? Math.max(0, Math.min(1, current / max)) : 1;
  const filled = Math.round(ratio * len);
  return '▰'.repeat(filled) + '▱'.repeat(len - filled);
}

module.exports = {
  isValidHttpUrl,
  safeReply,
  installGlobalErrorHandlers,
  checkCooldown,
  escapeHtml,
  formatProgressBar,
};
