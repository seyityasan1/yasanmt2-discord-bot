const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const {
  joinVoiceChannel,
  createAudioPlayer,
  createAudioResource,
  AudioPlayerStatus,
  VoiceConnectionStatus,
  NoSubscriberBehavior,
  StreamType,
  entersState,
  getVoiceConnection,
} = require('@discordjs/voice');

let ffmpegPath = 'ffmpeg';
try {
  const staticPath = require('ffmpeg-static');
  if (staticPath && fs.existsSync(staticPath)) {
    ffmpegPath = staticPath;
  }
} catch {
  // Sistem ffmpeg fallback
}

const DATA_DIR = path.join(__dirname, 'data');
const RADIO_FILE = path.join(DATA_DIR, 'radio.json');

const RADIO_STATIONS = {
  mydonose: {
    key: 'mydonose',
    name: '📻 Radyo Mydonose',
    url: 'https://playerservices.streamtheworld.com/api/livestream-redirect/RADIO_MYDONOSE.mp3',
  },
  superfm: {
    key: 'superfm',
    name: '🎵 Süper FM',
    url: 'https://playerservices.streamtheworld.com/api/livestream-redirect/SUPER_FM.mp3',
  },
  metrofm: {
    key: 'metrofm',
    name: '🎧 Metro FM',
    url: 'https://playerservices.streamtheworld.com/api/livestream-redirect/METRO_FM.mp3',
  },
  joyturk: {
    key: 'joyturk',
    name: '🎸 JoyTürk',
    url: 'https://playerservices.streamtheworld.com/api/livestream-redirect/JOY_TURK.mp3',
  },
  powerturk: {
    key: 'powerturk',
    name: '🔥 PowerTürk',
    url: 'https://live.powerapp.com.tr/powerturk/mpeg/icecast.audio',
  },
  fenomen: {
    key: 'fenomen',
    name: '⚡ Radyo Fenomen',
    url: 'https://live.radyofenomen.com/fenomen/128/icecast.audio',
  },
};

function loadRadioConfig() {
  try {
    if (fs.existsSync(RADIO_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(RADIO_FILE, 'utf8'));
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // Boş varsayılana dön
  }
  return {};
}

function saveRadioConfig(config) {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(RADIO_FILE, JSON.stringify(config, null, 2), 'utf8');
  } catch (err) {
    console.log('⚠️ Radyo ayarı kaydedilemedi:', err.message);
  }
}

// Aktif sunucu radyo oturumları (guildId -> session)
const sessions = new Map();

function killFfmpeg(session) {
  if (!session || !session.ffmpeg) return;
  try {
    const proc = session.ffmpeg;
    session.ffmpeg = null;
    proc.stdout?.removeAllListeners();
    proc.stderr?.removeAllListeners();
    proc.removeAllListeners();
    if (!proc.killed) {
      proc.kill('SIGKILL');
    }
  } catch {
    // yoksay
  }
}

function clearTimers(session) {
  if (!session) return;
  if (session.retryTimer) {
    clearTimeout(session.retryTimer);
    session.retryTimer = null;
  }
  if (session.stableTimer) {
    clearTimeout(session.stableTimer);
    session.stableTimer = null;
  }
}

