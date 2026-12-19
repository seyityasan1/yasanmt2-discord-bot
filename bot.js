require('dotenv').config();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const http = require('http');
const {
  Client,
  GatewayIntentBits,
  ChannelType,
  PermissionFlagsBits,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  SlashCommandBuilder,
  ActivityType,
  MessageFlags,
  AttachmentBuilder,
  Options,
} = require('discord.js');

const {
  COLORS,
  PING_ROLE_BUTTONS,
  CLASS_ROLE_BUTTONS,
  KINGDOM_ROLE_BUTTONS,
  TICKET_TYPES,
  STAFF_ROLE_KEYWORDS,
  MEMBER_ROLE_NAME,
  UNREGISTERED_ROLE_NAME,
  MUSIC_BOT_ROLE_NAME,
  MUSIC_CHANNEL_NAME,
  JOIN_TO_CREATE_CHANNEL_NAME,
} = require('./config');

const {
  loadState,
  saveState,
  resolveYouTubeChannelId,
  isYouTubeShort,
  fetchYouTubeEntries,
  fetchInstagramEntries,
} = require('./feeds');

const {
  loadGiveaways,
  saveGiveaways,
  parseDurationMs,
  pickRandomWinners,
} = require('./giveaways');

const {
  RADIO_STATIONS,
  loadRadioConfig,
  saveRadioConfig,
  startRadio,
  stopRadio,
  getRadioStatus,
  getActiveRadioCount,
  resumeSavedRadios,
  shutdownAllRadios,
} = require('./radio');

// Modüler çekirdek & 16 eklenti modülü (sıfır bozulma izole mimari)
const {
  getDb,
  closeDb,
  isDbEmpty,
  exportDbSnapshotBuffer,
  importDbSnapshotBuffer,
} = require('./src/core/db');
const { installGlobalErrorHandlers, isValidHttpUrl, safeReply } = require('./src/core/guards');
const { Scheduler } = require('./src/core/scheduler');
const { ModuleRouter } = require('./src/core/router');
const { getGiveawayTickets, consumeGiveawayTicket } = require('./src/core/profiles');
const { generateWelcomeCard } = require('./src/core/welcomeCard');
const serverStatsMod = require('./src/modules/serverStats');

const analyticsHealthMod = require('./src/modules/analyticsHealth');
const router = new ModuleRouter();
const scheduler = new Scheduler();
[
  require('./src/modules/metin2News'),
  require('./src/modules/metin2Wiki'),
  require('./src/modules/bossParty'),
  require('./src/modules/metin2Guide'),
  require('./src/modules/economyBlacksmith'),
  require('./src/modules/leveling'),
  require('./src/modules/oxAndRecords'),
  require('./src/modules/youtubeLive'),
  require('./src/modules/twitchLive'),
  require('./src/modules/clipSubmit'),
  require('./src/modules/radioControl'),
  require('./src/modules/polls'),
  require('./src/modules/suggestions'),
  require('./src/modules/moderation'),
  require('./src/modules/helpGuide'),
  serverStatsMod,
  analyticsHealthMod,
].forEach((m) => router.register(m));

installGlobalErrorHandlers();

const TOKEN = process.argv[2] || process.env.DISCORD_TOKEN;

if (!TOKEN || TOKEN === 'BURAYA_BOT_TOKENINI_YAPISTIR') {
  console.error('❌ Lütfen .env dosyasına veya komut satırına geçerli bir Discord Bot Tokenı gir!');
  process.exit(1);
}

const YOUTUBE_URL = (process.env.YOUTUBE_URL || 'https://youtube.com/@yasanmt2').trim();
const YOUTUBE_CHANNEL_ID_ENV = (process.env.YOUTUBE_CHANNEL_ID || '').trim();
const INSTAGRAM_HANDLE = (process.env.INSTAGRAM_HANDLE || 'yasanmt2').replace(/^@/, '').trim();
const INSTAGRAM_RSS_URL = (process.env.INSTAGRAM_RSS_URL || '').trim();
const parsedCheckMin = Number(process.env.CHECK_INTERVAL_MINUTES);
const CHECK_MINUTES = Number.isFinite(parsedCheckMin) && parsedCheckMin >= 1 ? parsedCheckMin : 1.5;
const HTTP_PORT = Number(process.env.PORT || process.env.WEBHOOK_PORT || 0);
const WEBHOOK_SECRET = (process.env.WEBHOOK_SECRET || '').trim();
const BACKUP_MARKER = '📦 [YASAN_BOT_YEDEK]';

// Geçici özel ses odaları, kilitler ve aktif client referansı
const tempVoiceChannels = new Set();
const pendingAnnouncements = new Map();
const creatingTickets = new Set();
const finishingGiveaways = new Set();
const giveawayEditTimers = new Map();
let pollingFeeds = false;
let igWarnedOnce = false;
let activeClient = null;
let httpServer = null;
let cloudBackupTimer = null;
let cloudBackupInFlight = false;
let cloudBackupPendingResync = false;

