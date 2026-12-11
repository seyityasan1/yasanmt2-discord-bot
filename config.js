const { PermissionFlagsBits } = require('discord.js');

// YASAN MT2 marka renkleri (Ninja avatar & banner ile birebir uyumlu)
const COLORS = {
  GOLD: '#E6C068',
  ICE: '#38BDF8',
  DARK_GOLD: '#C89B3C',
  RED: '#E74C3C',
  YOUTUBE: '#FF0033',
  INSTAGRAM: '#E1306C',
  GREEN: '#2ECC71',
  PURPLE: '#9B59B6',
  ORANGE: '#E67E22',
  PINK: '#FF0055',
};

// Roller: Ustten alta siralama hiyerarsisi
const ROLE_DEFINITIONS = [
  // Yonetim & Ozel
  {
    key: 'founder',
    name: '👑 YASAN (Kurucu)',
    color: '#E6C068',
    hoist: true,
    permissions: [PermissionFlagsBits.Administrator],
  },
  {
    key: 'headmod',
    name: '🛡️ Baş Moderatör',
    color: '#E67E22',
    hoist: true,
    permissions: [
      PermissionFlagsBits.ManageGuild,
      PermissionFlagsBits.ManageRoles,
      PermissionFlagsBits.ManageChannels,
      PermissionFlagsBits.BanMembers,
      PermissionFlagsBits.KickMembers,
      PermissionFlagsBits.ManageMessages,
      PermissionFlagsBits.ModerateMembers,
      PermissionFlagsBits.MuteMembers,
      PermissionFlagsBits.MoveMembers,
      PermissionFlagsBits.ManageNicknames,
      PermissionFlagsBits.MentionEveryone,
    ],
  },
  {
    key: 'mod',
    name: '⚔️ Moderatör',
    color: '#2ECC71',
    hoist: true,
    permissions: [
      PermissionFlagsBits.ModerateMembers,
      PermissionFlagsBits.KickMembers,
      PermissionFlagsBits.ManageMessages,
      PermissionFlagsBits.MuteMembers,
      PermissionFlagsBits.MoveMembers,
      PermissionFlagsBits.ManageNicknames,
      PermissionFlagsBits.ManageThreads,
    ],
  },
  {
    key: 'guild_team',
    name: '🤝 Lonca / Ekip',
    color: '#3498DB',
    hoist: true,
    permissions: [
      PermissionFlagsBits.AttachFiles,
      PermissionFlagsBits.EmbedLinks,
      PermissionFlagsBits.Stream,
    ],
  },
  {
    key: 'vip',
    name: '💎 VIP / Destekçi',
    color: '#F1C40F',
    hoist: true,
    permissions: [
      PermissionFlagsBits.AttachFiles,
      PermissionFlagsBits.EmbedLinks,
      PermissionFlagsBits.ChangeNickname,
    ],
  },
  {
    key: 'creator',
    name: '🎥 İçerik Üreticisi',
    color: '#FF0055',
    hoist: true,
    permissions: [
      PermissionFlagsBits.AttachFiles,
      PermissionFlagsBits.EmbedLinks,
      PermissionFlagsBits.Stream,
    ],
  },
  {
    key: 'member',
    name: '🐍 YASAN Topluluğu',
    color: '#38BDF8',
    hoist: true,
    permissions: [],
  },
  {
    key: 'unregistered',
    name: '🔒 Kayıtsız',
    color: '#64748B',
    hoist: true,
    permissions: [],
  },
  {
    key: 'music_bot',
    name: '🤖 Müzik Botu',
    color: '#1DB954',
    hoist: false,
    permissions: [],
  },

  // Metin2 Karakter Siniflari
  { key: 'class_ninja', name: '🗡️ Ninja', color: '#00CEC9', hoist: false, permissions: [] },
  { key: 'class_warrior', name: '⚔️ Savaşçı', color: '#E74C3C', hoist: false, permissions: [] },
  { key: 'class_sura', name: '🔮 Sura', color: '#9B59B6', hoist: false, permissions: [] },
  { key: 'class_shaman', name: '🪭 Şaman', color: '#F39C12', hoist: false, permissions: [] },
  { key: 'class_lycan', name: '🐺 Lycan', color: '#7F8C8D', hoist: false, permissions: [] },

  // Metin2 Bayraklari
  { key: 'kingdom_jinno', name: '🔵 Jinno (Mavi)', color: '#2980B9', hoist: false, permissions: [] },
  { key: 'kingdom_shinsoo', name: '🔴 Shinsoo (Kırmızı)', color: '#C0392B', hoist: false, permissions: [] },
  { key: 'kingdom_chunjo', name: '🟡 Chunjo (Sarı)', color: '#F1C40F', hoist: false, permissions: [] },

  // Bildirim Rolleri
  { key: 'ping_video', name: '📺 Video & Shorts Bildirimi', color: '#FF2E4C', hoist: false, permissions: [] },
  { key: 'ping_reels', name: '📸 Instagram Reels Bildirimi', color: '#E1306C', hoist: false, permissions: [] },
  { key: 'ping_stream', name: '🔴 Yayın Bildirimi', color: '#9146FF', hoist: false, permissions: [] },
  { key: 'ping_giveaway', name: '🎁 Çekiliş & Etkinlik', color: '#E91E63', hoist: false, permissions: [] },
  { key: 'ping_boss', name: '🐉 Boss & Zindan Ekibi', color: '#00B894', hoist: false, permissions: [] },
];

