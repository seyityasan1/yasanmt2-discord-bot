const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const { Readable, PassThrough, Transform } = require('stream');
const prism = require('prism-media');
const { Routes } = require('discord.js');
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

// FFmpeg ve libopus desteğini başlangıçta doğrula
let ffmpegHasLibopus = false;
try {
  const encOut = execFileSync(ffmpegPath, ['-hide_banner', '-encoders'], {
    encoding: 'utf8',
    timeout: 5000,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  ffmpegHasLibopus = encOut.includes('libopus');
  console.log(`🎛️ Radyo FFmpeg hazır: ${ffmpegPath} (libopus: ${ffmpegHasLibopus ? 'evet' : 'hayır -> PCM/opusscript'})`);
} catch (err) {
  console.log(`⚠️ Radyo FFmpeg kontrol uyarısı (${ffmpegPath}): ${err.message}`);
}

// RFC 6716 Opus çoklu kare (40ms/60ms code=1,2,3) paketlerini Discord'un istediği
// tam 20ms (code=0) tekli Opus karelerine sıfır CPU / sıfır FFmpeg ile böler!
function readOpusFrameLen(buf, offset) {
  if (offset >= buf.length) return null;
  const b0 = buf[offset];
  if (b0 < 252) return { len: b0, next: offset + 1 };
  if (offset + 1 >= buf.length) return null;
  return { len: 4 * buf[offset + 1] + b0, next: offset + 2 };
}

function splitOpusPacketToSingleFrames(pkt) {
  if (!pkt || pkt.length < 2) return [pkt];
  const toc = pkt[0];
  const code = toc & 0x03;
  if (code === 0) return [pkt];

  const singleToc = toc & 0xfc;
  if (code === 1) {
    const dataLen = pkt.length - 1;
    if (dataLen <= 0 || dataLen % 2 !== 0) return [pkt];
    const half = dataLen / 2;
    return [
      Buffer.concat([Buffer.from([singleToc]), pkt.subarray(1, 1 + half)]),
      Buffer.concat([Buffer.from([singleToc]), pkt.subarray(1 + half)]),
    ];
  }
  if (code === 2) {
    const r = readOpusFrameLen(pkt, 1);
    if (!r || r.next + r.len > pkt.length) return [pkt];
    return [
      Buffer.concat([Buffer.from([singleToc]), pkt.subarray(r.next, r.next + r.len)]),
      Buffer.concat([Buffer.from([singleToc]), pkt.subarray(r.next + r.len)]),
    ];
  }

  // code === 3: M adet kare (ör. Dance Wave 60ms = 3x20ms)
  const flags = pkt[1];
  const vbr = Boolean(flags & 0x80);
  const hasPadding = Boolean(flags & 0x40);
  const M = flags & 0x3f;
  if (M <= 1) return [pkt];

  let pos = 2;
  let padBytes = 0;
  if (hasPadding) {
    while (pos < pkt.length) {
      const p = pkt[pos++];
      if (p === 255) padBytes += 254;
      else {
        padBytes += p;
        break;
      }
    }
  }
  const end = pkt.length - padBytes;
  if (end <= pos) return [pkt];
  const out = [];

  if (!vbr) {
    const total = end - pos;
    if (total <= 0 || total % M !== 0) return [pkt];
    const fLen = total / M;
    for (let i = 0; i < M; i++) {
      out.push(Buffer.concat([Buffer.from([singleToc]), pkt.subarray(pos + i * fLen, pos + (i + 1) * fLen)]));
    }
    return out;
  }

  const lengths = [];
  for (let i = 0; i < M - 1; i++) {
    const r = readOpusFrameLen(pkt, pos);
    if (!r) return [pkt];
    lengths.push(r.len);
    pos = r.next;
  }
  for (let i = 0; i < M - 1; i++) {
    if (pos + lengths[i] > end) return [pkt];
    out.push(Buffer.concat([Buffer.from([singleToc]), pkt.subarray(pos, pos + lengths[i])]));
    pos += lengths[i];
  }
  if (pos > end) return [pkt];
  out.push(Buffer.concat([Buffer.from([singleToc]), pkt.subarray(pos, end)]));
  return out;
}

class OpusFrameSplitter extends Transform {
  constructor() {
    super({ objectMode: true, highWaterMark: 150 }); // 150 * 20ms = 3 saniyelik pürüzsüz tampon
  }
  _transform(pkt, _enc, cb) {
    try {
      const frames = splitOpusPacketToSingleFrames(pkt);
      for (const f of frames) {
        if (f && f.length > 0) this.push(f);
      }
      cb();
    } catch {
      this.push(pkt);
      cb();
    }
  }
}

const OPUS_TAGS_SIG = Buffer.from('OpusTags');

function parseOpusTagsTrack(buf) {
  const idx = buf.indexOf(OPUS_TAGS_SIG);
  if (idx < 0 || idx + 16 > buf.length) return null;
  let pos = idx + 8;
  const vendorLen = buf.readUInt32LE(pos);
  pos += 4;
  if (vendorLen > 512 || pos + vendorLen + 4 > buf.length) return null;
  pos += vendorLen;
  const commentCount = Math.min(32, buf.readUInt32LE(pos));
  pos += 4;

  let artist = '';
  let title = '';
  for (let i = 0; i < commentCount; i++) {
    if (pos + 4 > buf.length) break;
    const len = buf.readUInt32LE(pos);
    pos += 4;
    if (len > 512 || pos + len > buf.length) break;
    const entry = buf.subarray(pos, pos + len).toString('utf8').trim();
    pos += len;
    const eq = entry.indexOf('=');
    if (eq <= 0) continue;
    const k = entry.slice(0, eq).toUpperCase();
    const v = entry.slice(eq + 1).replace(/[\x00-\x1f]/g, '').trim();
    if (k === 'ARTIST' && v) artist = v;
    else if (k === 'TITLE' && v) title = v;
  }

  let track = '';
  if (artist && title) {
    track = title.toLowerCase().includes(artist.toLowerCase()) ? title : `${artist} - ${title}`;
  } else {
    track = title || artist;
  }
  track = track.replace(/\s+/g, ' ').trim();
  if (!track || track.length < 3) return null;
  // Jenerik istasyon kimliklerini şarkı adı sayma
  if (/^(dance wave!?|dance wave retro!?|r2webstream|live broadcaster|kompresseeritud|radio \d+|nightwave plaza)/i.test(track)) {
    return null;
  }
  return track.slice(0, 110);
}

// Sıfır CPU: Ogg/Opus akışından yeni şarkı başladığında gelen OpusTags başlığını okur
class OpusTagsSniffer extends Transform {
  constructor(onTrack) {
    super({ highWaterMark: 1 << 17 });
    this.onTrack = onTrack;
    this.tail = Buffer.alloc(0);
    this.capturing = null;
  }
  _transform(chunk, _enc, cb) {
    try {
      if (this.capturing) {
        this.capturing = Buffer.concat([this.capturing, chunk]);
        if (this.capturing.length >= 1536) {
          const track = parseOpusTagsTrack(this.capturing);
          this.capturing = null;
          if (track && this.onTrack) this.onTrack(track);
        }
      } else {
        const hay = this.tail.length ? Buffer.concat([this.tail, chunk]) : chunk;
        const idx = hay.indexOf(OPUS_TAGS_SIG);
        if (idx >= 0) {
          const slice = hay.subarray(idx);
          if (slice.length >= 1024) {
            const track = parseOpusTagsTrack(slice);
            if (track && this.onTrack) this.onTrack(track);
          } else {
            this.capturing = Buffer.from(slice);
          }
        }
        this.tail = chunk.length > 16 ? Buffer.from(chunk.subarray(chunk.length - 16)) : Buffer.from(chunk);
      }
    } catch {}
    this.push(chunk);
    cb();
  }
}

const DATA_DIR = path.join(__dirname, 'data');
const RADIO_FILE = path.join(DATA_DIR, 'radio.json');

const RADIO_STATIONS = {
  cityhits: {
    key: 'cityhits',
    name: '🌟 City Radio (Güncel Yabancı Top 40 — 0 Kasma)',
    url: 'https://play.global.audio/city.opus',
    directOpus: true,
    fallbacks: ['https://icecast.err.ee/r2pop.opus', 'https://play.global.audio/nrj.opus'],
  },
  energyhits: {
    key: 'energyhits',
    name: '🔥 NRJ / Energy (Yabancı Hit & Parti — 0 Kasma)',
    url: 'https://play.global.audio/nrj.opus',
    directOpus: true,
    fallbacks: ['http://stream.radioreklama.bg/nrj.opus', 'https://play.global.audio/city.opus'],
  },
  novahouse: {
    key: 'novahouse',
    name: '🌊 Radio Nova (Deep & Vocal House — 0 Kasma)',
    url: 'https://play.global.audio/nova.opus',
    directOpus: true,
    fallbacks: ['https://dancewave.online/dance.opus'],
  },
  r2pop: {
    key: 'r2pop',
    name: '🎵 R2 Pop (Reklamsız Yabancı Pop — 0 Kasma)',
    url: 'https://icecast.err.ee/r2pop.opus',
    directOpus: true,
    fallbacks: ['https://play.global.audio/city.opus'],
  },
  r2rap: {
    key: 'r2rap',
    name: '🎤 R2 Rap (Yabancı Hip-Hop & Rap — 0 Kasma)',
    url: 'https://icecast.err.ee/r2p.opus',
    directOpus: true,
    fallbacks: ['https://icecast.err.ee/r2alternatiiv.opus'],
  },
  cyberclub: {
    key: 'cyberclub',
    name: '⚡ CYBERStacja (EDM / DJ Mix — 0 Kasma)',
    url: 'https://sc.cyberstacja.pl/listen/cyberstacja/radio.opus',
    directOpus: true,
    fallbacks: ['https://dancewave.online/dance.opus'],
  },
  dancewave: {
    key: 'dancewave',
    name: '💃 Dance Wave! (Club/EDM — 0 Kasma)',
    url: 'https://dancewave.online/dance.opus',
    directOpus: true,
    fallbacks: ['https://retro.dancewave.online/retrodance.opus'],
  },
  danceretro: {
    key: 'danceretro',
    name: '🪩 Dance Retro (2000s Club — 0 Kasma)',
    url: 'https://retro.dancewave.online/retrodance.opus',
    directOpus: true,
    fallbacks: ['https://dancewave.online/dance.opus'],
  },
  nightwave: {
    key: 'nightwave',
    name: '🌙 Nightwave Plaza (Lo-Fi / Chill — 0 Kasma)',
    url: 'https://radio.plaza.one/opus',
    directOpus: true,
    fallbacks: ['https://stream.nightride.fm/chillsynth.ogg'],
  },
  darksynth: {
    key: 'darksynth',
    name: '😈 Darksynth Boss Fight (0 Kasma)',
    url: 'https://stream.nightride.fm/darksynth.ogg',
    directOpus: true,
    fallbacks: ['https://stream.nightride.fm/nightride.ogg'],
  },
  nightride: {
    key: 'nightride',
    name: '🌃 Nightride Synthwave (0 Kasma)',
    url: 'https://stream.nightride.fm/nightride.ogg',
    directOpus: true,
    fallbacks: [],
  },
  chillsynth: {
    key: 'chillsynth',
    name: '🎧 ChillSynth Farm (0 Kasma)',
    url: 'https://stream.nightride.fm/chillsynth.ogg',
    directOpus: true,
    fallbacks: [],
  },
  mydonose: {
    key: 'mydonose',
    name: '📻 Radyo Mydonose',
    url: 'https://playerservices.streamtheworld.com/api/livestream-redirect/RADIO_MYDONOSE.mp3',
    directOpus: false,
    fallbacks: [
      'https://playerservices.streamtheworld.com/api/livestream-redirect/RADIO_MYDONOSEAAC.aac',
      'https://playerservices.streamtheworld.com/api/livestream-redirect/RADIO_MYDONOSE_SC',
      'https://playerservices.streamtheworld.com/api/livestream-redirect/SC010_SO1AAC.aac',
    ],
  },
  superfm: {
    key: 'superfm',
    name: '🎵 Süper FM',
    url: 'https://playerservices.streamtheworld.com/api/livestream-redirect/SUPER_FM.mp3',
    directOpus: false,
    fallbacks: ['https://playerservices.streamtheworld.com/api/livestream-redirect/SUPER_FMAAC.aac'],
  },
  metrofm: {
    key: 'metrofm',
    name: '🎧 Metro FM',
    url: 'https://playerservices.streamtheworld.com/api/livestream-redirect/METRO_FM.mp3',
    directOpus: false,
    fallbacks: ['https://playerservices.streamtheworld.com/api/livestream-redirect/METRO_FMAAC.aac'],
  },
  joyturk: {
    key: 'joyturk',
    name: '🎸 JoyTürk',
    url: 'https://playerservices.streamtheworld.com/api/livestream-redirect/JOY_TURK.mp3',
    directOpus: false,
    fallbacks: ['https://playerservices.streamtheworld.com/api/livestream-redirect/JOY_TURKAAC.aac'],
  },
  powerturk: {
    key: 'powerturk',
    name: '🔥 PowerTürk',
    url: 'https://live.powerapp.com.tr/powerturk/mpeg/icecast.audio',
    directOpus: false,
    fallbacks: [],
  },
  fenomen: {
    key: 'fenomen',
    name: '⚡ Radyo Fenomen',
    url: 'https://live.radyofenomen.com/fenomen/128/icecast.audio',
    directOpus: false,
    fallbacks: [],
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

// Aktif sunucu radyo oturumları (guildId -> session) ve yeniden bağlanma zamanlayıcıları
const sessions = new Map();
const reconnectTimers = new Map();

function clearGuildReconnectTimer(guildId) {
  const t = reconnectTimers.get(guildId);
  if (t) {
    clearTimeout(t);
    reconnectTimers.delete(guildId);
  }
}

async function setVoiceChannelStatus(guild, channelId, statusText) {
  try {
    if (!guild?.client?.rest || !channelId) return;
    await guild.client.rest.put(Routes.channelVoiceStatus(channelId), {
      body: { status: statusText ? String(statusText).slice(0, 480) : '' },
    });
  } catch {
    // Yetki veya desteklenmeyen kanalda sessizce geç
  }
}

function killFfmpeg(session) {
  if (!session) return;
  if (session.abortController) {
    try {
      session.abortController.abort();
    } catch {}
    session.abortController = null;
  }
  if (session.webStream) {
    try {
      session.webStream.destroy();
    } catch {}
    session.webStream = null;
  }
  if (session.smoothIn) {
    try {
      session.smoothIn.destroy();
    } catch {}
    session.smoothIn = null;
  }
  if (session.smoothOut) {
    try {
      session.smoothOut.destroy();
    } catch {}
    session.smoothOut = null;
  }
  if (session.demuxer) {
    try {
      session.demuxer.destroy();
    } catch {}
    session.demuxer = null;
  }
  if (session.splitter) {
    try {
      session.splitter.destroy();
    } catch {}
    session.splitter = null;
  }
  if (session.ffmpeg) {
    try {
      const proc = session.ffmpeg;
      session.ffmpeg = null;
      proc.stdin?.removeAllListeners();
      proc.stdout?.removeAllListeners();
      proc.stderr?.removeAllListeners();
      proc.removeAllListeners();
      if (!proc.killed) {
        proc.kill('SIGKILL');
      }
    } catch {}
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

function detectInputFormat(contentType, url) {
  const ct = (contentType || '').toLowerCase();
  const u = (url || '').toLowerCase();
  if (ct.includes('mpegurl') || u.includes('.m3u8')) return 'hls';
  if (ct.includes('mpeg') || u.includes('.mp3')) return 'mp3';
  if (ct.includes('aac') || u.includes('.aac')) return 'aac';
  if (ct.includes('ogg') || u.includes('.ogg')) return 'ogg';
  return '';
}

async function openAudioStream(urls, abortController) {
  let lastErr = null;
  for (const candidateUrl of urls) {
    // Sadece ilk HTTP bağlantı/header beklemesi için 12sn zaman aşımı;
    // bağlantı kurulup HTTP 200 gelince timer HEMEN temizlenir (canlı yayın asla 12sn'de kesilmez!)
    let timedOut = false;
    const connectTimer = setTimeout(() => {
      timedOut = true;
      try {
        abortController.abort();
      } catch {}
    }, 12_000);

    try {
      const res = await fetch(candidateUrl, {
        signal: abortController.signal,
        redirect: 'follow',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          Accept: '*/*',
          'Icy-MetaData': '0',
        },
      });
      clearTimeout(connectTimer);

      if (!res.ok || !res.body) {
        await res.body?.cancel().catch(() => {});
        lastErr = new Error(`HTTP ${res.status} (${candidateUrl})`);
        console.log(`⚠️ Radyo akış denemesi başarısız: ${lastErr.message}`);
        continue;
      }
      const contentType = res.headers.get('content-type') || '';
      return { res, finalUrl: res.url || candidateUrl, contentType };
    } catch (err) {
      clearTimeout(connectTimer);
      if (abortController.signal.aborted && !timedOut) throw err;
      lastErr = timedOut ? new Error(`Bağlantı zaman aşımı (12sn): ${candidateUrl}`) : err;
      console.log(`⚠️ Radyo bağlantı denemesi başarısız (${candidateUrl}): ${lastErr.message}`);
      if (timedOut) break;
    }
  }
  throw lastErr || new Error('Radyo akışı açılamadı');
}

async function spawnStreamResource(session) {
  killFfmpeg(session);

  const ac = new AbortController();
  session.abortController = ac;

  const candidateUrls = [session.url, ...(session.fallbacks || [])].filter(Boolean);
  const isDirectHls = candidateUrls[0].toLowerCase().includes('.m3u8');

  const volNum = Math.max(10, Math.min(150, Number(session.volume) || 100));
  const volArgs = volNum !== 100 ? ['-af', `volume=${(volNum / 100).toFixed(2)}`] : [];

  // Render Free (0.1 vCPU) için ultra düşük CPU + sıfır takılma (20ms OggOpus paketleri)
  const outputArgs = ffmpegHasLibopus
    ? [
        '-vn',
        ...volArgs,
        '-c:a', 'libopus',
        '-b:a', '64k',
        '-compression_level', '0',
        '-application', 'audio',
        '-frame_duration', '20',
        '-page_duration', '20000',
        '-flush_packets', '1',
        '-ar', '48000',
        '-ac', '2',
        '-f', 'ogg',
        'pipe:1',
      ]
    : ['-vn', ...volArgs, '-f', 's16le', '-ar', '48000', '-ac', '2', 'pipe:1'];
  const streamType = ffmpegHasLibopus ? StreamType.OggOpus : StreamType.Raw;

  if (isDirectHls) {
    const args = ['-loglevel', 'error', '-threads', '1', '-reconnect', '1', '-reconnect_streamed', '1', '-i', candidateUrls[0], ...outputArgs];
    const proc = spawn(ffmpegPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    session.ffmpeg = proc;
    attachFfmpegLogs(session, proc);
    const smoothOut = new PassThrough({ highWaterMark: 1 << 17 });
    smoothOut.on('error', () => {});
    session.smoothOut = smoothOut;
    proc.stdout.pipe(smoothOut);
    return createAudioResource(smoothOut, { inputType: streamType });
  }

  // Node'un kendi modern TLS/HTTPS motoruyla akışı aç -> FFmpeg'in stdin'ine (pipe:0) ver!
  // Böylece Linux static ffmpeg TLS/CA sertifika hataları %100 ortadan kalkar.
  const { res, finalUrl, contentType } = await openAudioStream(candidateUrls, ac);
  if (session.stopped) {
    ac.abort();
    return null;
  }

  const fmt = detectInputFormat(contentType, finalUrl);
  const canBypassFfmpeg =
    volNum === 100 &&
    (session.directOpus || /\.opus(\?|$)/i.test(finalUrl));

  if (canBypassFfmpeg) {
    // SIFIR FFMPEG / SIFIR CPU DÖNÜŞTÜRME!
    // OggDemuxer -> RFC 6716 OpusFrameSplitter (60ms -> 3x20ms kare) -> 3sn tampon -> StreamType.Opus!
    session.mode = 'direct-opus';
    console.log(`⚡ Sıfır-FFmpeg Doğrudan 20ms Opus Akışı (${session.stationName}): HTTP ${res.status} [${contentType || 'audio/ogg'}] — 0 Kasma Modu!`);

    const nodeStream = Readable.fromWeb(res.body);
    const cleanStation = session.stationName.replace(/\s*\([^)]*0 Kasma[^)]*\)/gi, '').trim();
    const smoothOut = new OpusTagsSniffer((track) => {
      if (session.stopped || !track || track === session.nowPlaying) return;
      session.nowPlaying = track;
      const now = Date.now();
      if (now - (session.lastStatusUpdateAt || 0) >= 15_000 && session.guild) {
        session.lastStatusUpdateAt = now;
        setVoiceChannelStatus(session.guild, session.channelId, `🎵 ${track} • ${cleanStation}`);
      }
    });
    const demuxer = new prism.opus.OggDemuxer();
    const splitter = new OpusFrameSplitter();
    session.webStream = nodeStream;
    session.smoothOut = smoothOut;
    session.demuxer = demuxer;
    session.splitter = splitter;

    nodeStream.on('error', (err) => {
      if (!session.stopped && !ac.signal.aborted) {
        session.lastError = `HTTP akış hatası: ${err.message}`;
        console.log(`⚠️ Doğrudan Opus akışı kesildi (${session.stationName}): ${err.message}`);
      }
    });
    smoothOut.on('error', () => {});
    demuxer.on('error', (err) => {
      if (!session.stopped) console.log(`⚠️ OggDemuxer uyarısı (${session.stationName}): ${err.message}`);
    });
    splitter.on('error', () => {});

    nodeStream.pipe(smoothOut).pipe(demuxer).pipe(splitter);

    return createAudioResource(splitter, { inputType: StreamType.Opus });
  }

  session.mode = 'ffmpeg';
  console.log(`📡 Radyo akışı bağlandı (${session.stationName}): HTTP ${res.status} [${contentType || 'stream'}] -> format=${fmt || 'auto'} (low-cpu 64k opus)`);

  const inputArgs = ['-loglevel', 'error', '-threads', '1'];
  if (fmt && fmt !== 'hls') {
    inputArgs.push('-f', fmt);
  }
  inputArgs.push('-i', 'pipe:0');

  const proc = spawn(ffmpegPath, [...inputArgs, ...outputArgs], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  session.ffmpeg = proc;
  attachFfmpegLogs(session, proc);

  const nodeStream = Readable.fromWeb(res.body);
  const smoothIn = new PassThrough({ highWaterMark: 1 << 18 }); // 256 KB giriş tamponu
  const smoothOut = new PassThrough({ highWaterMark: 1 << 17 }); // 128 KB çıkış tamponu (takılma önleyici)
  session.webStream = nodeStream;
  session.smoothIn = smoothIn;
  session.smoothOut = smoothOut;

  nodeStream.on('error', (err) => {
    if (!session.stopped && !ac.signal.aborted) {
      session.lastError = `HTTP akış hatası: ${err.message}`;
      console.log(`⚠️ Radyo HTTP akışı kesildi (${session.stationName}): ${err.message}`);
    }
  });
  smoothIn.on('error', () => {});
  smoothOut.on('error', () => {});
  proc.stdin.on('error', () => {});

  nodeStream.pipe(smoothIn).pipe(proc.stdin);
  proc.stdout.pipe(smoothOut);

  return createAudioResource(smoothOut, { inputType: streamType });
}

function attachFfmpegLogs(session, proc) {
  proc.on('error', (err) => {
    session.lastError = `FFmpeg başlatma hatası: ${err.message}`;
    console.log(`❌ Radyo FFmpeg hatası (${session.stationName}): ${err.message}`);
  });
  proc.stdout.on('error', () => {});
  proc.stderr.on('data', (chunk) => {
    const msg = chunk.toString().trim();
    if (msg) {
      session.lastError = msg.slice(0, 220);
      console.log(`⚠️ Radyo FFmpeg stderr (${session.stationName}): ${msg.slice(0, 220)}`);
    }
  });
  proc.on('close', (code) => {
    if (!session.stopped && code !== 0 && code !== null) {
      console.log(`⚠️ Radyo FFmpeg kapandı (${session.stationName}, exit=${code})`);
    }
  });
}

async function playIntoSession(session) {
  if (!session || session.stopped) return;
  clearTimers(session);

  try {
    const resource = await spawnStreamResource(session);
    if (!resource || session.stopped) return;
    session.player.play(resource);
    session.stableTimer = setTimeout(() => {
      session.retryDelayMs = 3000;
    }, 30_000);
  } catch (err) {
    if (session.stopped) return;
    session.lastError = err.message;
    console.log(`❌ Radyo akış hatası (${session.stationName}): ${err.message}`);
    scheduleStreamRestart(session, `akış hatası: ${err.message}`);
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

async function startRadio({ guild, channel, stationKey, customUrl, volume = 100, onStateChange }) {
  const preset = stationKey ? RADIO_STATIONS[stationKey] : null;
  const streamUrl = (customUrl || preset?.url || RADIO_STATIONS.dancewave.url).trim();
  const fallbacks = customUrl ? [] : preset?.fallbacks || RADIO_STATIONS.dancewave.fallbacks || [];
  const directOpus = customUrl
    ? /\.opus(\?|$)/i.test(streamUrl)
    : Boolean(preset ? preset.directOpus : RADIO_STATIONS.dancewave.directOpus);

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
    : preset?.name || RADIO_STATIONS.dancewave.name;

  const safeVol = Math.max(10, Math.min(150, Number(volume) || 100));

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
  } catch {
    try {
      connection.destroy();
    } catch {}
    throw new Error(
      'Ses kanalına bağlanılamadı (20sn zaman aşımı). Botun kanala **Bağlan & Konuş** yetkisi olduğunu kontrol et; ' +
        'yetkiler tamsa sunucu ağı Discord UDP ses trafiğini kısıtlıyor olabilir.'
    );
  }

  const player = createAudioPlayer({
    behaviors: {
      noSubscriber: NoSubscriberBehavior.Play,
      maxMissedFrames: 100,
    },
  });

  const session = {
    guild,
    guildId: guild.id,
    channelId: channel.id,
    stationKey: customUrl ? 'custom' : preset?.key || 'dancewave',
    stationName,
    nowPlaying: '',
    lastStatusUpdateAt: 0,
    url: streamUrl,
    fallbacks,
    directOpus,
    mode: directOpus && safeVol === 100 ? 'direct-opus' : 'ffmpeg',
    volume: safeVol,
    connection,
    player,
    ffmpeg: null,
    webStream: null,
    smoothIn: null,
    smoothOut: null,
    demuxer: null,
    splitter: null,
    abortController: null,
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

  player.on(AudioPlayerStatus.Playing, () => {
    console.log(`▶️ Radyo yayını AKTİF (Playing): ${session.stationName} -> #${channel.name}`);
  });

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

  // Ses bağlantısı koparsa otomatik kurtar veya yeniden katıl (izlenen timer + artan bekleme)
  connection.on(VoiceConnectionStatus.Disconnected, async () => {
    if (session.stopped) return;
    try {
      await Promise.race([
        entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
        entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
      ]);
    } catch {
      if (session.stopped) return;
      console.log(`⚠️ Radyo ses bağlantısı koptu (${guild.name}), yeniden bağlanılıyor...`);
      stopSessionInternal(guild.id, true);
      const attemptRejoin = (delayMs) => {
        clearGuildReconnectTimer(guild.id);
        const timer = setTimeout(async () => {
          reconnectTimers.delete(guild.id);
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
          }).catch((e) => {
            console.log(`⚠️ Radyo otomatik yeniden bağlanma hatası (${Math.round(delayMs / 1000)}sn): ${e.message}`);
            attemptRejoin(Math.min(60_000, Math.round(delayMs * 1.8)));
          });
        }, delayMs);
        reconnectTimers.set(guild.id, timer);
      };
      attemptRejoin(5_000);
    }
  });

  // Akışı başlat ve ses odası canlı durum yazısını güncelle
  clearGuildReconnectTimer(guild.id);
  await playIntoSession(session);
  const cleanName = session.stationName.replace(/\s*\([^)]*0 Kasma[^)]*\)/gi, '').trim();
  setVoiceChannelStatus(guild, channel.id, `📻 ${cleanName} • YASAN MT2`);

  // Kalıcı ayar + bulut yedeği
  const cfg = loadRadioConfig();
  cfg[guild.id] = {
    enabled: true,
    migratedToMusicRoom: true,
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

function stopRadio(guildId, onStateChange, guild = null) {
  clearGuildReconnectTimer(guildId);
  const prev = sessions.get(guildId);
  const hadSession = Boolean(prev);
  const prevChannelId = prev?.channelId || loadRadioConfig()[guildId]?.channelId;
  stopSessionInternal(guildId, true);
  if (guild && prevChannelId) {
    setVoiceChannelStatus(guild, prevChannelId, '');
  }

  const cfg = loadRadioConfig();
  cfg[guildId] = {
    ...(cfg[guildId] || { guildId }),
    enabled: false,
    migratedToMusicRoom: true,
    updatedAt: Date.now(),
  };
  saveRadioConfig(cfg);
  if (typeof onStateChange === 'function') onStateChange();
  return hadSession;
}

function getRadioStatus(guildId) {
  const session = sessions.get(guildId);
  if (!session) return null;
  return {
    stationName: session.stationName,
    nowPlaying: session.nowPlaying || '',
    stationKey: session.stationKey,
    url: session.url,
    channelId: session.channelId,
    volume: session.volume,
    mode: session.mode || 'ffmpeg',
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

  for (const [, guild] of client.guilds.cache) {
    const entry = cfg[guild.id];
    const musicCh = guild.channels.cache.find(
      (c) => c.type === 2 && /müzik|muzik/i.test(c.name)
    );

    // Kullanıcı bilerek /radyo-durdur yaptıysa tekrar açma
    if (entry && entry.enabled === false && entry.migratedToMusicRoom) continue;

    // Yeni 🎵・7/24 Müzik odası açıldıysa ve henüz oraya geçirilmediyse -> sıfır-CPU Dance Wave! ile otomatik başlat!
    if (musicCh && (!entry || !entry.migratedToMusicRoom)) {
      try {
        await startRadio({
          guild,
          channel: musicCh,
          stationKey: 'dancewave',
          customUrl: null,
          volume: 100,
          onStateChange,
        });
      } catch (err) {
        console.log(`⚠️ 🎵・7/24 Müzik otomatik başlatma hatası (${guild.name}): ${err.message}`);
      }
      continue;
    }

    if (!entry || !entry.enabled || !entry.channelId) continue;
    const ch = guild.channels.cache.get(entry.channelId) || (await guild.channels.fetch(entry.channelId).catch(() => null));
    if (!ch) continue;
    try {
      await startRadio({
        guild,
        channel: ch,
        stationKey: entry.stationKey === 'custom' ? null : entry.stationKey,
        customUrl: entry.stationKey === 'custom' ? entry.url : null,
        volume: entry.volume || 100,
        onStateChange,
      });
    } catch (err) {
      console.log(`⚠️ Kayıtlı 7/24 radyo devam ettirilemedi (${guild.name}): ${err.message}`);
    }
  }
}

function shutdownAllRadios() {
  for (const guildId of [...reconnectTimers.keys()]) {
    clearGuildReconnectTimer(guildId);
  }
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