// =========================================================================
// SLASH KOMUT TANIMLARI
// =========================================================================
const SLASH_COMMANDS = [
  new SlashCommandBuilder()
    .setName('duyuru')
    .setDescription('YASAN MT2 için şık duyuru kartı paylaş (Yetkili)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addStringOption((opt) =>
      opt
        .setName('etiket')
        .setDescription('Duyuruda hangi rol etiketlensin?')
        .setRequired(false)
        .addChoices(
          { name: 'Etiketsiz', value: 'none' },
          { name: '@everyone (Herkes)', value: 'everyone' },
          { name: '@here (Aktifler)', value: 'here' },
          { name: '📺 Video & Shorts Bildirimi', value: '📺 Video & Shorts Bildirimi' },
          { name: '📸 Instagram Reels Bildirimi', value: '📸 Instagram Reels Bildirimi' },
          { name: '🔴 Yayın Bildirimi', value: '🔴 Yayın Bildirimi' },
          { name: '🎁 Çekiliş & Etkinlik', value: '🎁 Çekiliş & Etkinlik' },
          { name: '🐉 Boss & Zindan Ekibi', value: '🐉 Boss & Zindan Ekibi' }
        )
    )
    .addChannelOption((opt) =>
      opt
        .setName('kanal')
        .setDescription('Duyurunun atılacağı kanal (boş bırakırsan #duyurular)')
        .addChannelTypes(ChannelType.GuildText)
        .setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName('yayin-ac')
    .setDescription('Canlı yayın / +Basma gecesi duyurusu at (Yetkili)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addStringOption((opt) =>
      opt.setName('baslik').setDescription('Yayın başlığı (ör: +15 Yılan Hançeri Basım Gecesi!)').setRequired(true)
    )
    .addStringOption((opt) =>
      opt.setName('link').setDescription('Yayın linki (YouTube / Twitch / Kick / Instagram)').setRequired(true)
    )
    .addStringOption((opt) =>
      opt.setName('not').setDescription('Ek açıklama (opsiyonel)').setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName('video-paylas')
    .setDescription('YouTube video veya Shorts linkini şık kartla #youtube-ve-shorts kanalına at (Yetkili)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addStringOption((opt) =>
      opt.setName('link').setDescription('YouTube video veya Shorts linki').setRequired(true)
    )
    .addStringOption((opt) =>
      opt.setName('baslik').setDescription('Video başlığı').setRequired(true)
    )
    .addStringOption((opt) =>
      opt
        .setName('tur')
        .setDescription('İçerik türü')
        .setRequired(false)
        .addChoices(
          { name: '⚡ YouTube Shorts', value: 'shorts' },
          { name: '📺 YouTube Videosu', value: 'video' }
        )
    )
    .addStringOption((opt) =>
      opt.setName('aciklama').setDescription('Kısa açıklama (opsiyonel)').setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName('reels-paylas')
    .setDescription('Instagram Reels veya video linkini şık kartla #instagram-reels kanalına at (Yetkili)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addStringOption((opt) =>
      opt.setName('link').setDescription('Instagram Reels / gönderi linki').setRequired(true)
    )
    .addStringOption((opt) =>
      opt.setName('baslik').setDescription('Reels başlığı / açıklaması').setRequired(true)
    )
    .addStringOption((opt) =>
      opt.setName('gorsel').setDescription('Opsiyonel kapak görseli URL').setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName('son-videoyu-paylas')
    .setDescription('YouTube kanalındaki en son videoyu/Shortsu (veya eksikleri) şimdi paylaş (Yetkili)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addBooleanOption((opt) =>
      opt
        .setName('eksikleri_tamamla')
        .setDescription('Son 48 saatte kanalda eksik kalan tüm Shorts/videoları tek seferde tamamla')
        .setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName('kayit-et')
    .setDescription('Bir üyeyi manuel olarak kaydet ve tüm odaları aç (Yetkili)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addUserOption((opt) =>
      opt.setName('uye').setDescription('Kayıt edilecek üye').setRequired(true)
    )
    .addStringOption((opt) =>
      opt.setName('nick').setDescription('Oyun içi Metin2 nicki (opsiyonel)').setRequired(false)
    )
    .addStringOption((opt) =>
      opt.setName('sunucu').setDescription('Oynadığı Metin2 sunucusu (opsiyonel)').setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName('cekilis-olustur')
    .setDescription('Süreli ve otomatik kazanan seçen çekiliş başlat (Yetkili)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addStringOption((opt) =>
      opt.setName('odul').setDescription('Çekiliş ödülü (Örn: 1000 EP, 50 Won, +9 İtem)').setRequired(true)
    )
    .addStringOption((opt) =>
      opt.setName('sure').setDescription('Süre (Örn: 30sn, 15dk, 2sa, 1g, 1sa 30dk)').setRequired(true)
    )
    .addIntegerOption((opt) =>
      opt
        .setName('kazanan_sayisi')
        .setDescription('Kaç kazanan seçilsin? (Varsayılan: 1)')
        .setMinValue(1)
        .setMaxValue(20)
        .setRequired(false)
    )
    .addStringOption((opt) =>
      opt
        .setName('sart')
        .setDescription('Opsiyonel katılım şartı (Örn: YouTube + Instagram takip)')
        .setRequired(false)
    )
    .addChannelOption((opt) =>
      opt
        .setName('kanal')
        .setDescription('Çekiliş kanalı (Boş bırakırsan #cekilisler)')
        .addChannelTypes(ChannelType.GuildText)
        .setRequired(false)
    )
    .addStringOption((opt) =>
      opt
        .setName('etiket')
        .setDescription('Kimler etiketlensin? (Varsayılan: Çekiliş & Etkinlik)')
        .setRequired(false)
        .addChoices(
          { name: '🎁 Çekiliş & Etkinlik Rolü', value: 'giveaway_role' },
          { name: '@everyone (Herkes)', value: 'everyone' },
          { name: '@here (Aktifler)', value: 'here' },
          { name: 'Etiketsiz', value: 'none' }
        )
    )
    .addRoleOption((opt) =>
      opt.setName('gerekli_rol').setDescription('Sadece bu role sahip olanlar katılsın (opsiyonel)').setRequired(false)
    )
    .addRoleOption((opt) =>
      opt.setName('bonus_rol').setDescription('Bu role sahip olanlar 2x kazanma şansıyla katılsın (opsiyonel)').setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName('cekilis-bitir')
    .setDescription('Aktif bir çekilişi süresini beklemeden hemen bitirip kazanan seç (Yetkili)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addStringOption((opt) =>
      opt
        .setName('mesaj_id')
        .setDescription('Çekiliş mesaj ID’si (Boş bırakırsan en son açılan aktif çekiliş biter)')
        .setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName('cekilis-yeniden-cek')
    .setDescription('Bitmiş bir çekilişte yeni kazanan seç / Reroll (Yetkili)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addStringOption((opt) =>
      opt
        .setName('mesaj_id')
        .setDescription('Çekiliş mesaj ID’si (Boş bırakırsan en son biten çekiliş yeniden çekilir)')
        .setRequired(false)
    )
    .addIntegerOption((opt) =>
      opt
        .setName('adet')
        .setDescription('Kaç yeni kazanan seçilsin? (Varsayılan: 1)')
        .setMinValue(1)
        .setMaxValue(10)
        .setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName('radyo-cal')
    .setDescription('🎵・7/24 Müzik odasında sıfır takılmayla 7/24 müzik başlat (Yetkili)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addStringOption((opt) =>
      opt
        .setName('istasyon')
        .setDescription('İstasyon seç (0 Kasma olanlar sıfır CPU ile 7/24 donmadan çalar!)')
        .setRequired(false)
        .addChoices(
          ...Object.values(RADIO_STATIONS).map((s) => ({ name: s.name, value: s.key }))
        )
    )
    .addStringOption((opt) =>
      opt
        .setName('link')
        .setDescription('Kendi canlı yayın linkin (.opus / .mp3 / .aac — opsiyonel)')
        .setRequired(false)
    )
    .addChannelOption((opt) =>
      opt
        .setName('kanal')
        .setDescription('Ses odası (Boş bırakırsan otomatik 🎵・7/24 Müzik)')
        .addChannelTypes(ChannelType.GuildVoice)
        .setRequired(false)
    )
    .addIntegerOption((opt) =>
      opt
        .setName('ses')
        .setDescription('Ses düzeyi % (10 - 150, varsayılan: 100)')
        .setMinValue(10)
        .setMaxValue(150)
        .setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName('radyo-durdur')
    .setDescription('7/24 radyoyu durdur ve botu ses kanalından çıkar (Yetkili)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),

  new SlashCommandBuilder()
    .setName('radyo-durum')
    .setDescription('Şu an çalan 7/24 radyo bilgisini göster'),
].map((c) => c.toJSON());

// =========================================================================
// YARDIMCI FONKSİYONLAR
// =========================================================================
function findTextChannel(guild, keyword) {
  return guild.channels.cache.find(
    (c) =>
      (c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement) &&
      c.name.includes(keyword)
  );
}

function findRoleByName(guild, name) {
  return guild.roles.cache.find((r) => r.name === name);
}

async function sendLog(guild, embed) {
  const logCh = findTextChannel(guild, 'log-kayitlari');
  if (!logCh) return;
  await logCh.send({ embeds: [embed] }).catch(() => {});
}

function extractYouTubeIdFromUrl(url) {
  const patterns = [
    /youtu\.be\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/watch\?.*v=([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/live\/([a-zA-Z0-9_-]{11})/,
  ];
  for (const p of patterns) {
    const m = (url || '').match(p);
    if (m) return m[1];
  }
  return null;
}

function buildYouTubePostPayload(guild, { id, title, link, thumbnail, description, isShort }) {
  const pingRole = findRoleByName(guild, '📺 Video & Shorts Bildirimi');
  const finalUrl = isShort && id ? `https://www.youtube.com/shorts/${id}` : link;
  const badge = isShort ? '⚡ YENİ YOUTUBE SHORTS YAYINDA!' : '📺 YENİ YOUTUBE VİDEOSU YAYINDA!';

  const embed = new EmbedBuilder()
    .setColor(COLORS.YOUTUBE)
    .setAuthor({ name: 'YASAN MT2 • YouTube' })
    .setTitle(`${isShort ? '⚡' : '🎬'} ${title || 'Yeni YASAN MT2 Videosu!'}`)
    .setURL(finalUrl)
    .setDescription(
      (description ? `${description.slice(0, 260)}${description.length > 260 ? '...' : ''}\n\n` : '') +
        `🔥 İzleyip beğenmeyi ve yorum bırakmayı unutmayın!`
    )
    .setFooter({ text: 'YASAN MT2 • Otomatik YouTube Bildirimi' })
    .setTimestamp();

  if (thumbnail) embed.setImage(thumbnail);

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setLabel(isShort ? 'Shorts’u İzle' : 'Videoyu İzle')
      .setEmoji('▶️')
      .setStyle(ButtonStyle.Link)
      .setURL(finalUrl)
  );

  const pingText = pingRole ? `<@&${pingRole.id}> **${badge}**` : `**${badge}**`;
  return { content: pingText, embeds: [embed], components: [row] };
}

async function postYouTubeVideo(guild, item) {
  const ch = findTextChannel(guild, 'youtube-ve-shorts') || findTextChannel(guild, 'yeni-videolar');
  if (!ch) return false;
  await ch.send(buildYouTubePostPayload(guild, item));
  return true;
}

function extractYouTubeIdsFromMessage(msg) {
  const ids = new Set();
  const scanText = (txt) => {
    if (!txt) return;
    const rx = /(?:youtube\.com\/(?:shorts|watch\?v=|live)\/|youtu\.be\/|i\.ytimg\.com\/vi\/)([a-zA-Z0-9_-]{11})/g;
    let m;
    while ((m = rx.exec(txt)) !== null) ids.add(m[1]);
  };
  scanText(msg.content);
  for (const emb of msg.embeds || []) {
    scanText(emb.url);
    scanText(emb.description);
    scanText(emb.image?.url);
    scanText(emb.thumbnail?.url);
  }
  for (const row of msg.components || []) {
    for (const comp of row.components || []) {
      scanText(comp.url);
    }
  }
  return ids;
}

/**
 * #youtube-ve-shorts kanalındaki son 30 mesajı tarar:
 * - Son 48 saatte yüklenip kanalda eksik kalan Shorts/videoları eksiksiz paylaşır (tekrar atmaz!)
 * - Yanlışlıkla "Video" etiketiyle paylaşılmış Shorts mesajlarını sessizce "Shorts" olarak düzeltir.
 */
async function syncRecentMissingYouTube(client, { hoursWindow = 48, maxItems = 6 } = {}) {
  const state = loadState();
  let channelId = YOUTUBE_CHANNEL_ID_ENV || state.youtubeChannelId;
  if (!channelId && YOUTUBE_URL) {
    channelId = await resolveYouTubeChannelId(YOUTUBE_URL);
    if (channelId) {
      state.youtubeChannelId = channelId;
      saveState(state);
    }
  }
  if (!channelId) return { posted: 0, fixed: 0 };

  const entries = await fetchYouTubeEntries(channelId);
  if (!entries.length) return { posted: 0, fixed: 0 };

  const cutoffMs = Date.now() - hoursWindow * 60 * 60 * 1000;
  const recentCandidates = entries
    .slice(0, maxItems)
    .filter((e) => {
      if (!e.published) return true; // HTML fallback tarih içermiyorsa ilk maxItems içinde kalır
      const ts = Date.parse(e.published);
      return Number.isFinite(ts) ? ts >= cutoffMs : true;
    })
    .reverse(); // Eskiden yeniye sıralı paylaş

  let posted = 0;
  let fixed = 0;
  let stateChanged = false;

  for (const [, guild] of client.guilds.cache) {
    const ch = findTextChannel(guild, 'youtube-ve-shorts') || findTextChannel(guild, 'yeni-videolar');
    if (!ch) continue;

    const recentMsgs = await ch.messages.fetch({ limit: 30 }).catch(() => null);
    const postedInChannel = new Map(); // videoId -> msg
    if (recentMsgs) {
      for (const [, m] of recentMsgs) {
        for (const vid of extractYouTubeIdsFromMessage(m)) {
          if (!postedInChannel.has(vid)) postedInChannel.set(vid, m);
        }
      }
    }

    for (const item of recentCandidates) {
      const isShort = item.isShort === true || (await isYouTubeShort(item.id, item.title, item.link));
      const existingMsg = postedInChannel.get(item.id);
      if (existingMsg) {
        // Eğer botun kendisi bu Shorts'u yanlışlıkla "VİDEOSU" etiketiyle attıysa yerinde düzelt!
        if (
          isShort &&
          existingMsg.author?.id === client.user?.id &&
          (existingMsg.content || '').includes('YENİ YOUTUBE VİDEOSU')
        ) {
          await existingMsg.edit(buildYouTubePostPayload(guild, { ...item, isShort: true })).catch(() => {});
          fixed++;
          console.log(`🔧 Yanlış etiketli Shorts mesajı yerinde düzeltildi: ${item.title}`);
        }
        if (!state.postedYouTubeIds.includes(item.id)) {
          state.postedYouTubeIds.push(item.id);
          stateChanged = true;
        }
        continue;
      }

      try {
        const ok = await postYouTubeVideo(guild, { ...item, isShort });
        if (ok) {
          posted++;
          if (!state.postedYouTubeIds.includes(item.id)) {
            state.postedYouTubeIds.push(item.id);
            stateChanged = true;
          }
          console.log(`🚀 Eksik YouTube ${isShort ? 'Shorts' : 'Video'} tamamlandı: ${item.title}`);
        }
      } catch (err) {
        console.log(`⚠️ Eksik YouTube paylaşım hatası (${guild.name}):`, err.message);
      }
    }
  }

  // Tüm mevcut girişleri de kayıt altına al ki eski 2026-05 videosu yanlışlıkla tetiklenmesin
  for (const e of entries) {
    if (!state.postedYouTubeIds.includes(e.id)) {
      state.postedYouTubeIds.push(e.id);
      stateChanged = true;
    }
  }
  if (!state.youtubeInitialized) {
    state.youtubeInitialized = true;
    stateChanged = true;
  }

  if (stateChanged) {
    saveState(state);
    scheduleCloudBackup(client);
  }
  return { posted, fixed };
}

async function postInstagramItem(guild, { title, link, thumbnail, description, isReel }) {
  const ch = findTextChannel(guild, 'instagram-reels') || findTextChannel(guild, 'yeni-videolar');
  if (!ch) return false;

  const pingRole = findRoleByName(guild, '📸 Instagram Reels Bildirimi');
  const badge = isReel ? '📸 YENİ INSTAGRAM REELS YAYINDA!' : '📸 YENİ INSTAGRAM PAYLAŞIMI!';

  const embed = new EmbedBuilder()
    .setColor(COLORS.INSTAGRAM)
    .setAuthor({ name: `@${INSTAGRAM_HANDLE} • Instagram` })
    .setTitle(`🐍 ${title || 'Yeni @yasanmt2 Kesiti!'}`)
    .setURL(link)
    .setDescription(
      (description && description !== title
        ? `${description.slice(0, 280)}${description.length > 280 ? '...' : ''}\n\n`
        : '') + `🔥 Instagram’da beğenip destek olmayı unutmayın!`
    )
    .setFooter({ text: `@${INSTAGRAM_HANDLE} • Otomatik Instagram Bildirimi` })
    .setTimestamp();

  if (thumbnail && thumbnail.startsWith('http')) embed.setImage(thumbnail);

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setLabel(isReel ? 'Reels’i İzle' : 'Instagram’da Gör')
      .setEmoji('📸')
      .setStyle(ButtonStyle.Link)
      .setURL(link)
  );

  const pingText = pingRole ? `<@&${pingRole.id}> **${badge}**` : `**${badge}**`;
  await ch.send({ content: pingText, embeds: [embed], components: [row] });
  return true;
}

/**
 * Bir üyeyi kayıtlı yapar: Kayıtsız rolünü kaldırır, YASAN Topluluğu rolünü verir, nick günceller.
 */
async function completeMemberRegistration(guild, member, { nick = '', server = '', byStaff = null }) {
  const memberRole = findRoleByName(guild, MEMBER_ROLE_NAME);
  const unregRole = findRoleByName(guild, UNREGISTERED_ROLE_NAME);

  if (!memberRole) {
    throw new Error(`"${MEMBER_ROLE_NAME}" rolü sunucuda bulunamadı!`);
  }

  if (unregRole && member.roles.cache.has(unregRole.id)) {
    await member.roles.remove(unregRole.id).catch(() => {});
  }
  if (!member.roles.cache.has(memberRole.id)) {
    await member.roles.add(memberRole.id);
  }

  // Nick güncelleme (sunucu sahibi değilse)
  let updatedNick = null;
  const cleanNick = (nick || '').trim().slice(0, 20);
  const cleanSrv = (server || '').trim().slice(0, 10);
  if (cleanNick && member.id !== guild.ownerId) {
    const newName = cleanSrv ? `${cleanNick} | ${cleanSrv}`.slice(0, 32) : cleanNick;
    try {
      await member.setNickname(newName, 'YASAN MT2 Üye Kaydı');
      updatedNick = newName;
    } catch {
      // Bot rolü üyenin rolünün altındaysa sessizce geç
    }
  }

  const rolesCh = findTextChannel(guild, 'rol-secimi');
  const generalCh = findTextChannel(guild, 'genel-sohbet');

  await sendLog(
    guild,
    new EmbedBuilder()
      .setColor(COLORS.GREEN)
      .setTitle('✅ Yeni Üye Kayıt Oldu')
      .setDescription(
        `**Üye:** <@${member.id}> (\`${member.user.tag}\`)\n` +
          (updatedNick ? `**Oyun Nicki:** \`${updatedNick}\`\n` : '') +
          (byStaff ? `**Kayıt Eden Yetkili:** <@${byStaff.id}>\n` : '**Yöntem:** Kayıt Paneli\n') +
          `**Toplam Üye:** ${guild.memberCount}`
      )
      .setTimestamp()
  );

  return { rolesCh, generalCh, updatedNick };
}

// =========================================================================
// OTOMATİK YOUTUBE & INSTAGRAM TAKİP DÖNGÜSÜ
// =========================================================================
async function pollFeeds(client) {
  if (pollingFeeds) return;
  pollingFeeds = true;
  try {
  const state = loadState();
  let stateChanged = false;

  // --- 1. YouTube & Shorts RSS Kontrolü ---
  try {
    let channelId = YOUTUBE_CHANNEL_ID_ENV || state.youtubeChannelId;
    if (!channelId && YOUTUBE_URL) {
      channelId = await resolveYouTubeChannelId(YOUTUBE_URL);
      if (channelId) {
        state.youtubeChannelId = channelId;
        stateChanged = true;
        console.log(`📺 YouTube Kanal ID çözüldü: ${channelId} (${YOUTUBE_URL})`);
      }
    }

    if (channelId) {
      const entries = await fetchYouTubeEntries(channelId);
      if (!state.youtubeInitialized) {
        // İlk çalışmada eski videoları spam atma, hepsini kaydedip yeni gelecekleri bekle
        state.postedYouTubeIds = entries.map((e) => e.id);
        state.youtubeInitialized = true;
        stateChanged = true;
        console.log(`📺 YouTube takibi başlatıldı (${entries.length} mevcut video kaydedildi, yeni yüklemeler izleniyor).`);
      } else {
        // Yeni videoları eskiden yeniye doğru paylaş
        const unseen = entries.filter((e) => !state.postedYouTubeIds.includes(e.id)).reverse();
        for (const item of unseen) {
          const isShort = item.isShort === true || (await isYouTubeShort(item.id, item.title, item.link));
          let sentCount = 0;
          for (const [, guild] of client.guilds.cache) {
            try {
              const ok = await postYouTubeVideo(guild, { ...item, isShort });
              if (ok) sentCount++;
              else console.log(`⚠️ YouTube paylaşım kanalı bulunamadı (${guild.name}): #youtube-ve-shorts`);
            } catch (e) {
              console.log(`⚠️ YouTube paylaşım hatası (${guild.name}):`, e.message);
            }
          }
          if (sentCount > 0) {
            state.postedYouTubeIds.push(item.id);
            stateChanged = true;
            console.log(`🚀 Yeni YouTube ${isShort ? 'Shorts' : 'Video'} otomatik paylaşıldı: ${item.title}`);
          } else {
            console.log(`⚠️ YouTube içeriği hiçbir sunucuda gönderilemedi, sonraki kontrolde tekrar denenecek: ${item.title}`);
          }
        }
      }
    }
  } catch (err) {
    console.log(`⚠️ YouTube kontrol uyarısı: ${err.message}`);
  }

  // --- 2. Instagram Reels / Video Kontrolü ---
  try {
    if (INSTAGRAM_RSS_URL || INSTAGRAM_HANDLE) {
      const result = await fetchInstagramEntries({
        rssUrl: INSTAGRAM_RSS_URL,
        handle: INSTAGRAM_HANDLE,
      });

      if (result.source === 'blocked') {
        if (!igWarnedOnce) {
          igWarnedOnce = true;
          console.log(
            `ℹ️ Instagram doğrudan anonim sorguyu kısıtladı (HTTP ${result.status}). ` +
              `Tam otomatik Instagram Reels için .env içine ücretsiz bir RSS.app linki (INSTAGRAM_RSS_URL=...) ekleyebilir ` +
              `veya anlık paylaşım için Discord'da /reels-paylas komutunu kullanabilirsin!`
          );
        }
      } else if (result.items.length > 0) {
        if (!state.instagramInitialized) {
          state.postedInstagramIds = result.items.map((i) => i.id);
          state.instagramInitialized = true;
          stateChanged = true;
          console.log(`📸 Instagram takibi başlatıldı (${result.source}, ${result.items.length} mevcut gönderi kaydedildi).`);
        } else {
          const unseen = result.items.filter((i) => !state.postedInstagramIds.includes(i.id)).reverse();
          for (const item of unseen) {
            for (const [, guild] of client.guilds.cache) {
              await postInstagramItem(guild, item).catch((e) =>
                console.log(`⚠️ Instagram paylaşım hatası (${guild.name}):`, e.message)
              );
            }
            state.postedInstagramIds.push(item.id);
            stateChanged = true;
            console.log(`🚀 Yeni Instagram ${item.isReel ? 'Reels' : 'Gönderi'} otomatik paylaşıldı: ${item.title}`);
          }
        }
      }
    }
  } catch (err) {
    console.log(`⚠️ Instagram kontrol uyarısı: ${err.message}`);
  }

  if (stateChanged) {
    saveState(state);
    scheduleCloudBackup(client);
  }
  } finally {
    pollingFeeds = false;
  }
}

// =========================================================================
// DISCORD İÇİ BULUT YEDEKLEME (Render Ücretsiz Planında Veri Kaybolmaz!)
// =========================================================================
function findBackupChannel(client) {
  for (const [, guild] of client.guilds.cache) {
    const ch = findTextChannel(guild, 'log-kayitlari');
    if (ch) return ch;
  }
  return null;
}

async function findBackupMessage(logCh, botUserId) {
  try {
    if (typeof logCh.messages.fetchPins === 'function') {
      const pins = await logCh.messages.fetchPins().catch(() => null);
      const pinnedMatch = pins?.items
        ?.map((item) => item.message)
        .find((m) => m?.author?.id === botUserId && (m.content || '').startsWith(BACKUP_MARKER));
      if (pinnedMatch) return pinnedMatch;
    }
    const recent = await logCh.messages.fetch({ limit: 30 }).catch(() => null);
    if (recent) {
      return recent.find((m) => m.author?.id === botUserId && (m.content || '').startsWith(BACKUP_MARKER)) || null;
    }
  } catch {
    return null;
  }
  return null;
}

async function restoreCloudBackup(client) {
  try {
    const localGiveaways = loadGiveaways();
    const localState = loadState();
    const localRadio = loadRadioConfig();
    const dbEmpty = isDbEmpty();
    const needsRestore =
      localGiveaways.length === 0 ||
      !localState.youtubeInitialized ||
      !localState.botAvatarHash ||
      Object.keys(localRadio).length === 0 ||
      dbEmpty;
    if (!needsRestore) return;

    const logCh = findBackupChannel(client);
    if (!logCh) return;

    const msg = await findBackupMessage(logCh, client.user.id);
    if (!msg) return;

    let restoredParts = [];

    // 1) JSON yedek (çekilişler, YouTube/IG hafızası, 7/24 radyo ayarı)
    const att = msg.attachments?.find((a) => a.name === 'yasan-backup.json') || msg.attachments?.first();
    if (att?.url && (att.name || '').endsWith('.json')) {
      const res = await fetch(att.url);
      if (res.ok) {
        const backup = await res.json();
        if (localGiveaways.length === 0 && Array.isArray(backup.giveaways) && backup.giveaways.length > 0) {
          saveGiveaways(backup.giveaways);
          restoredParts.push(`${backup.giveaways.length} çekiliş`);
        }
        if (backup.feedState && typeof backup.feedState === 'object') {
          const merged = { ...localState };
          let updated = false;
          if (!localState.youtubeInitialized && backup.feedState.youtubeInitialized) {
            Object.assign(merged, backup.feedState);
            restoredParts.push('YouTube/IG hafızası');
            updated = true;
          }
          if (!localState.botAvatarHash && backup.feedState.botAvatarHash) {
            merged.botAvatarHash = backup.feedState.botAvatarHash;
            updated = true;
          }
          if (updated) saveState(merged);
        }
        if (Object.keys(localRadio).length === 0 && backup.radioConfig && typeof backup.radioConfig === 'object') {
          saveRadioConfig(backup.radioConfig);
          if (Object.keys(backup.radioConfig).length > 0) {
            restoredParts.push('7/24 Radyo ayarı');
          }
        }
      }
    }

    // 2) SQLite veritabanı yedeği (Render geçici diskinde Won, XP, Demirci, Twitch & Haberler kaybolmaz!)
    const dbAtt = msg.attachments?.find((a) => a.name === 'yasan.db');
    if (dbEmpty && dbAtt?.url) {
      const dbRes = await fetch(dbAtt.url);
      if (dbRes.ok) {
        const dbBuf = Buffer.from(await dbRes.arrayBuffer());
        if (importDbSnapshotBuffer(dbBuf)) {
          restoredParts.push(`SQLite veritabanı (${(dbBuf.length / 1024).toFixed(0)} KB)`);
        }
      }
    }

    if (restoredParts.length > 0) {
      console.log(`☁️ Bulut yedeği #${logCh.name} kanalından geri yüklendi: ${restoredParts.join(' + ')}`);
    }
  } catch (err) {
    console.log(`⚠️ Bulut yedek geri yükleme uyarısı: ${err.message}`);
  }
}

const BOT_AVATAR_PATH = path.join(__dirname, 'assets', 'bot-avatar.jpg');

async function syncBotAvatar(client) {
  try {
    if (!fs.existsSync(BOT_AVATAR_PATH)) return;
    const buf = fs.readFileSync(BOT_AVATAR_PATH);
    const hash = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);
    const state = loadState();
    if (state.botAvatarHash === hash) return;

    await client.user.setAvatar(buf);
    state.botAvatarHash = hash;
    saveState(state);
    await saveCloudBackupNow(client);
    console.log(`🖼️ Bot profil fotoğrafı yeni YASAN BOT tasarımıyla güncellendi! (hash: ${hash})`);
  } catch (err) {
    console.log(`⚠️ Bot profil fotoğrafı güncelleme uyarısı: ${err.message}`);
  }
}

async function saveCloudBackupNow(client) {
  if (!client || !client.isReady()) return;
  if (cloudBackupInFlight) {
    cloudBackupPendingResync = true;
    return;
  }
  cloudBackupInFlight = true;
  cloudBackupPendingResync = false;
  try {
    const logCh = findBackupChannel(client);
    if (!logCh) return;

    const payload = {
      updatedAt: new Date().toISOString(),
      giveaways: loadGiveaways().slice(-50),
      feedState: loadState(),
      radioConfig: loadRadioConfig(),
    };
    const files = [
      new AttachmentBuilder(Buffer.from(JSON.stringify(payload), 'utf8'), {
        name: 'yasan-backup.json',
      }),
    ];
    const dbBuf = exportDbSnapshotBuffer();
    if (dbBuf) {
      files.push(new AttachmentBuilder(dbBuf, { name: 'yasan.db' }));
    }
    const activeCount = payload.giveaways.filter((g) => !g.ended).length;
    const content =
      `${BACKUP_MARKER} Otomatik sistem yedeği (JSON + SQLite) — lütfen silmeyin.\n` +
      `*(Aktif çekiliş: ${activeCount} • Son güncelleme: <t:${Math.floor(Date.now() / 1000)}:R>)*`;

    const existing = await findBackupMessage(logCh, client.user.id);
    if (existing) {
      await existing.edit({ content, files, attachments: [] });
    } else {
      const sent = await logCh.send({ content, files });
      await sent.pin().catch(() => {});
    }
  } catch (err) {
    console.log(`⚠️ Bulut yedek kaydetme uyarısı: ${err.message}`);
  } finally {
    cloudBackupInFlight = false;
    if (cloudBackupPendingResync) {
      cloudBackupPendingResync = false;
      scheduleCloudBackup(client);
    }
  }
}

function scheduleCloudBackup(client) {
  if (cloudBackupTimer) clearTimeout(cloudBackupTimer);
  cloudBackupTimer = setTimeout(() => {
    cloudBackupTimer = null;
    saveCloudBackupNow(client || activeClient);
  }, 4000);
}

// =========================================================================
// HTTP SAĞLIK (RENDER / UPTIMEROBOT) & INSTAGRAM WEBHOOK SUNUCUSU
// =========================================================================
function startHttpServer() {
  if (!HTTP_PORT || httpServer) return;

  httpServer = http.createServer((req, res) => {
    const reqPath = (req.url || '/').split('?')[0];

    // Render health check & UptimeRobot 5dk ping ucu (GET ve HEAD destekli)
    if ((req.method === 'GET' || req.method === 'HEAD') && (reqPath === '/' || reqPath === '/health')) {
      const payload = JSON.stringify({
        ok: true,
        service: 'yasanmt2-discord-bot',
        ready: Boolean(activeClient?.isReady?.()),
        bot: activeClient?.user?.tag || 'connecting',
        guilds: activeClient?.guilds?.cache?.size || 0,
        activeGiveaways: loadGiveaways().filter((g) => !g.ended).length,
        activeRadios: getActiveRadioCount(),
        uptimeSeconds: Math.floor(process.uptime()),
      });
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(req.method === 'HEAD' ? undefined : payload);
    }

    if (req.method !== 'POST' || reqPath !== '/webhook/instagram') {
      res.writeHead(404);
      return res.end('Not Found');
    }
    if (!WEBHOOK_SECRET) {
      res.writeHead(403);
      return res.end('Webhook disabled (WEBHOOK_SECRET not configured)');
    }
    if (req.headers['x-webhook-secret'] !== WEBHOOK_SECRET) {
      res.writeHead(401);
      return res.end('Unauthorized');
    }

    let body = '';
    req.on('data', (chunk) => {
      body += chunk.toString();
      if (body.length > 200_000) req.destroy();
    });
    req.on('end', async () => {
      try {
        const data = JSON.parse(body || '{}');
        if (!data.link) {
          res.writeHead(400);
          return res.end('Missing link');
        }
        if (activeClient?.isReady?.()) {
          for (const [, guild] of activeClient.guilds.cache) {
            await postInstagramItem(guild, {
              title: data.title || 'Yeni @yasanmt2 Reels!',
              link: data.link,
              thumbnail: data.thumbnail || '',
              description: data.description || '',
              isReel: data.isReel !== false,
            });
          }
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      } catch (err) {
        res.writeHead(400);
        res.end(err.message);
      }
    });
  });

  httpServer.on('error', (err) => {
    console.log(`⚠️ HTTP sunucu uyarısı (port ${HTTP_PORT}): ${err.message}`);
  });

  httpServer.listen(HTTP_PORT, '0.0.0.0', () => {
    console.log(`🌐 HTTP Sağlık & Webhook sunucusu aktif: http://0.0.0.0:${HTTP_PORT}/health`);
  });

  // Render Free harici URL self-ping yedeği (her 9 dakikada bir dış HTTPS ucuna hafif yoklama)
  const externalUrl = (process.env.RENDER_EXTERNAL_URL || '').trim().replace(/\/+$/, '');
  if (externalUrl) {
    const keepAliveTimer = setInterval(async () => {
      try {
        const res = await fetch(`${externalUrl}/health`, {
          method: 'HEAD',
          signal: AbortSignal.timeout(10_000),
        });
        await res.body?.cancel().catch(() => {});
      } catch {}
    }, 9 * 60 * 1000);
    if (typeof keepAliveTimer.unref === 'function') keepAliveTimer.unref();
  }
}

// =========================================================================
// ÇEKİLİŞ (GIVEAWAY) MOTORU — KALICI, SÜRELİ, OTOMATİK KAZANAN & REROLL
// =========================================================================
function buildGiveawayEmbed(gw) {
  const endUnix = Math.floor(gw.endAt / 1000);
  const participantCount = (gw.participants || []).length;

  if (!gw.ended) {
    const lines = [
      `🎁 **Ödül:** ${gw.prize}`,
      `🏆 **Kazanan Sayısı:** ${gw.winnerCount} kişi`,
      `⏰ **Bitiş:** <t:${endUnix}:R> (<t:${endUnix}:f>)`,
      `👥 **Katılımcı:** ${participantCount} kişi`,
      `👑 **Başlatan:** <@${gw.hostId}>`,
    ];
    if (gw.requirement) {
      lines.push(`\n📌 **Katılım Şartı:** ${gw.requirement}`);
    }
    lines.push(`\n*Katılmak için aşağıdaki **🎉 Çekilişe Katıl** butonuna tıkla! (Tekrar basarsan çıkarsın.)*`);

    return new EmbedBuilder()
      .setColor(COLORS.GOLD)
      .setAuthor({ name: 'YASAN MT2 • ÇEKİLİŞ BAŞLADI!' })
      .setTitle(`🎉 ${gw.prize}`)
      .setDescription(lines.join('\n'))
      .setFooter({ text: `Çekiliş ID: ${gw.messageId || 'hazırlanıyor'} • YASAN MT2` })
      .setTimestamp(gw.endAt);
  }

  // Çekiliş bitti durumu
  const winnersText =
    gw.winners && gw.winners.length > 0
      ? gw.winners.map((id) => `🏆 <@${id}>`).join('\n')
      : '😔 Yeterli katılım olmadığı için kazanan seçilemedi.';

  const lines = [
    `🎁 **Ödül:** ${gw.prize}`,
    `👥 **Toplam Katılımcı:** ${participantCount} kişi`,
    `👑 **Başlatan:** <@${gw.hostId}>`,
    `\n**Kazanan${gw.winnerCount > 1 ? 'lar' : ''}:**\n${winnersText}`,
  ];

  return new EmbedBuilder()
    .setColor(gw.winners && gw.winners.length > 0 ? COLORS.GREEN : COLORS.RED)
    .setAuthor({ name: 'YASAN MT2 • ÇEKİLİŞ SONA ERDİ' })
    .setTitle(`🏆 ${gw.prize}`)
    .setDescription(lines.join('\n'))
    .setFooter({ text: `Çekiliş ID: ${gw.messageId} • Sona Erdi` })
    .setTimestamp();
}

function buildGiveawayRow(gw) {
  const count = (gw.participants || []).length;
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`yasan_gw_join:${gw.messageId}`)
      .setLabel(gw.ended ? `Çekiliş Bitti (${count} Katılımcı)` : `Çekilişe Katıl (${count})`)
      .setEmoji(gw.ended ? '🏆' : '🎉')
      .setStyle(gw.ended ? ButtonStyle.Secondary : ButtonStyle.Success)
      .setDisabled(Boolean(gw.ended))
  );
}

async function finishGiveaway(client, gw, allGiveaways) {
  if (gw.ended || finishingGiveaways.has(gw.messageId)) return false;
  finishingGiveaways.add(gw.messageId);
  try {
    // Güncel listeyi tekrar okuyup katılımcı ezilmesini engelle
    const freshList = loadGiveaways();
    const freshGw = freshList.find((g) => g.messageId === gw.messageId) || gw;
    if (freshGw.ended) return false;

    freshGw.ended = true;
    freshGw.endedAt = Date.now();
    freshGw.winners = pickRandomWinners(freshGw.participants || [], freshGw.winnerCount || 1, [], freshGw.weights || null);
    gw.ended = true;
    gw.winners = freshGw.winners;
    saveGiveaways(freshList);
    scheduleCloudBackup(client);

    const guild = client.guilds.cache.get(freshGw.guildId);
    if (!guild) return true;
    const ch = guild.channels.cache.get(freshGw.channelId) || (await guild.channels.fetch(freshGw.channelId).catch(() => null));
    if (!ch) return true;

    const msg = await ch.messages.fetch(freshGw.messageId).catch(() => null);
    if (msg) {
      await msg.edit({ embeds: [buildGiveawayEmbed(freshGw)], components: [buildGiveawayRow(freshGw)] }).catch(() => {});
    }

    const supportCh = findTextChannel(guild, 'destek-ve-iletisim');
    if (freshGw.winners.length > 0) {
      const mentions = freshGw.winners.map((id) => `<@${id}>`).join(' ');
      const winEmbed = new EmbedBuilder()
        .setColor(COLORS.GOLD)
        .setTitle('🎉 ÇEKİLİŞ KAZANANI AÇIKLANDI!')
        .setDescription(
          `Tebrikler ${mentions}! **${freshGw.prize}** ödülünü kazandın! 🏆\n\n` +
            (supportCh
              ? `📩 Ödülünü teslim almak için <#${supportCh.id}> kanalından destek talebi açabilirsin.`
              : '📩 Ödülünü teslim almak için yetkililerle iletişime geçebilirsin.')
        )
        .setFooter({ text: `Toplam ${(freshGw.participants || []).length} katılımcı arasından adil olarak seçildi • YASAN MT2` })
        .setTimestamp();
      if (msg) {
        await msg.reply({ content: `🎉 ${mentions}`, embeds: [winEmbed] }).catch(() => {});
      } else {
        await ch.send({ content: `🎉 ${mentions}`, embeds: [winEmbed] }).catch(() => {});
      }

      // Kazananlara otomatik DM bildirimi (Çekiliş 2.0)
      for (const winnerId of freshGw.winners) {
        client.users
          .fetch(winnerId)
          .then((u) =>
            u.send(
              `🎉 **TEBRİKLER!** **${guild.name}** sunucusundaki **${freshGw.prize}** çekilişini kazandın! 🏆\n` +
                (supportCh ? `📩 Ödülünü teslim almak için sunucudaki <#${supportCh.id}> kanalından talep açabilirsin.` : '')
            )
          )
          .catch(() => {});
      }
    } else {
      const noWinEmbed = new EmbedBuilder()
        .setColor(COLORS.RED)
        .setDescription(`😔 **${freshGw.prize}** çekilişi sona erdi ancak katılım olmadığı için kazanan seçilemedi.`);
      if (msg) await msg.reply({ embeds: [noWinEmbed] }).catch(() => {});
      else await ch.send({ embeds: [noWinEmbed] }).catch(() => {});
    }

    await sendLog(
      guild,
      new EmbedBuilder()
        .setColor(COLORS.GOLD)
        .setTitle('🏆 Çekiliş Tamamlandı')
        .setDescription(
          `**Ödül:** ${freshGw.prize}\n` +
            `**Katılımcı:** ${(freshGw.participants || []).length}\n` +
            `**Kazanan(lar):** ${freshGw.winners.length > 0 ? freshGw.winners.map((id) => `<@${id}>`).join(', ') : 'Yok'}\n` +
            `**Mesaj ID:** \`${freshGw.messageId}\``
        )
        .setTimestamp()
    );
  } catch (err) {
    console.log(`⚠️ Çekiliş bitirme uyarısı (${gw.messageId}):`, err.message);
  } finally {
    finishingGiveaways.delete(gw.messageId);
  }
  return true;
}

let checkingGiveaways = false;
async function checkExpiredGiveaways(client) {
  if (checkingGiveaways) return;
  checkingGiveaways = true;
  try {
    const list = loadGiveaways();
    const now = Date.now();
    for (const gw of list) {
      if (!gw.ended && gw.endAt <= now) {
        await finishGiveaway(client, gw, list);
      }
    }
  } finally {
    checkingGiveaways = false;
  }
}

// Kayıt Kapısı korumalı geçici özel ses odası oluşturucu (SQLite kalıcı takipli)
async function createProtectedTempVoice(guild, name, ownerId, userLimit = 8, parentId = null) {
  try {
    const voiceCat =
      (parentId ? guild.channels.cache.get(parentId) : null) ||
      guild.channels.cache.find((c) => c.type === ChannelType.GuildCategory && /sesli/i.test(c.name));

    // Üst kategori izinlerini (Kayıt Kapısı dahil!) koru + oda sahibini ekle
    const inherited = voiceCat
      ? [...voiceCat.permissionOverwrites.cache.values()]
          .filter((ow) => ow.id !== ownerId)
          .map((ow) => ({ id: ow.id, type: ow.type, allow: ow.allow.bitfield, deny: ow.deny.bitfield }))
      : [
          {
            id: guild.roles.everyone.id,
            deny: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect],
          },
        ];

    inherited.push({
      id: ownerId,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.ManageChannels,
        PermissionFlagsBits.MoveMembers,
        PermissionFlagsBits.Connect,
        PermissionFlagsBits.Speak,
      ],
    });

    const tempCh = await guild.channels.create({
      name,
      type: ChannelType.GuildVoice,
      parent: voiceCat ? voiceCat.id : undefined,
      userLimit,
      permissionOverwrites: inherited,
    });
    tempVoiceChannels.add(tempCh.id);
    getDb()
      .prepare('INSERT OR REPLACE INTO temp_voice_channels (channel_id, guild_id, owner_id, created_at) VALUES (?, ?, ?, ?)')
      .run(tempCh.id, guild.id, ownerId, Date.now());
    return tempCh;
  } catch (err) {
    console.log(`⚠️ Korumalı özel ses odası oluşturulamadı: ${err.message}`);
    return null;
  }
}

// =========================================================================
// BOT OLAYLARINI BAĞLA VE BAŞLAT (Privileged Intent Otomatik Yedekli!)
// =========================================================================
function attachListeners(client, hasMembersIntent) {
  const ctx = {
    client,
    db: getDb(),
    router,
    scheduler,
    sendLog,
    findTextChannel,
    findRoleByName,
    scheduleCloudBackup: () => scheduleCloudBackup(client),
    createProtectedTempVoice,
  };

  client.on('error', (err) => {
    console.error('🛡️ [Discord Client Error]:', err?.message || err);
  });

  client.once('clientReady', async () => {
    const ALL_SLASH_COMMANDS = [...SLASH_COMMANDS, ...router.getCommandPayloads()];
    console.log(`\n🟢 YASAN MT2 Resmi Botu (${client.user.tag}) AKTİF!`);
    console.log(`   • Modüler Çekirdek & SQLite (node:sqlite): AKTİF (${router.modules.length} modül, ${ALL_SLASH_COMMANDS.length} slash komutu)`);
    console.log('   • Kayıt Kapısı (Kayıtsız -> Kayıtlı Üye): HAZIR');
    console.log('   • Rol Seçim Butonları, Ticket HTML Dökümü & Korumalı Ses Odaları: HAZIR');
    console.log(`   • Otomatik YouTube/Shorts, Canlı Yayın, Metin2 TR Resmi RSS & IG: AKTİF`);
    if (hasMembersIntent) {
      console.log('   • Yeni Gelenlere Otomatik 🔒 Kayıtsız, Anti-Raid & Davet Takibi: AKTİF');
    } else {
      console.log('   ℹ️ Server Members Intent kapalı — yedek mod aktif.');
    }

    client.user.setPresence({
      status: 'online',
      activities: [{ name: 'YASAN MT2 | Metin2 TR 🐍', type: ActivityType.Watching }],
    });

    // Tüm 38 slash komutunu sunuculara anında kaydet
    for (const [, guild] of client.guilds.cache) {
      try {
        await guild.commands.set(ALL_SLASH_COMMANDS);
        console.log(`   ⚡ ${ALL_SLASH_COMMANDS.length} Slash komutu yüklendi (${guild.name})!`);
      } catch (err) {
        console.log(`   ⚠️ Slash komut kaydı uyarısı (${guild.name}): ${err.message}`);
      }
    }

    // Önceki restart'tan boşta kalmış geçici ses odalarını temizle
    try {
      const savedTemps = getDb().prepare('SELECT channel_id, guild_id FROM temp_voice_channels').all();
      for (const row of savedTemps) {
        tempVoiceChannels.add(row.channel_id);
        const g = client.guilds.cache.get(row.guild_id);
        const ch = g?.channels?.cache?.get(row.channel_id);
        if (!ch) {
          getDb().prepare('DELETE FROM temp_voice_channels WHERE channel_id = ?').run(row.channel_id);
          tempVoiceChannels.delete(row.channel_id);
        } else if (ch.members.size === 0) {
          await ch.delete('YASAN MT2: Restart sonrası boş geçici oda temizliği').catch(() => {});
          getDb().prepare('DELETE FROM temp_voice_channels WHERE channel_id = ?').run(row.channel_id);
          tempVoiceChannels.delete(row.channel_id);
        }
      }
    } catch {}

    // Render / bulut yedeği geri yükle (JSON + SQLite) & profil avatarını kontrol et
    await restoreCloudBackup(client);
    ctx.db = getDb();
    await syncBotAvatar(client);

    // 7/24 radyoyu kaldığı yerden devam ettir
    resumeSavedRadios(client, () => scheduleCloudBackup(client)).catch(() => {});

    // Tüm yeni eklenti modüllerini başlat (Metin2 TR RSS, YouTube Live, Twitch Live, Ses XP, Davet/RAM İzleyici)
    await router.initAll(ctx);

    // Açılışta son 48 saatte eksik kalan veya yanlış etiketlenmiş YouTube Shorts'larını otomatik tamamla
    syncRecentMissingYouTube(client)
      .then(({ posted, fixed }) => {
        if (posted > 0 || fixed > 0) {
          console.log(`📺 YouTube açılış senkronizasyonu tamamlandı: ${posted} eksik paylaşıldı, ${fixed} etiket düzeltildi.`);
        }
      })
      .catch((err) => console.log(`⚠️ YouTube açılış senkronizasyonu uyarısı: ${err.message}`));

    // Feed, Çekiliş & Periyodik SQLite Bulut Yedekleme zamanlayıcılarını başlat
    scheduler.register('feeds-poll', Math.round(CHECK_MINUTES * 60 * 1000), () => pollFeeds(client), { runImmediately: false });
    scheduler.register('giveaways-check', 5000, () => checkExpiredGiveaways(client), { runImmediately: true });
    scheduler.register('cloud-backup-periodic', 30 * 60 * 1000, () => saveCloudBackupNow(client), { runImmediately: false });
    scheduler.register('pending-announcements-prune', 10 * 60 * 1000, () => {
      const now = Date.now();
      for (const [k, v] of pendingAnnouncements) {
        if (now - (v.createdAt || 0) > 15 * 60 * 1000) pendingAnnouncements.delete(k);
      }
    });
  });

  // Sohbet XP modülü (mesaj içeriğini okumaz, sadece ayrıcalıksız GuildMessages kullanır!)
  client.on('messageCreate', async (message) => {
    await router.dispatchMessage(message, ctx);
  });

  // Yeni üye (veya müzik botu) katıldığında rol ata
  client.on('guildMemberAdd', async (member) => {
    try {
      // Sunucuya yeni bir bot (ör. müzik botu) eklendiyse Kayıtsız yapma, 🤖 Müzik Botu rolü ver!
      if (member.user?.bot) {
        const musicBotRole = findRoleByName(member.guild, MUSIC_BOT_ROLE_NAME);
        if (musicBotRole) {
          await member.roles.add(musicBotRole.id, 'YASAN MT2 Otomatik Müzik Botu İzni').catch(() => {});
        }
        const musicCh = member.guild.channels.cache.find(
          (c) => c.type === ChannelType.GuildVoice && /müzik|muzik/i.test(c.name)
        );
        if (musicCh) {
          await musicCh.permissionOverwrites
            .edit(member.id, {
              ViewChannel: true,
              Connect: true,
              Speak: true,
              PrioritySpeaker: true,
            })
            .catch(() => {});
        }
        console.log(`🤖 Yeni bot (${member.user.tag}) için 🎵・7/24 Müzik konuşma izni otomatik tanımlandı.`);
        return;
      }

      const unregRole = findRoleByName(member.guild, UNREGISTERED_ROLE_NAME);
      if (unregRole) {
        await member.roles.add(unregRole.id, 'YASAN MT2 Yeni Üye (Kayıt Bekliyor)').catch(() => {});
      }

      const welcomeCh = findTextChannel(member.guild, 'hos-geldiniz');
      const registerCh = findTextChannel(member.guild, 'kayit-ol');
      const rulesCh = findTextChannel(member.guild, 'kurallar');
      if (welcomeCh) {
        const files = [];
        const embed = new EmbedBuilder()
          .setColor(COLORS.GOLD)
          .setDescription(
            `🐍 **YASAN MT2** sunucusuna hoş geldin <@${member.id}>!\n` +
              (rulesCh ? `📜 Kurallar için <#${rulesCh.id}> kanalına göz at.\n` : '') +
              (registerCh
                ? `✅ Tüm sohbet, Metin2 ve ses odalarını açmak için <#${registerCh.id}> kanalından **Kayıt Ol** butonuna tıkla!`
                : 'Keyifli vakitler!')
          )
          .setFooter({ text: `Sunucumuzda ${member.guild.memberCount}. üyesin!` })
          .setTimestamp();

        try {
          const cardPng = await generateWelcomeCard({
            username: member.displayName || member.user.username,
            avatarUrl: member.user.displayAvatarURL({ extension: 'png', size: 256 }),
            memberCount: member.guild.memberCount,
          });
          files.push(new AttachmentBuilder(cardPng, { name: 'yasan-hosgeldin.png' }));
          embed.setImage('attachment://yasan-hosgeldin.png');
        } catch (cardErr) {
          console.log(`⚠️ Hoş geldin görsel kartı oluşturulamadı: ${cardErr.message}`);
        }

        await welcomeCh.send({ content: `<@${member.id}>`, embeds: [embed], files });
      }

      // Modüllere ilet (Anti-Raid, Yeni Hesap Uyarısı, Davet Linki Takibi, Canlı Üye Sayacı)
      await router.dispatchMemberAdd(member, ctx);
    } catch (err) {
      console.log(`⚠️ Yeni üye karşılama uyarısı: ${err.message}`);
    }
  });

  // Üye ayrılınca canlı sayaçları güncel tut
  client.on('guildMemberRemove', async (member) => {
    if (member.user?.bot) return;
    await serverStatsMod.syncAllGuildCounters(client, { force: false }).catch(() => {});
  });

  // =========================================================================
  // TÜM ETKİLEŞİMLER: MODÜLER ROUTER + MEVCUT YASAN_* İŞLEYİCİLERİ (HATA KALKANLI!)
  // =========================================================================
  client.on('interactionCreate', async (interaction) => {
    try {
      const { guild, member, user } = interaction;
      if (!guild || !member) return;

      // Önce yeni izole eklenti modüllerine yönlendir (autocomplete, komut, buton, select, modal)
      const handledByModule = await router.dispatchInteraction(interaction, ctx);
      if (handledByModule) return;

    // -----------------------------------------------------------------------
    // 1) SLASH KOMUTLAR
    // -----------------------------------------------------------------------
    if (interaction.isChatInputCommand()) {
      const cmd = interaction.commandName;

      // /duyuru -> Modal aç
      if (cmd === 'duyuru') {
        const pingChoice = interaction.options.getString('etiket') || 'none';
        const targetCh = interaction.options.getChannel('kanal') || findTextChannel(guild, 'duyurular') || interaction.channel;

        pendingAnnouncements.set(user.id, {
          channelId: targetCh.id,
          pingChoice,
          createdAt: Date.now(),
        });

        const modal = new ModalBuilder()
          .setCustomId('yasan_modal_duyuru')
          .setTitle('📣 YASAN MT2 Duyuru Oluştur');

        modal.addComponents(
          new ActionRowBuilder().addComponents(
            new TextInputBuilder()
              .setCustomId('duyuru_baslik')
              .setLabel('Duyuru Başlığı')
              .setPlaceholder('Örn: Bu Akşam +15 Yılan Hançeri Basım Gecesi! 🔥')
              .setStyle(TextInputStyle.Short)
              .setMaxLength(150)
              .setRequired(true)
          ),
          new ActionRowBuilder().addComponents(
            new TextInputBuilder()
              .setCustomId('duyuru_metin')
              .setLabel('Duyuru Mesajı')
              .setPlaceholder('Duyurunun detaylı açıklamasını buraya yazabilirsin...')
              .setStyle(TextInputStyle.Paragraph)
              .setMaxLength(3500)
              .setRequired(true)
          ),
          new ActionRowBuilder().addComponents(
            new TextInputBuilder()
              .setCustomId('duyuru_gorsel')
              .setLabel('Görsel Linki (Opsiyonel)')
              .setPlaceholder('https://... (boş bırakabilirsin)')
              .setStyle(TextInputStyle.Short)
              .setRequired(false)
          )
        );

        return interaction.showModal(modal);
      }

      // /yayin-ac
      if (cmd === 'yayin-ac') {
        const baslik = interaction.options.getString('baslik');
        const link = interaction.options.getString('link').trim();
        const not = interaction.options.getString('not') || '';
        const ch = findTextChannel(guild, 'canli-yayinlar') || interaction.channel;
        const pingRole = findRoleByName(guild, '🔴 Yayın Bildirimi');

        if (!link.startsWith('http')) {
          return interaction.reply({ content: '❌ Geçerli bir `https://...` yayın linki gir.', flags: MessageFlags.Ephemeral });
        }

        const embed = new EmbedBuilder()
          .setColor('#9146FF')
          .setAuthor({ name: 'YASAN MT2 • CANLI YAYIN BAŞLADI!' })
          .setTitle(`🔴 ${baslik}`)
          .setURL(link)
          .setDescription(
            (not ? `${not}\n\n` : '') +
              `⚔️ **YASAN** şu an yayında! Sohbete ve heyecana katılmak için aşağıdaki butona tıkla!`
          )
          .setFooter({ text: 'YASAN MT2 • Canlı Yayın Bildirimi' })
          .setTimestamp();

        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setLabel('Yayına Katıl').setEmoji('🔴').setStyle(ButtonStyle.Link).setURL(link)
        );

        const content = pingRole ? `<@&${pingRole.id}> **🔴 CANLI YAYIN BAŞLADI!**` : '**🔴 CANLI YAYIN BAŞLADI!**';
        await ch.send({ content, embeds: [embed], components: [row] });
        return interaction.reply({ content: `✅ Yayın duyurusu <#${ch.id}> kanalına gönderildi!`, flags: MessageFlags.Ephemeral });
      }

      // /video-paylas
      if (cmd === 'video-paylas') {
        const link = interaction.options.getString('link').trim();
        const baslik = interaction.options.getString('baslik');
        const tur = interaction.options.getString('tur') || (link.includes('/shorts/') ? 'shorts' : 'video');
        const aciklama = interaction.options.getString('aciklama') || '';

        if (!link.startsWith('http')) {
          return interaction.reply({ content: '❌ Geçerli bir YouTube linki gir.', flags: MessageFlags.Ephemeral });
        }

        const vidId = extractYouTubeIdFromUrl(link);
        const thumb = vidId ? `https://i.ytimg.com/vi/${vidId}/hqdefault.jpg` : '';
        await postYouTubeVideo(guild, {
          id: vidId,
          title: baslik,
          link,
          thumbnail: thumb,
          description: aciklama,
          isShort: tur === 'shorts',
        });

        // Manuel paylaşıldıysa otomatik poller tekrar atmasın diye kaydet
        if (vidId) {
          const st = loadState();
          if (!st.postedYouTubeIds.includes(vidId)) {
            st.postedYouTubeIds.push(vidId);
            saveState(st);
          }
        }

        return interaction.reply({ content: '✅ YouTube içeriği şık kartla paylaşıldı!', flags: MessageFlags.Ephemeral });
      }

      // /reels-paylas
      if (cmd === 'reels-paylas') {
        const link = interaction.options.getString('link').trim();
        const baslik = interaction.options.getString('baslik');
        const gorsel = interaction.options.getString('gorsel') || '';

        if (!link.startsWith('http')) {
          return interaction.reply({ content: '❌ Geçerli bir Instagram linki gir.', flags: MessageFlags.Ephemeral });
        }

        await postInstagramItem(guild, {
          title: baslik,
          link,
          thumbnail: gorsel,
          description: '',
          isReel: true,
        });

        const st = loadState();
        if (!st.postedInstagramIds.includes(link)) {
          st.postedInstagramIds.push(link);
          saveState(st);
        }

        return interaction.reply({ content: '✅ Instagram Reels paylaşımı gönderildi!', flags: MessageFlags.Ephemeral });
      }

      // /son-videoyu-paylas
      if (cmd === 'son-videoyu-paylas') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        try {
          const syncMissing = interaction.options.getBoolean('eksikleri_tamamla') || false;
          if (syncMissing) {
            const { posted, fixed } = await syncRecentMissingYouTube(client, { hoursWindow: 72, maxItems: 8 });
            return interaction.editReply(
              `✅ YouTube senkronizasyonu tamamlandı! **${posted}** eksik video/Shorts paylaşıldı, **${fixed}** etiket düzeltildi.`
            );
          }

          const st = loadState();
          let chId = YOUTUBE_CHANNEL_ID_ENV || st.youtubeChannelId;
          if (!chId) chId = await resolveYouTubeChannelId(YOUTUBE_URL);
          if (!chId) {
            return interaction.editReply(
              `❌ YouTube Kanal ID çözülemedi. \`.env\` dosyasına \`YOUTUBE_CHANNEL_ID=UC...\` veya doğru \`YOUTUBE_URL\` yaz.`
            );
          }
          st.youtubeChannelId = chId;
          const entries = await fetchYouTubeEntries(chId);
          if (entries.length === 0) {
            return interaction.editReply('⚠️ YouTube kanalında henüz herkese açık video/Shorts bulunamadı.');
          }
          const latest = entries[0];
          const isShort = latest.isShort === true || (await isYouTubeShort(latest.id, latest.title, latest.link));
          const ok = await postYouTubeVideo(guild, { ...latest, isShort });
          if (!ok) {
            return interaction.editReply('❌ `#youtube-ve-shorts` kanalı bulunamadı.');
          }
          if (!st.postedYouTubeIds.includes(latest.id)) st.postedYouTubeIds.push(latest.id);
          st.youtubeInitialized = true;
          saveState(st);
          return interaction.editReply(`✅ En son ${isShort ? 'Shorts' : 'video'} paylaşıldı: **${latest.title}**`);
        } catch (err) {
          return interaction.editReply(`❌ Hata: ${err.message}`);
        }
      }

      // /kayit-et
      if (cmd === 'kayit-et') {
        const targetUser = interaction.options.getUser('uye');
        const nick = interaction.options.getString('nick') || '';
        const srv = interaction.options.getString('sunucu') || '';
        try {
          const targetMember = await guild.members.fetch(targetUser.id);
          const res = await completeMemberRegistration(guild, targetMember, {
            nick,
            server: srv,
            byStaff: user,
          });
          return interaction.reply({
            content: `✅ <@${targetUser.id}> başarıyla kayıt edildi!${res.updatedNick ? ` Yeni ad: \`${res.updatedNick}\`` : ''}`,
            flags: MessageFlags.Ephemeral,
          });
        } catch (err) {
          return interaction.reply({ content: `❌ Kayıt hatası: ${err.message}`, flags: MessageFlags.Ephemeral });
        }
      }

      // /cekilis-olustur (Çekiliş 2.0: Rol şartı + 2x Bonus Rolü + deferReply güvenli)
      if (cmd === 'cekilis-olustur') {
        const prize = interaction.options.getString('odul').trim();
        const durationRaw = interaction.options.getString('sure').trim();
        const winnerCount = interaction.options.getInteger('kazanan_sayisi') || 1;
        const requirement = (interaction.options.getString('sart') || '').trim();
        const targetCh = interaction.options.getChannel('kanal') || findTextChannel(guild, 'cekilisler') || interaction.channel;
        const pingChoice = interaction.options.getString('etiket') || 'giveaway_role';
        const reqRole = interaction.options.getRole('gerekli_rol');
        const bonusRole = interaction.options.getRole('bonus_rol');

        const durationMs = parseDurationMs(durationRaw);
        if (!durationMs) {
          return interaction.reply({
            content:
              '❌ Geçersiz süre formatı! Örnekler: `30sn`, `15dk`, `2sa`, `1g`, `1sa 30dk` (en az 10 saniye, en fazla 30 gün).',
            flags: MessageFlags.Ephemeral,
          });
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        let pingContent = '🎉 **YENİ ÇEKİLİŞ BAŞLADI!**';
        if (pingChoice === 'everyone') pingContent = '@everyone 🎉 **YENİ ÇEKİLİŞ BAŞLADI!**';
        else if (pingChoice === 'here') pingContent = '@here 🎉 **YENİ ÇEKİLİŞ BAŞLADI!**';
        else if (pingChoice === 'giveaway_role') {
          const r = findRoleByName(guild, '🎁 Çekiliş & Etkinlik');
          if (r) pingContent = `<@&${r.id}> 🎉 **YENİ ÇEKİLİŞ BAŞLADI!**`;
        }

        const extraReq = [];
        if (requirement) extraReq.push(requirement);
        if (reqRole) extraReq.push(`Gerekli Rol: <@&${reqRole.id}>`);
        if (bonusRole) extraReq.push(`2x Şans Rolü: <@&${bonusRole.id}>`);

        const gw = {
          guildId: guild.id,
          channelId: targetCh.id,
          messageId: '',
          hostId: user.id,
          prize,
          winnerCount,
          requirement: extraReq.join(' • '),
          requiredRoleId: reqRole ? reqRole.id : '',
          bonusRoleId: bonusRole ? bonusRole.id : '',
          weights: {},
          createdAt: Date.now(),
          endAt: Date.now() + durationMs,
          ended: false,
          participants: [],
          winners: [],
        };

        const sent = await targetCh.send({ content: pingContent, embeds: [buildGiveawayEmbed(gw)] });
        gw.messageId = sent.id;
        await sent.edit({ embeds: [buildGiveawayEmbed(gw)], components: [buildGiveawayRow(gw)] });

        const list = loadGiveaways();
        list.push(gw);
        saveGiveaways(list);
        scheduleCloudBackup(client);

        await sendLog(
          guild,
          new EmbedBuilder()
            .setColor(COLORS.PINK)
            .setTitle('🎁 Yeni Çekiliş Oluşturuldu')
            .setDescription(
              `**Ödül:** ${prize}\n**Süre:** ${durationRaw}\n**Kazanan Sayısı:** ${winnerCount}\n**Başlatan:** <@${user.id}>\n**Kanal:** <#${targetCh.id}>\n**Mesaj ID:** \`${sent.id}\``
            )
            .setTimestamp()
        );

        return interaction.editReply(`✅ Çekiliş <#${targetCh.id}> kanalında başlatıldı! *(Mesaj ID: \`${sent.id}\`)*`);
      }

      // /cekilis-bitir
      if (cmd === 'cekilis-bitir') {
        const msgId = (interaction.options.getString('mesaj_id') || '').trim();
        const list = loadGiveaways();
        const gw = msgId
          ? list.find((g) => g.guildId === guild.id && g.messageId === msgId && !g.ended)
          : [...list].reverse().find((g) => g.guildId === guild.id && !g.ended);

        if (!gw) {
          return interaction.reply({
            content: '⚠️ Bitirilecek aktif çekiliş bulunamadı.',
            flags: MessageFlags.Ephemeral,
          });
        }
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        await finishGiveaway(client, gw, list);
        return interaction.editReply(`✅ **${gw.prize}** çekilişi hemen sonlandırıldı ve kazananlar açıklandı!`);
      }

      // /cekilis-yeniden-cek (Reroll)
      if (cmd === 'cekilis-yeniden-cek') {
        const msgId = (interaction.options.getString('mesaj_id') || '').trim();
        const count = interaction.options.getInteger('adet') || 1;
        const list = loadGiveaways();
        const gw = msgId
          ? list.find((g) => g.guildId === guild.id && g.messageId === msgId && g.ended)
          : [...list].reverse().find((g) => g.guildId === guild.id && g.ended);

        if (!gw) {
          return interaction.reply({
            content: '⚠️ Yeniden çekilecek bitmiş çekiliş bulunamadı.',
            flags: MessageFlags.Ephemeral,
          });
        }

        // Önceki kazananlar dışından seç; kimse kalmadıysa tüm katılımcılardan seç
        let newWinners = pickRandomWinners(gw.participants || [], count, gw.winners || []);
        if (newWinners.length === 0) {
          newWinners = pickRandomWinners(gw.participants || [], count, []);
        }
        if (newWinners.length === 0) {
          return interaction.reply({
            content: '😔 Bu çekilişte hiç katılımcı olmadığı için yeniden çekim yapılamıyor.',
            flags: MessageFlags.Ephemeral,
          });
        }

        gw.winners = [...new Set([...(gw.winners || []), ...newWinners])];
        saveGiveaways(list);
        scheduleCloudBackup(client);

        const ch = guild.channels.cache.get(gw.channelId) || interaction.channel;
        const mentions = newWinners.map((id) => `<@${id}>`).join(' ');
        const supportCh = findTextChannel(guild, 'destek-ve-iletisim');
        await ch.send({
          content: `🔄 ${mentions}`,
          embeds: [
            new EmbedBuilder()
              .setColor(COLORS.GOLD)
              .setTitle('🔄 YENİDEN ÇEKİLİŞ (REROLL) KAZANANI!')
              .setDescription(
                `Tebrikler ${mentions}! **${gw.prize}** çekilişinin yeni kazananı sensin! 🏆\n\n` +
                  (supportCh ? `📩 Ödülünü almak için <#${supportCh.id}> kanalından talep açabilirsin.` : '')
              )
              .setFooter({ text: `Yeniden çeken: ${user.username} • YASAN MT2` })
              .setTimestamp(),
          ],
        });

        return interaction.reply({
          content: `✅ Yeniden çekiliş tamamlandı! Yeni kazanan: ${mentions}`,
          flags: MessageFlags.Ephemeral,
        });
      }

      // /radyo-cal
      if (cmd === 'radyo-cal') {
        const stationKey = interaction.options.getString('istasyon') || 'dancewave';
        const customUrl = (interaction.options.getString('link') || '').trim();
        const chosenCh = interaction.options.getChannel('kanal');
        const volume = interaction.options.getInteger('ses') || 100;

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        let targetVoice =
          chosenCh ||
          guild.channels.cache.find((c) => c.type === ChannelType.GuildVoice && /müzik|muzik/i.test(c.name)) ||
          member.voice?.channel ||
          null;
        if (!targetVoice) {
          targetVoice = guild.channels.cache.find(
            (c) => c.type === ChannelType.GuildVoice && /radyo/i.test(c.name)
          );
        }
        if (!targetVoice) {
          try {
            const voiceCategory = guild.channels.cache.find(
              (c) => c.type === ChannelType.GuildCategory && /sesli/i.test(c.name)
            );
            targetVoice = await guild.channels.create({
              name: '📻・7/24 Radyo',
              type: ChannelType.GuildVoice,
              parent: voiceCategory ? voiceCategory.id : undefined,
            });
          } catch (err) {
            return interaction.editReply(
              `❌ Önce bir ses kanalına gir ya da \`kanal\` seçeneğinden bir ses odası seç! *(Otomatik oda açılamadı: ${err.message})*`
            );
          }
        }

        try {
          const session = await startRadio({
            guild,
            channel: targetVoice,
            stationKey: customUrl ? null : stationKey,
            customUrl: customUrl || null,
            volume,
            onStateChange: () => scheduleCloudBackup(client),
          });

          const embed = new EmbedBuilder()
            .setColor(COLORS.GOLD)
            .setAuthor({ name: 'YASAN MT2 • 7/24 CANLI RADYO' })
            .setTitle(`${session.stationName} Başladı!`)
            .setDescription(
              `🔊 **Ses Odası:** <#${targetVoice.id}>\n` +
                `🎚️ **Ses Düzeyi:** %${session.volume}\n` +
                `♾️ **Mod:** 7/24 Kesintisiz *(yayın koparsa otomatik yeniden bağlanır)*\n\n` +
                `Durdurmak için \`/radyo-durdur\`, değiştirmek için tekrar \`/radyo-cal\` yazabilirsin.`
            )
            .setFooter({ text: 'YASAN BOT • 7/24 Radyo Sistemi' })
            .setTimestamp();

          await sendLog(
            guild,
            new EmbedBuilder()
              .setColor(COLORS.ICE)
              .setTitle('📻 7/24 Radyo Başlatıldı')
              .setDescription(
                `**İstasyon:** ${session.stationName}\n**Oda:** <#${targetVoice.id}>\n**Ses:** %${session.volume}\n**Başlatan:** <@${user.id}>`
              )
              .setTimestamp()
          );

          return interaction.editReply({ embeds: [embed] });
        } catch (err) {
          return interaction.editReply(`❌ Radyo başlatılamadı: ${err.message}`);
        }
      }

      // /radyo-durdur
      if (cmd === 'radyo-durdur') {
        const stopped = stopRadio(guild.id, () => scheduleCloudBackup(client), guild);
        if (!stopped) {
          return interaction.reply({
            content: 'ℹ️ Şu an aktif çalan bir radyo yok.',
            flags: MessageFlags.Ephemeral,
          });
        }
        return interaction.reply({
          content: '⏹️ 7/24 radyo durduruldu ve bot ses kanalından ayrıldı.',
          flags: MessageFlags.Ephemeral,
        });
      }

      // /radyo-durum
      if (cmd === 'radyo-durum') {
        const st = getRadioStatus(guild.id);
        if (!st) {
          return interaction.reply({
            content: '📻 Şu an aktif radyo çalmıyor. Yetkili biri `/radyo-cal` ile **Radyo Mydonose** başlatabilir!',
            flags: MessageFlags.Ephemeral,
          });
        }
        const startedUnix = Math.floor(st.startedAt / 1000);
        const embed = new EmbedBuilder()
          .setColor(COLORS.ICE)
          .setTitle(`📻 Canlı Yayın: ${st.stationName}`)
          .setDescription(
            `🔊 **Ses Odası:** <#${st.channelId}>\n` +
              (st.nowPlaying ? `🎶 **Şu An Çalan:** \`${st.nowPlaying}\`\n` : '') +
              `🎚️ **Ses:** %${st.volume} • **Motor:** ${st.mode === 'direct-opus' ? '⚡ Sıfır-FFmpeg Opus (0 Kasma)' : '🎛️ FFmpeg'}\n` +
              `📡 **Bağlantı:** \`${st.voiceStatus}\` • **Oynatıcı:** \`${st.playerStatus}\`\n` +
              `⏱️ **Başlangıç:** <t:${startedUnix}:R>\n` +
              `🔄 **Yeniden Bağlanma:** ${st.reconnectCount} kez` +
              (st.lastError ? `\n⚠️ **Son Hata:** \`${st.lastError}\`` : '')
          )
          .setFooter({ text: 'YASAN MT2 • 7/24 Radyo' })
          .setTimestamp();
        return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      }
      return;
    }

    // -----------------------------------------------------------------------
    // 2) MODAL GÖNDERİMLERİ (KAYIT FORMU & DUYURU FORMU)
    // -----------------------------------------------------------------------
    if (interaction.isModalSubmit()) {
      // Kayıt Formu
      if (interaction.customId === 'yasan_modal_register') {
        const nick = interaction.fields.getTextInputValue('reg_nick');
        const srv = interaction.fields.getTextInputValue('reg_server');
        try {
          const { rolesCh, generalCh, updatedNick } = await completeMemberRegistration(guild, member, {
            nick,
            server: srv,
          });
          const helpCh = findTextChannel(guild, 'nasil-kullanilir');
          return interaction.reply({
            content:
              `✅ **Kayıt tamamlandı, aramıza hoş geldin!**\n` +
              (updatedNick ? `🏷️ Sunucu adın: **${updatedNick}**\n` : '') +
              `🔓 Tüm Metin2 TR, +Basma, Video/Reels, Sohbet ve Sesli odalar açıldı!\n` +
              (helpCh ? `📖 Sunucudaki tüm özellikleri 10 saniyede görmek için: <#${helpCh.id}> *(veya \`/yardim\`)*\n` : '') +
              (rolesCh ? `👉 Sınıfını, bayrağını ve video bildirimlerini almak için: <#${rolesCh.id}>\n` : '') +
              (generalCh ? `💬 Sohbet için: <#${generalCh.id}>` : ''),
            flags: MessageFlags.Ephemeral,
          });
        } catch (err) {
          return interaction.reply({ content: `⚠️ Kayıt hatası: ${err.message}`, flags: MessageFlags.Ephemeral });
        }
      }

      // Duyuru Formu
      if (interaction.customId === 'yasan_modal_duyuru') {
        const meta = pendingAnnouncements.get(user.id) || {
          channelId: (findTextChannel(guild, 'duyurular') || interaction.channel).id,
          pingChoice: 'none',
        };
        pendingAnnouncements.delete(user.id);

        const baslik = interaction.fields.getTextInputValue('duyuru_baslik');
        const metin = interaction.fields.getTextInputValue('duyuru_metin');
        const gorsel = (interaction.fields.getTextInputValue('duyuru_gorsel') || '').trim();

        const targetCh = guild.channels.cache.get(meta.channelId) || interaction.channel;
        const embed = new EmbedBuilder()
          .setColor(COLORS.GOLD)
          .setAuthor({ name: 'YASAN MT2 • RESMİ DUYURU' })
          .setTitle(`📣 ${baslik}`)
          .setDescription(metin)
          .setFooter({ text: `Duyuru: ${user.username} • YASAN MT2` })
          .setTimestamp();

        if (isValidHttpUrl(gorsel)) {
          embed.setImage(gorsel);
        }

        let pingContent = undefined;
        if (meta.pingChoice === 'everyone') pingContent = '@everyone';
        else if (meta.pingChoice === 'here') pingContent = '@here';
        else if (meta.pingChoice && meta.pingChoice !== 'none') {
          const r = findRoleByName(guild, meta.pingChoice);
          if (r) pingContent = `<@&${r.id}>`;
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        await targetCh.send({ content: pingContent, embeds: [embed] });
        return interaction.editReply(`✅ Duyurun <#${targetCh.id}> kanalında yayınlandı!`);
      }
      return;
    }

    // -----------------------------------------------------------------------
    // 3) BUTONLAR (KAYIT, ROL SEÇİMİ, TİCKET)
    // -----------------------------------------------------------------------
    if (!interaction.isButton()) return;
    const { customId } = interaction;

    // --- Çekilişe Katıl / Çık Butonu (Çekiliş 2.0 + 3sn Timeout & Rate-Limit Korumalı!) ---
    if (customId.startsWith('yasan_gw_join:')) {
      const msgId = customId.split(':')[1];
      const list = loadGiveaways();
      const gw = list.find((g) => g.messageId === msgId);
      if (!gw) {
        return interaction.reply({
          content: '⚠️ Bu çekiliş kaydı artık aktif değil.',
          flags: MessageFlags.Ephemeral,
        });
      }
      if (gw.ended || Date.now() >= gw.endAt) {
        return interaction.reply({
          content: '⏰ Bu çekiliş sona erdi!',
          flags: MessageFlags.Ephemeral,
        });
      }

      gw.participants = gw.participants || [];
      gw.weights = gw.weights || {};
      const alreadyIn = gw.participants.includes(user.id);
      let bonusNote = '';

      if (alreadyIn) {
        gw.participants = gw.participants.filter((id) => id !== user.id);
      } else {
        if (gw.requiredRoleId && !member.roles.cache.has(gw.requiredRoleId)) {
          return interaction.reply({
            content: `❌ Bu çekilişe katılmak için <@&${gw.requiredRoleId}> rolüne sahip olmalısın!`,
            flags: MessageFlags.Ephemeral,
          });
        }
        gw.participants.push(user.id);
        let weight = 1;
        if (gw.bonusRoleId && member.roles.cache.has(gw.bonusRoleId)) {
          weight = 2;
          bonusNote = ' • ⭐ **Bonus Rol 2x Şans Aktif!**';
        } else if (!gw.weights[user.id] && getGiveawayTickets(guild.id, user.id) > 0 && consumeGiveawayTicket(guild.id, user.id)) {
          weight = 2;
          bonusNote = ' • 🎟️ **Mağaza 2x Şans Biletin Kullanıldı!**';
        }
        if (weight > 1) gw.weights[user.id] = weight;
      }
      saveGiveaways(list);
      scheduleCloudBackup(client);

      // ÖNCE anında cevap ver (3sn Discord timeout asla yaşanmaz!), SONRA mesajı 2.5sn debounce ile güncelle
      await interaction.reply({
        content: alreadyIn
          ? `🚪 **${gw.prize}** çekilişinden ayrıldın.`
          : `🎉 **${gw.prize}** çekilişine başarıyla katıldın! Bol şans 🍀 *(Toplam ${gw.participants.length} katılımcı)*${bonusNote}`,
        flags: MessageFlags.Ephemeral,
      });

      if (!giveawayEditTimers.has(msgId)) {
        const t = setTimeout(async () => {
          giveawayEditTimers.delete(msgId);
          const latest = loadGiveaways().find((g) => g.messageId === msgId);
          if (latest && !latest.ended) {
            await interaction.message
              .edit({ embeds: [buildGiveawayEmbed(latest)], components: [buildGiveawayRow(latest)] })
              .catch(() => {});
          }
        }, 2500);
        giveawayEditTimers.set(msgId, t);
      }
      return;
    }

    // --- Kayıt Butonu 1: Metin2 Nicki ile Kayıt Modalı ---
    if (customId === 'yasan_register_modal') {
      const modal = new ModalBuilder()
        .setCustomId('yasan_modal_register')
        .setTitle('⚔️ YASAN MT2 Üye Kaydı');

      modal.addComponents(
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId('reg_nick')
            .setLabel('Oyun İçi Nickin (Metin2)')
            .setPlaceholder('Örn: YASAN')
            .setStyle(TextInputStyle.Short)
            .setMaxLength(20)
            .setRequired(true)
        ),
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId('reg_server')
            .setLabel('Oynadığın Sunucu (Opsiyonel)')
            .setPlaceholder('Örn: Ruby, Bagjanamu, Marmara, Anadolu...')
            .setStyle(TextInputStyle.Short)
            .setMaxLength(15)
            .setRequired(false)
        )
      );
      return interaction.showModal(modal);
    }

    // --- Kayıt Butonu 2: Tek Tık Hızlı Kayıt ---
    if (customId === 'yasan_register_quick') {
      try {
        const { rolesCh, generalCh } = await completeMemberRegistration(guild, member, {});
        const helpCh = findTextChannel(guild, 'nasil-kullanilir');
        return interaction.reply({
          content:
            `✅ **Hızlı kaydın tamamlandı, hoş geldin!**\n` +
            `🔓 Tüm Metin2 TR, +Basma, Video/Reels, Sohbet ve Sesli odalar açıldı!\n` +
            (helpCh ? `📖 Sunucudaki tüm özellikleri 10 saniyede görmek için: <#${helpCh.id}> *(veya \`/yardim\`)*\n` : '') +
            (rolesCh ? `👉 Bildirimlerini ve sınıfını seçmek için: <#${rolesCh.id}>\n` : '') +
            (generalCh ? `💬 Sohbet için: <#${generalCh.id}>` : ''),
          flags: MessageFlags.Ephemeral,
        });
      } catch (err) {
        return interaction.reply({ content: `⚠️ Kayıt hatası: ${err.message}`, flags: MessageFlags.Ephemeral });
      }
    }

    // --- Bildirim Rolleri (Çoklu Aç/Kapa) ---
    if (PING_ROLE_BUTTONS[customId]) {
      const info = PING_ROLE_BUTTONS[customId];
      const role = findRoleByName(guild, info.roleName);
      if (!role) {
        return interaction.reply({ content: `❌ **${info.roleName}** rolü bulunamadı.`, flags: MessageFlags.Ephemeral });
      }
      try {
        if (member.roles.cache.has(role.id)) {
          await member.roles.remove(role.id);
          return interaction.reply({ content: `🔕 **${role.name}** rolü kaldırıldı.`, flags: MessageFlags.Ephemeral });
        }
        await member.roles.add(role.id);
        return interaction.reply({ content: `🔔 **${role.name}** rolü eklendi!`, flags: MessageFlags.Ephemeral });
      } catch (err) {
        return interaction.reply({ content: `⚠️ Rol güncellenemedi: ${err.message}`, flags: MessageFlags.Ephemeral });
      }
    }

    // --- Tek Seçimli Sınıf / Bayrak Rolleri ---
    const exclusiveGroup = CLASS_ROLE_BUTTONS[customId]
      ? { map: CLASS_ROLE_BUTTONS, label: 'Karakter sınıfı' }
      : KINGDOM_ROLE_BUTTONS[customId]
      ? { map: KINGDOM_ROLE_BUTTONS, label: 'Bayrak' }
      : null;

    if (exclusiveGroup) {
      const chosen = exclusiveGroup.map[customId];
      const targetRole = findRoleByName(guild, chosen.roleName);
      if (!targetRole) {
        return interaction.reply({ content: `❌ **${chosen.roleName}** rolü bulunamadı.`, flags: MessageFlags.Ephemeral });
      }
      try {
        if (member.roles.cache.has(targetRole.id)) {
          await member.roles.remove(targetRole.id);
          return interaction.reply({ content: `🔄 **${targetRole.name}** rolü kaldırıldı.`, flags: MessageFlags.Ephemeral });
        }
        const groupNames = new Set(Object.values(exclusiveGroup.map).map((v) => v.roleName));
        const toRemove = member.roles.cache.filter((r) => groupNames.has(r.name));
        if (toRemove.size > 0) await member.roles.remove(toRemove);
        await member.roles.add(targetRole.id);
        return interaction.reply({
          content: `✅ ${exclusiveGroup.label} rolün **${targetRole.name}** olarak güncellendi!`,
          flags: MessageFlags.Ephemeral,
        });
      } catch (err) {
        return interaction.reply({ content: `⚠️ Rol güncellenemedi: ${err.message}`, flags: MessageFlags.Ephemeral });
      }
    }

    // --- Ticket Oluşturma ---
    if (TICKET_TYPES[customId]) {
      const tInfo = TICKET_TYPES[customId];
      const safeUser = user.username.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 18) || 'uye';
      const channelName = `${tInfo.prefix}-${safeUser}`;

      const existing = guild.channels.cache.find(
        (c) => c.type === ChannelType.GuildText && c.topic && c.topic.includes(`UserID:${user.id}`)
      );
      if (existing) {
        return interaction.reply({ content: `⚠️ Zaten açık bir talebin var: <#${existing.id}>`, flags: MessageFlags.Ephemeral });
      }
      if (creatingTickets.has(user.id)) {
        return interaction.reply({ content: '⏳ Talebin oluşturuluyor, lütfen bekle...', flags: MessageFlags.Ephemeral });
      }
      creatingTickets.add(user.id);
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      const ticketCat = guild.channels.cache.find(
        (c) => c.type === ChannelType.GuildCategory && c.name.includes('DESTEK')
      );
      const staffRoles = guild.roles.cache.filter((r) =>
        STAFF_ROLE_KEYWORDS.some((kw) => r.name.includes(kw))
      );

      const overwrites = [
        { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
        {
          id: user.id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ReadMessageHistory,
            PermissionFlagsBits.AttachFiles,
            PermissionFlagsBits.EmbedLinks,
          ],
        },
        ...staffRoles.map((r) => ({
          id: r.id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ReadMessageHistory,
            PermissionFlagsBits.ManageChannels,
            PermissionFlagsBits.ManageMessages,
          ],
        })),
      ];

      try {
        const ticketCh = await guild.channels.create({
          name: channelName,
          type: ChannelType.GuildText,
          parent: ticketCat ? ticketCat.id : null,
          topic: `${tInfo.label} | UserID:${user.id}`,
          permissionOverwrites: overwrites,
        });

        const embed = new EmbedBuilder()
          .setColor(tInfo.color)
          .setTitle(`${tInfo.emoji} ${tInfo.label.toUpperCase()}`)
          .setDescription(
            `Merhaba <@${user.id}>! **YASAN MT2** özel talep kanalın açıldı.\n\n` +
              `**Detaylar:**\n${tInfo.prompt}\n\n` +
              `*Yetkili ekibimiz en kısa sürede dönüş yapacaktır.*`
          )
          .setFooter({ text: `Talep Sahibi: ${user.tag}` })
          .setTimestamp();

        const closeRow = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId('yasan_ticket_close')
            .setLabel('Talebi Kapat')
            .setEmoji('🔒')
            .setStyle(ButtonStyle.Danger)
        );

        const staffMentions = staffRoles.map((r) => `<@&${r.id}>`).join(' ');
        await ticketCh.send({ content: `<@${user.id}> ${staffMentions}`.trim(), embeds: [embed], components: [closeRow] });

        await sendLog(
          guild,
          new EmbedBuilder()
            .setColor(COLORS.ICE)
            .setTitle('🎫 Yeni Talep Açıldı')
            .setDescription(`**Üye:** <@${user.id}> (\`${user.tag}\`)\n**Tür:** ${tInfo.emoji} ${tInfo.label}\n**Kanal:** <#${ticketCh.id}>`)
            .setTimestamp()
        );

        return interaction.editReply(`✅ Özel talep kanalın açıldı: <#${ticketCh.id}>`);
      } catch (err) {
        return interaction.editReply(`❌ Talep açılamadı: ${err.message}`);
      } finally {
        creatingTickets.delete(user.id);
      }
    }

    // --- Ticket Kapatma + Otomatik HTML Döküm (Transcript) Arşivleme ---
    if (customId === 'yasan_ticket_close') {
      if (!interaction.channel.topic || !interaction.channel.topic.includes('UserID:')) {
        return interaction.reply({ content: '⚠️ Bu buton sadece destek talebi kanallarında çalışır.', flags: MessageFlags.Ephemeral });
      }
      const chName = interaction.channel.name;
      await interaction.reply({ content: '🔒 Talep kapatılıyor, HTML dökümü `#log-kayitlari` kanalına arşivleniyor (**5 saniye**)...' });
      try {
        const html = await analyticsHealthMod.buildTicketTranscriptHtml(interaction.channel);
        const transcriptFile = new AttachmentBuilder(Buffer.from(html, 'utf8'), { name: `transcript-${chName}.html` });
        const logCh = findTextChannel(guild, 'log-kayitlari');
        if (logCh) {
          await logCh.send({
            embeds: [
              new EmbedBuilder()
                .setColor(COLORS.ORANGE)
                .setTitle('🔒 Talep Kapatıldı & Arşivlendi')
                .setDescription(`**Kanal:** \`#${chName}\`\n**Kapatan:** <@${user.id}> (\`${user.tag}\`)\n📄 HTML konuşma dökümü aşağıda eklenmiştir.`)
                .setTimestamp(),
            ],
            files: [transcriptFile],
          });
        }
      } catch (err) {
        console.log(`⚠️ Ticket transcript uyarısı: ${err.message}`);
      }
      setTimeout(() => {
        interaction.channel.delete('YASAN MT2 talep kapatıldı').catch(() => {});
      }, 5000);
    }
    } catch (err) {
      console.error('🛡️ [Interaction Guard] Hata yakalandı:', err?.stack || err?.message || err);
      await safeReply(interaction, {
        content: '❌ İşlem sırasında beklenmeyen bir hata oluştu, lütfen tekrar dene.',
        flags: MessageFlags.Ephemeral,
      });
    }
  });

  // =========================================================================
  // OTOMATİK ÖZEL SES ODASI (➕・Özel Oda Oluştur — Kayıt Kapısı Korumalı!) + SES XP
  // =========================================================================
  client.on('voiceStateUpdate', async (oldState, newState) => {
    try {
      const guild = newState.guild || oldState.guild;
      if (!guild) return;

      await router.dispatchVoiceState(oldState, newState, ctx);

      if (newState.channel && newState.channel.name === JOIN_TO_CREATE_CHANNEL_NAME && newState.member) {
        const displayName = newState.member.displayName.slice(0, 18);
        const tempCh = await createProtectedTempVoice(
          guild,
          `🔊・${displayName} Odası`,
          newState.member.id,
          8,
          newState.channel.parentId
        );
        if (tempCh) {
          try {
            await newState.setChannel(tempCh);
          } catch {
            // Kullanıcı taşınamadan çıktıysa boş odayı anında temizle
            tempVoiceChannels.delete(tempCh.id);
            getDb().prepare('DELETE FROM temp_voice_channels WHERE channel_id = ?').run(tempCh.id);
            await tempCh.delete('Kullanıcı taşınamadan ayrıldı').catch(() => {});
          }
        }
      }

      if (oldState.channel && tempVoiceChannels.has(oldState.channel.id) && oldState.channel.members.size === 0) {
        tempVoiceChannels.delete(oldState.channel.id);
        getDb().prepare('DELETE FROM temp_voice_channels WHERE channel_id = ?').run(oldState.channel.id);
        await oldState.channel.delete('Geçici özel ses odası boşaldı').catch(() => {});
      }
    } catch (err) {
      console.log(`⚠️ Ses olayı uyarısı: ${err.message}`);
    }
  });
}

function buildClientOptions(intents) {
  return {
    intents,
    // Bot-Hosting.net 256 MB RAM limiti için sıkı bellek önbellek koruması
    makeCache: Options.cacheWithLimits({
      ...Options.DefaultMakeCacheSettings,
      MessageManager: 25,
      ReactionManager: 0,
      PresenceManager: 0,
      StageInstanceManager: 0,
      GuildScheduledEventManager: 10,
      ThreadManager: 50,
    }),
    sweepers: {
      ...Options.DefaultSweeperSettings,
      messages: { interval: 300, lifetime: 600 },
      threads: { interval: 900, lifetime: 1800 },
    },
  };
}

async function startBot() {
  // SQLite veritabanını erken hazırla ve HTTP portunu hemen dinlemeye başla
  getDb();
  startHttpServer();

  // GuildMessages & GuildScheduledEvents ayrıcalıksızdır (Developer Portal ayarı gerektirmez!)
  const fullClient = new Client(
    buildClientOptions([
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildVoiceStates,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.GuildScheduledEvents,
      GatewayIntentBits.GuildMembers,
    ])
  );
  activeClient = fullClient;
  attachListeners(fullClient, true);

  try {
    await fullClient.login(TOKEN);
  } catch (err) {
    if (/disallowed intent/i.test(err.message || '')) {
      console.log('⚠️ Server Members Intent kapalı görünüyor — yedek modla sorunsuz bağlanılıyor...');
      fullClient.destroy();
      const basicClient = new Client(
        buildClientOptions([
          GatewayIntentBits.Guilds,
          GatewayIntentBits.GuildVoiceStates,
          GatewayIntentBits.GuildMessages,
          GatewayIntentBits.GuildScheduledEvents,
        ])
      );
      activeClient = basicClient;
      attachListeners(basicClient, false);
      await basicClient.login(TOKEN);
    } else {
      console.error('❌ Bot giriş yapamadı:', err.message);
      process.exit(1);
    }
  }
}

function handleShutdown(signal) {
  console.log(`\n🛑 ${signal} alındı, bot temiz kapatılıyor...`);
  scheduler.stopAll();
  router.shutdownAll();
  shutdownAllRadios();
  if (httpServer) httpServer.close();
  if (activeClient) activeClient.destroy();
  closeDb();
  process.exit(0);
}

process.on('SIGTERM', () => handleShutdown('SIGTERM'));
process.on('SIGINT', () => handleShutdown('SIGINT'));

startBot();