// Coklu secilebilir bildirim butonlari
const PING_ROLE_BUTTONS = {
  yasan_ping_video: { roleName: '📺 Video & Shorts Bildirimi', label: 'YouTube / Shorts', emoji: '📺' },
  yasan_ping_reels: { roleName: '📸 Instagram Reels Bildirimi', label: 'Instagram Reels', emoji: '📸' },
  yasan_ping_stream: { roleName: '🔴 Yayın Bildirimi', label: 'Canlı Yayın', emoji: '🔴' },
  yasan_ping_giveaway: { roleName: '🎁 Çekiliş & Etkinlik', label: 'Çekiliş', emoji: '🎁' },
  yasan_ping_boss: { roleName: '🐉 Boss & Zindan Ekibi', label: 'Boss & Zindan', emoji: '🐉' },
};

// Tek secimli Metin2 Karakter Siniflari
const CLASS_ROLE_BUTTONS = {
  yasan_class_ninja: { roleName: '🗡️ Ninja', label: 'Ninja', emoji: '🗡️' },
  yasan_class_warrior: { roleName: '⚔️ Savaşçı', label: 'Savaşçı', emoji: '⚔️' },
  yasan_class_sura: { roleName: '🔮 Sura', label: 'Sura', emoji: '🔮' },
  yasan_class_shaman: { roleName: '🪭 Şaman', label: 'Şaman', emoji: '🪭' },
  yasan_class_lycan: { roleName: '🐺 Lycan', label: 'Lycan', emoji: '🐺' },
};

// Tek secimli Metin2 Bayraklari
const KINGDOM_ROLE_BUTTONS = {
  yasan_kingdom_jinno: { roleName: '🔵 Jinno (Mavi)', label: 'Jinno (Mavi)', emoji: '🔵' },
  yasan_kingdom_shinsoo: { roleName: '🔴 Shinsoo (Kırmızı)', label: 'Shinsoo (Kırmızı)', emoji: '🔴' },
  yasan_kingdom_chunjo: { roleName: '🟡 Chunjo (Sarı)', label: 'Chunjo (Sarı)', emoji: '🟡' },
};

// Ticket kategorileri
const TICKET_TYPES = {
  yasan_ticket_support: {
    label: 'Destek / Şikayet',
    prefix: 'destek',
    emoji: '🛠️',
    color: '#38BDF8',
    prompt:
      'Yaşadığın sorunu, kural ihlali şikayetini veya soruyu aşağıya detaylıca yazabilirsin (varsa ekran görüntüsü ekleyebilirsin).',
  },
  yasan_ticket_collab: {
    label: 'Video / İş Birliği',
    prefix: 'isbirligi',
    emoji: '🎥',
    color: '#E6C068',
    prompt:
      'YASAN MT2 ile video çekimi, +basma etkinliği, sponsorluk veya içerik üreticisi rolü için kanal linklerini ve detayları aşağıya bırakabilirsin.',
  },
  yasan_ticket_guild: {
    label: 'Lonca / Ekip Başvurusu',
    prefix: 'ekip',
    emoji: '🤝',
    color: '#2ECC71',
    prompt:
      'Metin2 TR sunucunu, oyun içi nickini, karakter sınıfını, seviyeni ve aktiflik saatlerini yazarak başvuru yapabilirsin!',
  },
};

const STAFF_ROLE_KEYWORDS = ['YASAN (Kurucu)', 'Baş Moderatör', 'Moderatör'];
const MEMBER_ROLE_NAME = '🐍 YASAN Topluluğu';
const UNREGISTERED_ROLE_NAME = '🔒 Kayıtsız';
const MUSIC_BOT_ROLE_NAME = '🤖 Müzik Botu';
const MUSIC_CHANNEL_NAME = '🎵・7/24 Müzik';
const JOIN_TO_CREATE_CHANNEL_NAME = '➕・Özel Oda Oluştur';

module.exports = {
  COLORS,
  ROLE_DEFINITIONS,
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
};