function spawnStreamResource(session) {
  killFfmpeg(session);

  const volFactor = Math.max(0.1, Math.min(1.5, (session.volume || 80) / 100)).toFixed(2);
  const args = [
    '-loglevel', 'error',
    '-reconnect', '1',
    '-reconnect_streamed', '1',
    '-reconnect_delay_max', '5',
    '-user_agent', 'Mozilla/5.0 (YASAN-MT2-RadioBot)',
    '-i', session.url,
    '-vn',
    '-af', `volume=${volFactor}`,
    '-c:a', 'libopus',
    '-b:a', '96k',
    '-ar', '48000',
    '-ac', '2',
    '-f', 'ogg',
    'pipe:1',
  ];

  const proc = spawn(ffmpegPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  session.ffmpeg = proc;

  proc.on('error', (err) => {
    console.log(`⚠️ Radyo FFmpeg hatası (${session.stationName}): ${err.message}`);
  });
  proc.stdout.on('error', () => {});
  proc.stderr.on('data', (chunk) => {
    const msg = chunk.toString().trim();
    if (msg) session.lastError = msg.slice(0, 200);
  });

  const resource = createAudioResource(proc.stdout, {
    inputType: StreamType.OggOpus,
  });
  return resource;
}

function playIntoSession(session) {
  if (!session || session.stopped) return;
  clearTimers(session);

  try {
    const resource = spawnStreamResource(session);
    session.player.play(resource);
    session.stableTimer = setTimeout(() => {
      session.retryDelayMs = 3000;
    }, 30_000);
  } catch (err) {
    session.lastError = err.message;
    scheduleStreamRestart(session, `stream başlatma hatası: ${err.message}`);
  }
}

function scheduleStreamRestart(session, reason) {
  if (!session || session.stopped || session.retryTimer) return;
  killFfmpeg(session);
  const delay = session.retryDelayMs || 3000;
  session.retryDelayMs = Math.min(30_000, Math.round(delay * 1.6));
  session.reconnectCount = (session.reconnectCount || 0) + 1;
  console.log(`🔄 Radyo yeniden bağlanıyor (${session.stationName}, ${Math.round(delay / 1000)}sn sonra): ${reason}`);

  session.retryTimer = setTimeout(() => {
    session.retryTimer = null;
    if (!session.stopped) {
      playIntoSession(session);
    }
  }, delay);
}

function stopSessionInternal(guildId, destroyConn = true) {
  const session = sessions.get(guildId);
  if (session) {
    session.stopped = true;
    clearTimers(session);
    killFfmpeg(session);
    try {
      session.player.removeAllListeners();
      session.player.stop(true);
    } catch {}
    if (destroyConn) {
      try {
        session.connection.removeAllListeners();
        session.connection.destroy();
      } catch {}
    }
    sessions.delete(guildId);
  } else if (destroyConn) {
    const existing = getVoiceConnection(guildId);
    if (existing) {
      try {
        existing.destroy();
      } catch {}
    }
  }
}

async function startRadio({ guild, channel, stationKey, customUrl, volume = 80, onStateChange }) {
  const preset = stationKey ? RADIO_STATIONS[stationKey] : null;
  const streamUrl = (customUrl || preset?.url || RADIO_STATIONS.mydonose.url).trim();

  if (!/^https?:\/\//i.test(streamUrl)) {
    throw new Error('Geçerli bir `http://` veya `https://` canlı radyo yayın linki gir.');
  }

  let parsedHost = 'Canlı Yayın';
  try {
    parsedHost = new URL(streamUrl).hostname.replace(/^www\./, '');
  } catch {
    throw new Error('Geçersiz radyo linki formatı! Örnek: `https://.../stream.mp3`');
  }

  const stationName = customUrl
    ? `📻 Özel Radyo (${parsedHost})`
    : preset?.name || RADIO_STATIONS.mydonose.name;

  const safeVol = Math.max(10, Math.min(150, Number(volume) || 80));

  // Önceki oturumu temiz kapat
  stopSessionInternal(guild.id, true);

  const connection = joinVoiceChannel({
    channelId: channel.id,
    guildId: guild.id,
    adapterCreator: guild.voiceAdapterCreator,
    selfDeaf: true,
    selfMute: false,
  });

  // Ses bağlantısının Ready olmasını bekle (UDP / yetki doğrulaması)
  try {
    await entersState(connection, VoiceConnectionStatus.Ready, 20_000);
  } catch (err) {
    try {
      connection.destroy();
    } catch {}
    throw new Error(
      'Ses kanalına bağlanılamadı (20sn zaman aşımı). Botun kanala **Bağlan & Konuş** yetkisi olduğunu kontrol et; ' +
        'yetkiler tamsa bulut sunucunun (Render) ağı Discord UDP ses trafiğini kısıtlıyor olabilir.'
    );
  }

  const player = createAudioPlayer({
    behaviors: {
      noSubscriber: NoSubscriberBehavior.Play,
    },
  });

  const session = {
    guildId: guild.id,
    channelId: channel.id,
    stationKey: customUrl ? 'custom' : preset?.key || 'mydonose',
    stationName,
    url: streamUrl,
    volume: safeVol,
    connection,
    player,
    ffmpeg: null,
    retryTimer: null,
    stableTimer: null,
    retryDelayMs: 3000,
    reconnectCount: 0,
    startedAt: Date.now(),
    lastError: '',
    stopped: false,
  };

  sessions.set(guild.id, session);
  connection.subscribe(player);

  // Yayın koparsa otomatik tekrar başlat (7/24 kesintisiz)
  player.on(AudioPlayerStatus.Idle, () => {
    if (!session.stopped) {
      scheduleStreamRestart(session, 'yayın akışı durdu (Idle)');
    }
  });

  player.on('error', (err) => {
    session.lastError = err.message;
    if (!session.stopped) {
      scheduleStreamRestart(session, `player hatası: ${err.message}`);
    }
  });

  // Ses bağlantısı koparsa otomatik kurtar veya yeniden katıl
  connection.on(VoiceConnectionStatus.Disconnected, async () => {
    if (session.stopped) return;
    try {
      await Promise.race([
        entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
        entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
      ]);
      // Discord kendisi yeniden bağlanıyor
    } catch {
      if (session.stopped) return;
      console.log(`⚠️ Radyo ses bağlantısı koptu (${guild.name}), 5sn sonra tekrar bağlanılıyor...`);
      stopSessionInternal(guild.id, true);
      setTimeout(async () => {
        const cfg = loadRadioConfig()[guild.id];
        if (!cfg || !cfg.enabled) return;
        const freshCh = guild.channels.cache.get(cfg.channelId) || (await guild.channels.fetch(cfg.channelId).catch(() => null));
        if (!freshCh) return;
        startRadio({
          guild,
          channel: freshCh,
          stationKey: cfg.stationKey === 'custom' ? null : cfg.stationKey,
          customUrl: cfg.stationKey === 'custom' ? cfg.url : null,
          volume: cfg.volume,
          onStateChange,
        }).catch((e) => console.log(`⚠️ Radyo otomatik yeniden bağlanma hatası: ${e.message}`));
      }, 5_000);
    }
  });

  // Akışı başlat
  playIntoSession(session);

  // Kalıcı ayar + bulut yedeği
  const cfg = loadRadioConfig();
  cfg[guild.id] = {
    enabled: true,
    guildId: guild.id,
    channelId: channel.id,
    stationKey: session.stationKey,
    stationName: session.stationName,
    url: session.url,
    volume: session.volume,
    updatedAt: Date.now(),
  };
  saveRadioConfig(cfg);
  if (typeof onStateChange === 'function') onStateChange();

  console.log(`📻 7/24 Radyo başladı: ${session.stationName} -> #${channel.name} (${guild.name})`);
  return session;
}

function stopRadio(guildId, onStateChange) {
  const hadSession = sessions.has(guildId);
  stopSessionInternal(guildId, true);

  const cfg = loadRadioConfig();
  if (cfg[guildId]) {
    cfg[guildId].enabled = false;
    cfg[guildId].updatedAt = Date.now();
    saveRadioConfig(cfg);
    if (typeof onStateChange === 'function') onStateChange();
  }
  return hadSession;
}

function getRadioStatus(guildId) {
  const session = sessions.get(guildId);
  if (!session) return null;
  return {
    stationName: session.stationName,
    stationKey: session.stationKey,
    url: session.url,
    channelId: session.channelId,
    volume: session.volume,
    voiceStatus: session.connection?.state?.status || 'unknown',
    playerStatus: session.player?.state?.status || 'unknown',
    startedAt: session.startedAt,
    reconnectCount: session.reconnectCount,
    lastError: session.lastError,
  };
}

function getActiveRadioCount() {
  return sessions.size;
}

async function resumeSavedRadios(client, onStateChange) {
  const cfg = loadRadioConfig();
  for (const [guildId, entry] of Object.entries(cfg)) {
    if (!entry || !entry.enabled || !entry.channelId) continue;
    const guild = client.guilds.cache.get(guildId);
    if (!guild) continue;
    const ch = guild.channels.cache.get(entry.channelId) || (await guild.channels.fetch(entry.channelId).catch(() => null));
    if (!ch) continue;
    try {
      await startRadio({
        guild,
        channel: ch,
        stationKey: entry.stationKey === 'custom' ? null : entry.stationKey,
        customUrl: entry.stationKey === 'custom' ? entry.url : null,
        volume: entry.volume || 80,
        onStateChange,
      });
    } catch (err) {
      console.log(`⚠️ Kayıtlı 7/24 radyo devam ettirilemedi (${guild.name}): ${err.message}`);
    }
  }
}

function shutdownAllRadios() {
  for (const guildId of [...sessions.keys()]) {
    stopSessionInternal(guildId, true);
  }
}

module.exports = {
  RADIO_STATIONS,
  loadRadioConfig,
  saveRadioConfig,
  startRadio,
  stopRadio,
  getRadioStatus,
  getActiveRadioCount,
  resumeSavedRadios,
  shutdownAllRadios,
};
