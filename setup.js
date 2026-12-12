require('dotenv').config();
const fs = require('fs');
const path = require('path');
const {
  Client,
  GatewayIntentBits,
  ChannelType,
  PermissionFlagsBits,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  AttachmentBuilder,
  GuildDefaultMessageNotifications,
  GuildExplicitContentFilter,
  GuildVerificationLevel,
  AutoModerationRuleTriggerType,
  AutoModerationRuleEventType,
  AutoModerationActionType,
} = require('discord.js');

const {
  COLORS,
  ROLE_DEFINITIONS,
  PING_ROLE_BUTTONS,
  CLASS_ROLE_BUTTONS,
  KINGDOM_ROLE_BUTTONS,
  TICKET_TYPES,
  JOIN_TO_CREATE_CHANNEL_NAME,
} = require('./config');

const TOKEN = process.argv[2] || process.env.DISCORD_TOKEN;
const TARGET_GUILD_ID = process.argv[3] || process.env.GUILD_ID || '';

if (!TOKEN || TOKEN === 'BURAYA_BOT_TOKENINI_YAPISTIR') {
  console.error('❌ Lütfen .env dosyasına veya komut satırına geçerli bir Discord Bot Tokenı gir!');
  console.error('   Örnek: node setup.js "BOT_TOKENIN"');
  process.exit(1);
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds],
});

const builtGuilds = new Set();

function makeButtonsRow(mapObj, style) {
  const row = new ActionRowBuilder();
  for (const [customId, info] of Object.entries(mapObj)) {
    row.addComponents(
      new ButtonBuilder()
        .setCustomId(customId)
        .setLabel(info.label)
        .setEmoji(info.emoji)
        .setStyle(style)
    );
  }
  return row;
}

function safeUrl(val, fallback) {
  const s = (val || '').trim();
  if (s.startsWith('http://') || s.startsWith('https://')) return s;
  return fallback;
}

async function buildYasanMt2Server(guild) {
  if (builtGuilds.has(guild.id)) return;
  builtGuilds.add(guild.id);

  console.log(`\n🐍 YASAN MT2 sunucu kurulumu başlıyor: "${guild.name}" (${guild.id})...\n`);

  // 1. Mevcut kanalları temizle
  console.log('🧹 Mevcut kanallar temizleniyor...');
  await guild.channels.fetch();
  for (const [, channel] of guild.channels.cache) {
    try {
      await channel.delete('YASAN MT2 Otomatik Sunucu Kurulumu');
    } catch (err) {
      console.log(`  ⚠️ Kanal silinemedi (${channel.name}): ${err.message}`);
    }
  }

  // 2. Rolleri oluştur
  console.log('🎭 Metin2 TR & YASAN MT2 rolleri oluşturuluyor...');
  await guild.roles.fetch();
  const createdRoles = {};
  for (const r of ROLE_DEFINITIONS) {
    try {
      const existing = guild.roles.cache.find((role) => role.name === r.name);
      if (existing) {
        createdRoles[r.key] = existing;
      } else {
        const role = await guild.roles.create({
          name: r.name,
          color: r.color,
          hoist: r.hoist,
          permissions: r.permissions,
          mentionable: false,
          reason: 'YASAN MT2 Sunucu Kurulumu',
        });
        createdRoles[r.key] = role;
        console.log(`  ✅ Rol oluşturuldu: ${r.name}`);
      }
    } catch (err) {
      console.log(`  ⚠️ Rol oluşturulamadı (${r.name}): ${err.message}`);
    }
  }

  // Rol hiyerarşisini sırala
  console.log('📊 Rol hiyerarşisi düzenleniyor...');
  try {
    const botMember = await guild.members.fetchMe();
    let currentPos = botMember.roles.highest.position - 1;
    const rolePositions = [];
    for (const r of ROLE_DEFINITIONS) {
      const role = createdRoles[r.key];
      if (role && currentPos >= 1) {
        rolePositions.push({ role: role.id, position: currentPos });
        currentPos--;
      }
    }
    if (rolePositions.length > 0) {
      await guild.roles.setPositions(rolePositions);
      console.log('  ✅ Rol sırası hizalandı.');
    }
  } catch (err) {
    console.log(`  ⚠️ Rol sıralama uyarısı: ${err.message}`);
  }

  // Sunucu sahibine Kurucu + Ninja + Kayıtlı Topluluk rolünü otomatik ver
  try {
    const owner = await guild.members.fetch(guild.ownerId);
    const ownerRoles = [
      createdRoles.founder,
      createdRoles.class_ninja,
      createdRoles.member,
    ].filter(Boolean);
    if (ownerRoles.length > 0) {
      await owner.roles.add(ownerRoles);
      console.log(`  👑 Kurucu rolleri atandı: ${owner.user.tag}`);
    }
  } catch (err) {
    console.log(`  ⚠️ Kurucu rolü atama uyarısı: ${err.message}`);
  }

  const everyoneId = guild.roles.everyone.id;
  const memberRoleId = createdRoles.member?.id;
  const unregRoleId = createdRoles.unregistered?.id;
  const staffRoleIds = ['founder', 'headmod', 'mod']
    .map((k) => createdRoles[k]?.id)
    .filter(Boolean);

  // --- İZİN ŞABLONLARI (KAYIT KAPISI SİSTEMİ) ---

  // 1) Herkese açık salt-okunur (Kayıtsız + Kayıtlı herkes görebilir: Hoş Geldin, Kurallar, Linkler)
  const publicReadOnly = [
    {
      id: everyoneId,
      allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory],
      deny: [
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.AddReactions,
        PermissionFlagsBits.CreatePublicThreads,
        PermissionFlagsBits.CreatePrivateThreads,
      ],
    },
    ...staffRoleIds.map((id) => ({
      id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.AddReactions,
        PermissionFlagsBits.ManageMessages,
      ],
    })),
  ];

  // 2) Sadece Kayıtsızların ve Yetkililerin gördüğü #kayit-ol kanalı (Kayıt olunca otomatik gizlenir!)
  const registerGateOnly = [
    {
      id: everyoneId,
      allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory],
      deny: [
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.AddReactions,
        PermissionFlagsBits.CreatePublicThreads,
        PermissionFlagsBits.CreatePrivateThreads,
      ],
    },
    ...(memberRoleId
      ? [{ id: memberRoleId, deny: [PermissionFlagsBits.ViewChannel] }]
      : []),
    ...staffRoleIds.map((id) => ({
      id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ManageMessages,
      ],
    })),
  ];

  // 3) Sadece Kayıtlı Üyelerin görebildiği salt-okunur (Duyurular, Videolar, Reels, Rol Seçimi, Ticket Paneli)
  const memberReadOnly = (allowReactions = false) => [
    {
      id: everyoneId,
      deny: [PermissionFlagsBits.ViewChannel],
    },
    ...(unregRoleId ? [{ id: unregRoleId, deny: [PermissionFlagsBits.ViewChannel] }] : []),
    ...(memberRoleId
      ? [
          {
            id: memberRoleId,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.ReadMessageHistory,
              ...(allowReactions ? [PermissionFlagsBits.AddReactions] : []),
            ],
            deny: [
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.CreatePublicThreads,
              PermissionFlagsBits.CreatePrivateThreads,
              ...(!allowReactions ? [PermissionFlagsBits.AddReactions] : []),
            ],
          },
        ]
      : []),
    ...staffRoleIds.map((id) => ({
      id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.AddReactions,
        PermissionFlagsBits.ManageMessages,
      ],
    })),
  ];

  // 4) Sadece Kayıtlı Üyelerin yazıp sohbet edebildiği kanallar (Metin2 TR, Topluluk Sohbet)
  const memberChatAccess = [
    {
      id: everyoneId,
      deny: [PermissionFlagsBits.ViewChannel],
    },
    ...(unregRoleId ? [{ id: unregRoleId, deny: [PermissionFlagsBits.ViewChannel] }] : []),
    ...(memberRoleId
      ? [
          {
            id: memberRoleId,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.ReadMessageHistory,
              PermissionFlagsBits.AddReactions,
              PermissionFlagsBits.AttachFiles,
              PermissionFlagsBits.EmbedLinks,
              PermissionFlagsBits.UseExternalEmojis,
            ],
          },
        ]
      : []),
    ...staffRoleIds.map((id) => ({
      id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.ManageMessages,
      ],
    })),
  ];

  // 5) Sadece Kayıtlı Üyelerin girebildiği Sesli Odalar
  const memberVoiceAccess = [
    {
      id: everyoneId,
      deny: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect],
    },
    ...(unregRoleId
      ? [{ id: unregRoleId, deny: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect] }]
      : []),
    ...(memberRoleId
      ? [
          {
            id: memberRoleId,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.Connect,
              PermissionFlagsBits.Speak,
              PermissionFlagsBits.Stream,
              PermissionFlagsBits.UseVAD,
            ],
          },
        ]
      : []),
    ...staffRoleIds.map((id) => ({
      id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.Connect,
        PermissionFlagsBits.Speak,
        PermissionFlagsBits.MuteMembers,
        PermissionFlagsBits.MoveMembers,
      ],
    })),
  ];

  // 6) Sadece Yetkili (Yönetim)
  const staffOnlyOverwrites = [
    { id: everyoneId, deny: [PermissionFlagsBits.ViewChannel] },
    ...staffRoleIds.map((id) => ({
      id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.Connect,
        PermissionFlagsBits.Speak,
        PermissionFlagsBits.ManageMessages,
      ],
    })),
  ];

  // =========================================================================
  // 3. KATEGORİLER VE KANALLAR
  // =========================================================================

  // KATEGORİ 1: 🚪 ┃ KAYIT & GİRİŞ (Yeni gelenler ilk burayı görür!)
  console.log('📂 Kategori: 🚪 ┃ KAYIT & GİRİŞ...');
  const entryCat = await guild.channels.create({
    name: '🚪 ┃ KAYIT & GİRİŞ',
    type: ChannelType.GuildCategory,
    permissionOverwrites: publicReadOnly,
  });

  const welcomeCh = await guild.channels.create({
    name: '👋・hos-geldiniz',
    type: ChannelType.GuildText,
    parent: entryCat.id,
    topic: 'YASAN MT2 resmi Metin2 TR Discord sunucusuna hoş geldin!',
  });

  const rulesCh = await guild.channels.create({
    name: '📜・kurallar',
    type: ChannelType.GuildText,
    parent: entryCat.id,
    topic: 'YASAN MT2 Topluluk Kuralları ve Metin2 TR Güvenlik İlkeleri.',
  });

  const registerCh = await guild.channels.create({
    name: '✅・kayit-ol',
    type: ChannelType.GuildText,
    parent: entryCat.id,
    permissionOverwrites: registerGateOnly,
    topic: 'Aşağıdaki butona tıklayıp kayıt olarak tüm sohbet, Metin2 ve ses odalarının kilidini aç!',
  });

  const socialCh = await guild.channels.create({
    name: '🔗・hakkinda-ve-linkler',
    type: ChannelType.GuildText,
    parent: entryCat.id,
    topic: 'YASAN MT2 hakkında bilgiler ve resmi YouTube / Instagram (@yasanmt2) bağlantıları.',
  });

  // KATEGORİ 2: 📢 ┃ YASAN KANAL & DUYURULAR (Kayıtlı üyelere açılır!)
  console.log('📂 Kategori: 📢 ┃ YASAN KANAL & DUYURULAR...');
  const newsCat = await guild.channels.create({
    name: '📢 ┃ YASAN KANAL & DUYURULAR',
    type: ChannelType.GuildCategory,
    permissionOverwrites: memberReadOnly(true),
  });

  const annCh = await guild.channels.create({
    name: '📣・duyurular',
    type: ChannelType.GuildText,
    parent: newsCat.id,
    topic: 'YASAN MT2 resmi sunucu ve kanal duyuruları (/duyuru komutuyla paylaşılır).',
  });

  const ytCh = await guild.channels.create({
    name: '📺・youtube-ve-shorts',
    type: ChannelType.GuildText,
    parent: newsCat.id,
    topic: 'YASAN MT2 yeni YouTube videoları ve YouTube Shorts kesitleri burada otomatik paylaşılır!',
  });

  const igCh = await guild.channels.create({
    name: '📸・instagram-reels',
    type: ChannelType.GuildText,
    parent: newsCat.id,
    topic: '@yasanmt2 Instagram Reels ve video paylaşımları burada otomatik düşer!',
  });

  const streamCh = await guild.channels.create({
    name: '🔴・canli-yayinlar',
    type: ChannelType.GuildText,
    parent: newsCat.id,
    topic: 'Canlı yayınlar ve +basma gecesi bildirimleri (/yayin-ac komutuyla paylaşılır).',
  });

  const giveawayCh = await guild.channels.create({
    name: '🎁・cekilisler',
    type: ChannelType.GuildText,
    parent: newsCat.id,
    topic: 'EP, Won, item ve topluluk çekilişleri! (/cekilis-olustur ile başlatılır)',
  });

  const rolesCh = await guild.channels.create({
    name: '🎭・rol-secimi',
    type: ChannelType.GuildText,
    parent: newsCat.id,
    permissionOverwrites: memberReadOnly(false),
    topic: 'Video/Reels bildirimlerini, Metin2 karakter sınıfını ve bayrağını tek tıkla seç!',
  });

  // KATEGORİ 3: 🐍 ┃ METİN2 TR MERKEZİ
  console.log('📂 Kategori: 🐍 ┃ METİN2 TR MERKEZİ...');
  const mt2Cat = await guild.channels.create({
    name: '🐍 ┃ METİN2 TR MERKEZİ',
    type: ChannelType.GuildCategory,
    permissionOverwrites: memberChatAccess,
  });

  const upgradeCh = await guild.channels.create({
    name: '⚒️・arti-basma-ve-itemler',
    type: ChannelType.GuildText,
    parent: mt2Cat.id,
    topic: '+Basma anların, item efsunların ve "bu item nasıl?" yorumları!',
  });

  const alchemyCh = await guild.channels.create({
    name: '💎・simya-ve-efsun-yardim',
    type: ChannelType.GuildText,
    parent: mt2Cat.id,
    topic: 'Simya dizilimi, biyolog, karakter gelişimi ve efsun tavsiyeleri.',
  });

  const marketCh = await guild.channels.create({
    name: '💰・piyasa-ve-ticaret',
    type: ChannelType.GuildText,
    parent: mt2Cat.id,
    rateLimitPerUser: 10,
    topic: 'Oyun içi piyasa fiyat sorma ve güvenli Won/item takası (TL / hesap satışı yasaktır!).',
  });

  const bossCh = await guild.channels.create({
    name: '🐉・boss-ve-zindan-ekip',
    type: ChannelType.GuildText,
    parent: mt2Cat.id,
    topic: 'Hidra, Meley, Alastor, Balathor, Jotun, Zodyak ve zindan ekip arkadaşı bul!',
  });

  const ideasCh = await guild.channels.create({
    name: '💡・video-fikirleri',
    type: ChannelType.GuildText,
    parent: mt2Cat.id,
    rateLimitPerUser: 10,
    topic: 'YASAN için sonraki +basma, hasar testi veya seri fikirlerini buraya yaz!',
  });

  // KATEGORİ 4: 💬 ┃ TOPLULUK SOHBET
  console.log('📂 Kategori: 💬 ┃ TOPLULUK SOHBET...');
  const communityCat = await guild.channels.create({
    name: '💬 ┃ TOPLULUK SOHBET',
    type: ChannelType.GuildCategory,
    permissionOverwrites: memberChatAccess,
  });

  const generalCh = await guild.channels.create({
    name: '💬・genel-sohbet',
    type: ChannelType.GuildText,
    parent: communityCat.id,
    topic: 'YASAN MT2 topluluğunun ana sohbet kanalı. Keyifli sohbetler!',
  });

  await guild.channels.create({
    name: '📸・kesit-ve-ekran-goruntusu',
    type: ChannelType.GuildText,
    parent: communityCat.id,
    topic: 'Yüksek hasar rekorların, boss dropların ve oyun içi kesitlerin!',
  });

  await guild.channels.create({
    name: '😂・mizah-ve-caps',
    type: ChannelType.GuildText,
    parent: communityCat.id,
    topic: 'Metin2 mizahı, capsler ve eğlenceli paylaşımlar.',
  });

  await guild.channels.create({
    name: '🤖・bot-komut',
    type: ChannelType.GuildText,
    parent: communityCat.id,
    topic: 'Bot komutlarını burada kullanabilirsin.',
  });

  // KATEGORİ 5: 🎫 ┃ DESTEK & BAŞVURU
  console.log('📂 Kategori: 🎫 ┃ DESTEK & BAŞVURU...');
  const ticketCat = await guild.channels.create({
    name: '🎫 ┃ DESTEK & BAŞVURU',
    type: ChannelType.GuildCategory,
    permissionOverwrites: memberReadOnly(false),
  });

  const supportCh = await guild.channels.create({
    name: '🎫・destek-ve-iletisim',
    type: ChannelType.GuildText,
    parent: ticketCat.id,
    permissionOverwrites: memberReadOnly(false),
    topic: 'Yetkililere ulaşmak, iş birliği veya lonca başvurusu için özel talep aç.',
  });

  // KATEGORİ 6: 🔊 ┃ SESLİ ODALAR (Sadece Kayıtlı Üyeler!)
  console.log('📂 Kategori: 🔊 ┃ SESLİ ODALAR...');
  const voiceCat = await guild.channels.create({
    name: '🔊 ┃ SESLİ ODALAR',
    type: ChannelType.GuildCategory,
    permissionOverwrites: memberVoiceAccess,
  });

  await guild.channels.create({
    name: '🎵・7/24 Müzik',
    type: ChannelType.GuildVoice,
    parent: voiceCat.id,
    rtcRegion: 'rotterdam',
    permissionOverwrites: [
      {
        id: everyoneId,
        deny: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.Connect,
          PermissionFlagsBits.Speak,
          PermissionFlagsBits.Stream,
          PermissionFlagsBits.UseSoundboard,
          PermissionFlagsBits.UseExternalSounds,
        ],
      },
      {
        id: createdRoles.unregistered.id,
        deny: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak],
      },
      {
        id: createdRoles.member.id,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect],
        deny: [
          PermissionFlagsBits.Speak,
          PermissionFlagsBits.Stream,
          PermissionFlagsBits.UseSoundboard,
          PermissionFlagsBits.UseExternalSounds,
        ],
      },
      {
        id: createdRoles.headmod.id,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect],
        deny: [PermissionFlagsBits.Speak, PermissionFlagsBits.Stream],
      },
      {
        id: createdRoles.mod.id,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect],
        deny: [PermissionFlagsBits.Speak, PermissionFlagsBits.Stream],
      },
      {
        id: createdRoles.music_bot.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.Connect,
          PermissionFlagsBits.Speak,
          PermissionFlagsBits.PrioritySpeaker,
        ],
      },
      {
        id: client.user.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.Connect,
          PermissionFlagsBits.Speak,
          PermissionFlagsBits.PrioritySpeaker,
        ],
      },
    ],
  });
  await guild.channels.create({ name: '☕・Sohbet #1', type: ChannelType.GuildVoice, parent: voiceCat.id });
  await guild.channels.create({ name: '☕・Sohbet #2', type: ChannelType.GuildVoice, parent: voiceCat.id });
  await guild.channels.create({ name: '🐍・Farm & Zindan #1', type: ChannelType.GuildVoice, parent: voiceCat.id, userLimit: 8 });
  await guild.channels.create({ name: '🐉・Hidra / Meley Ekip', type: ChannelType.GuildVoice, parent: voiceCat.id, userLimit: 8 });
  await guild.channels.create({ name: '⚔️・Savaş / VS Odası', type: ChannelType.GuildVoice, parent: voiceCat.id });
  await guild.channels.create({ name: JOIN_TO_CREATE_CHANNEL_NAME, type: ChannelType.GuildVoice, parent: voiceCat.id });
  const afkCh = await guild.channels.create({ name: '💤・AFK', type: ChannelType.GuildVoice, parent: voiceCat.id });

  // KATEGORİ 7: 🔒 ┃ YÖNETİM
  console.log('📂 Kategori: 🔒 ┃ YÖNETİM...');
  const staffCat = await guild.channels.create({
    name: '🔒 ┃ YÖNETİM',
    type: ChannelType.GuildCategory,
    permissionOverwrites: staffOnlyOverwrites,
  });

  const staffChatCh = await guild.channels.create({
    name: '📋・yetkili-sohbet',
    type: ChannelType.GuildText,
    parent: staffCat.id,
    topic: 'YASAN MT2 yönetim ekibi koordinasyon kanalı.',
  });

  const logsCh = await guild.channels.create({
    name: '🚨・log-kayitlari',
    type: ChannelType.GuildText,
    parent: staffCat.id,
    topic: 'Kayıt logları, AutoMod uyarıları, ticket ve otomatik video paylaşım kayıtları.',
  });

  await guild.channels.create({ name: '🔊・Yönetim Odası', type: ChannelType.GuildVoice, parent: staffCat.id });

  // =========================================================================
  // 4. SUNUCU PROFİLİ, NİNJA İKONU VE TEMEL GÜVENLİK AYARLARI
  // =========================================================================
  console.log('⚙️ Sunucu adı, Ninja ikonu ve güvenlik ayarları uygulanıyor...');
  const iconPath = path.join(__dirname, 'assets', 'server-icon.jpg');
  const hasIcon = fs.existsSync(iconPath);
  try {
    const editPayload = {
      name: 'YASAN MT2 | Metin2 TR',
      afkChannel: afkCh.id,
      afkTimeout: 900,
      systemChannel: welcomeCh.id,
      defaultMessageNotifications: GuildDefaultMessageNotifications.OnlyMentions,
      explicitContentFilter: GuildExplicitContentFilter.AllMembers,
      verificationLevel: GuildVerificationLevel.Low,
    };
    if (hasIcon) {
      editPayload.icon = fs.readFileSync(iconPath);
    }
    await guild.edit(editPayload);
    console.log('  ✅ Sunucu profili ve Ninja ikonu ayarlandı!');
  } catch (err) {
    console.log(`  ⚠️ Sunucu profili güncelleme uyarısı: ${err.message}`);
  }

  // =========================================================================
  // 5. DISCORD NATIVE 7/24 AUTOMOD KORUMASI
  // =========================================================================
  console.log('🛡️ 7/24 Discord AutoMod korumaları kuruluyor...');
  try {
    const existingRules = await guild.autoModerationRules.fetch();
    for (const [, rule] of existingRules) {
      await rule.delete().catch(() => {});
    }

    const blockAndAlert = (msg) => [
      { type: AutoModerationActionType.BlockMessage, metadata: { customMessage: msg } },
      { type: AutoModerationActionType.SendAlertMessage, metadata: { channel: logsCh.id } },
    ];

    await guild.autoModerationRules.create({
      name: 'YASAN MT2 Reklam & Dolandırıcı Koruması',
      eventType: AutoModerationRuleEventType.MessageSend,
      triggerType: AutoModerationRuleTriggerType.Keyword,
      triggerMetadata: {
        keywordFilter: [
          '*discord.gg/*',
          '*discord.com/invite/*',
          '*discordapp.com/invite/*',
          '*free nitro*',
          '*bedava ep*',
          '*bedava yang*',
          '*hile indir*',
          '*bot satilik*',
          '*pvp server*',
        ],
      },
      actions: blockAndAlert(
        '🚫 YASAN MT2 sunucusunda izinsiz reklam, davet linki, hile veya şüpheli linkler yasaktır!'
      ),
      enabled: true,
      exemptRoles: staffRoleIds,
    });

    await guild.autoModerationRules.create({
      name: 'YASAN MT2 Toplu Etiket Koruması',
      eventType: AutoModerationRuleEventType.MessageSend,
      triggerType: AutoModerationRuleTriggerType.MentionSpam,
      triggerMetadata: { mentionTotalLimit: 5 },
      actions: blockAndAlert('🚫 Lütfen tek mesajda 5’ten fazla kişi veya rol etiketlemeyin!'),
      enabled: true,
      exemptRoles: staffRoleIds,
    });

    await guild.autoModerationRules.create({
      name: 'YASAN MT2 Spam Koruması',
      eventType: AutoModerationRuleEventType.MessageSend,
      triggerType: AutoModerationRuleTriggerType.Spam,
      actions: [
        { type: AutoModerationActionType.BlockMessage },
        { type: AutoModerationActionType.SendAlertMessage, metadata: { channel: logsCh.id } },
      ],
      enabled: true,
      exemptRoles: staffRoleIds,
    });
    console.log('  ✅ 3 AutoMod koruma kuralı aktif edildi!');
  } catch (err) {
    console.log(`  ⚠️ AutoMod uyarısı: ${err.message}`);
  }

  // =========================================================================
  // 6. ŞIK TÜRKÇE EMBEDLER, KAYIT KAPISI VE İNTERAKTİF BUTON PANELLERİ
  // =========================================================================
  console.log('📝 Hoş geldin, kurallar, kayıt kapısı, linkler ve buton panelleri gönderiliyor...');

  // --- #hos-geldiniz ---
  const welcomeFiles = hasIcon ? [new AttachmentBuilder(iconPath, { name: 'yasan-avatar.jpg' })] : [];
  const welcomeEmbed = new EmbedBuilder()
    .setColor(COLORS.GOLD)
    .setTitle('🐍 YASAN MT2 RESMİ DISCORD SUNUCUSUNA HOŞ GELDİN!')
    .setDescription(
      `Metin2 TR’de **+basma heyecanını**, **güncel item & simya gelişimini**, **Solo Hidra / zindan kesitlerini** ve topluluk sohbetlerini paylaştığımız resmi **YASAN MT2** sunucusundasın!\n\n` +
        `### 🚪 Tüm Odaları Nasıl Açarsın?\n` +
        `1️⃣ <#${rulesCh.id}> kanalından sunucu kurallarına hızlıca göz at.\n` +
        `2️⃣ <#${registerCh.id}> kanalına gidip **Kayıt Ol** butonuna tıkla.\n` +
        `3️⃣ Kayıt tamamlandığı anda **Duyurular, YouTube/Reels, Metin2 TR Merkezi, Sohbet ve Sesli Odalar** otomatik olarak açılır!\n\n` +
        `🔗 Resmi YouTube ve Instagram hesaplarımız için <#${socialCh.id}> kanalına göz atabilirsin.`
    )
    .setFooter({ text: 'YASAN MT2 • Metin2 TR Resmi Kanal & Topluluk Sunucusu' })
    .setTimestamp();
  if (hasIcon) welcomeEmbed.setThumbnail('attachment://yasan-avatar.jpg');
  await welcomeCh.send({ embeds: [welcomeEmbed], files: welcomeFiles });

  // --- #kurallar ---
  await rulesCh.send({
    embeds: [
      new EmbedBuilder()
        .setColor(COLORS.ORANGE)
        .setTitle('📜 YASAN MT2 TOPLULUK KURALLARI')
        .setDescription(
          `Sunucumuzda kaliteli, güvenli ve saygılı bir Metin2 TR ortamı korumak için herkesin aşağıdaki kurallara uyması zorunludur:\n\n` +
            `**1. Saygı ve Seviye**\n` +
            `Küfür, hakaret, kışkırtma, ailevi/dini/milli değerlere saldırı ve toksik davranışlar yasaktır.\n\n` +
            `**2. TL Ticareti, Hesap Satışı ve Dolandırıcılık Yasaktır**\n` +
            `Gerçek para (TL/IBAN) ile Won, item veya hesap satışı/alımı yapmak ve dolandırıcılık girişimleri **anında kalıcı ban** sebebidir. <#${marketCh.id}> yalnızca oyun içi piyasa ve güvenli Won/item takası içindir.\n\n` +
            `**3. Reklam & DM Reklamı Yasaktır**\n` +
            `İzinsiz Discord davet linki, PvP server reklamı, kanal reklamı ve üyelere özelden (DM) reklam atmak yasaktır.\n\n` +
            `**4. Hile & Oyun Kurallarına Aykırı İçerik Yasaktır**\n` +
            `Metin2 TR kurallarına aykırı bot/hile paylaşımı veya yönlendirmesi yapılamaz.\n\n` +
            `**5. Doğru Kanal Kullanımı**\n` +
            `+Basma & itemler için <#${upgradeCh.id}>, simya/efsun yardımı için <#${alchemyCh.id}>, boss ekibi için <#${bossCh.id}>, sohbet için <#${generalCh.id}> kanalını kullanın.\n\n` +
            `**6. Spam, Flood ve Ses Rahatsızlığı**\n` +
            `Spam mesaj, gereksiz CAPS, yetkilileri gereksiz etiketlemek ve sesli odalarda troll/yüksek ses yapmak yasaktır.`
        )
        .setFooter({ text: 'YASAN MT2 Yönetim • Kayıt olan tüm üyeler kuralları kabul etmiş sayılır.' }),
    ],
  });

  // --- #kayit-ol (Kayıt Kapısı Paneli) ---
  const registerRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('yasan_register_modal')
      .setLabel('Metin2 Nicki ile Kayıt Ol')
      .setEmoji('⚔️')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId('yasan_register_quick')
      .setLabel('Hızlı Kayıt Ol (İzleyici)')
      .setEmoji('⚡')
      .setStyle(ButtonStyle.Primary)
  );

  await registerCh.send({
    embeds: [
      new EmbedBuilder()
        .setColor(COLORS.GREEN)
        .setTitle('✅ YASAN MT2 SUNUCU KAYIT PANELİ')
        .setDescription(
          `Sunucumuzdaki tüm **Metin2 TR, +Basma, Simya, YouTube/Reels, Sohbet ve Sesli Odaları** görebilmek için aşağıdan kayıt olman gerekiyor!\n\n` +
            `⚔️ **Metin2 Nicki ile Kayıt Ol:** Oyun içi nickini ve sunucunu yazarak kayıt ol *(sunucu adın temiz biçimde güncellenir)*.\n` +
            `⚡ **Hızlı Kayıt Ol (İzleyici):** Sadece takipçi/izleyici olarak katılıyorsan tek tıkla anında kayıt ol!\n\n` +
            `*Kayıt olduğunda \`🔒 Kayıtsız\` rolün kalkar, \`🐍 YASAN Topluluğu\` rolün verilir ve tüm odalar anında açılır.*`
        )
        .setFooter({ text: 'Kayıt olarak #kurallar kanalındaki kuralları kabul etmiş olursun.' }),
    ],
    components: [registerRow],
  });

  // --- #hakkinda-ve-linkler (Açıklama + Tıklanabilir Link Butonları!) ---
  const ytUrl = safeUrl(process.env.YOUTUBE_URL, 'https://youtube.com/@yasanmt2');
  const igUrl = safeUrl(process.env.INSTAGRAM_URL, 'https://instagram.com/yasanmt2');
  const twUrl = safeUrl(process.env.TWITCH_URL, '');
  const ttUrl = safeUrl(process.env.TIKTOK_URL, '');

  const linkRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setLabel('YouTube Kanalı').setEmoji('📺').setStyle(ButtonStyle.Link).setURL(ytUrl),
    new ButtonBuilder().setLabel('Instagram (@yasanmt2)').setEmoji('📸').setStyle(ButtonStyle.Link).setURL(igUrl)
  );
  if (twUrl) {
    linkRow.addComponents(
      new ButtonBuilder().setLabel('Twitch').setEmoji('🟣').setStyle(ButtonStyle.Link).setURL(twUrl)
    );
  }
  if (ttUrl) {
    linkRow.addComponents(
      new ButtonBuilder().setLabel('TikTok').setEmoji('🎵').setStyle(ButtonStyle.Link).setURL(ttUrl)
    );
  }

  const aboutFiles = hasIcon ? [new AttachmentBuilder(iconPath, { name: 'yasan-brand.jpg' })] : [];
  const aboutEmbed = new EmbedBuilder()
    .setColor(COLORS.GOLD)
    .setTitle('🐍 YASAN MT2 HAKKINDA & RESMİ LİNKLER')
    .setDescription(
      `**YASAN MT2**, Metin2 TR Şampiyon Ninja serüvenini düzenli **YouTube Shorts, uzun videolar ve Instagram Reels** kesitleriyle paylaştığımız resmi topluluk kanalıdır.\n\n` +
        `### 🔥 Bu Sunucuda Neler Var?\n` +
        `📺 **Anlık Video & Reels Bildirimleri:** Yeni Shorts, uzun video veya Reels yüklendiğinde anında bildirim al.\n` +
        `⚒️ **+Basma & İtem Sohbetleri:** Yılan set, simya, efsun ve piyasa hakkında fikir alışverişi yap.\n` +
        `🐉 **Hidra / Meley / Zindan Ekipleri:** Sesli odalarda ekip kur, boss dön, beraber geliş!\n` +
        `🎁 **Topluluk Çekilişleri & Yayınlar:** Etkinliklerden ilk sen haberdar ol.\n\n` +
        `👇 **Aşağıdaki butonlardan resmi hesaplarımızı hemen takip edebilirsin:**`
    )
    .setFooter({ text: 'YASAN MT2 • Resmi Sosyal Medya & Topluluk Merkezi' });
  if (hasIcon) aboutEmbed.setThumbnail('attachment://yasan-brand.jpg');
  await socialCh.send({ embeds: [aboutEmbed], components: [linkRow], files: aboutFiles });

  // --- #rol-secimi (3 İnteraktif Panel) ---
  await rolesCh.send({
    embeds: [
      new EmbedBuilder()
        .setColor(COLORS.GOLD)
        .setTitle('🔔 VİDEO, REELS & ETKİNLİK BİLDİRİM ROLLERİ')
        .setDescription(
          `Yeni içerik paylaşıldığında sadece istediğin bildirimleri almak için aşağıdaki butonlara tıkla:\n\n` +
            `📺 **YouTube / Shorts** — Yeni YouTube videosu & Shorts yüklendiğinde bildirim al.\n` +
            `📸 **Instagram Reels** — \`@yasanmt2\` yeni Reels/video paylaştığında bildirim al.\n` +
            `🔴 **Canlı Yayın** — Yayın ve +basma geceleri başladığında bildirim al.\n` +
            `🎁 **Çekiliş** — EP, Won ve topluluk çekilişlerini kaçırma.\n` +
            `🐉 **Boss & Zindan** — Hidra, Meley ve zindan ekip çağrılarını al.`
        )
        .setFooter({ text: 'Tekrar tıklayarak istediğin rolü kaldırabilirsin.' }),
    ],
    components: [makeButtonsRow(PING_ROLE_BUTTONS, ButtonStyle.Primary)],
  });

  await rolesCh.send({
    embeds: [
      new EmbedBuilder()
        .setColor(COLORS.ICE)
        .setTitle('⚔️ METİN2 KARAKTER SINIFINI SEÇ')
        .setDescription('Ana karakter sınıfını seçerek profilinde göster! *(Başka sınıfa tıklayınca eskisi otomatik kalkar.)*'),
    ],
    components: [makeButtonsRow(CLASS_ROLE_BUTTONS, ButtonStyle.Secondary)],
  });

  await rolesCh.send({
    embeds: [
      new EmbedBuilder()
        .setColor(COLORS.DARK_GOLD)
        .setTitle('🚩 İMPARATORLUK (BAYRAK) SEÇİMİ')
        .setDescription('Oynadığın bayrağı seç, aynı bayraktaki oyuncularla kolayca ekip kur!'),
    ],
    components: [makeButtonsRow(KINGDOM_ROLE_BUTTONS, ButtonStyle.Secondary)],
  });

  // --- #duyurular ---
  await annCh.send({
    embeds: [
      new EmbedBuilder()
        .setColor(COLORS.GOLD)
        .setTitle('🐍 YASAN MT2 Resmi Discord Sunucusu Açıldı!')
        .setDescription(
          `Aramıza hoş geldin! Yeni YouTube videoları ve Shorts için <#${ytCh.id}>, Instagram Reels kesitleri için <#${igCh.id}> kanalını takip edebilirsin.\n\n` +
            `🔔 Bildirim kaçırmamak için <#${rolesCh.id}> kanalından rollerini almayı unutma!`
        )
        .setFooter({ text: 'YASAN MT2' })
        .setTimestamp(),
    ],
  });

  // --- #cekilisler ---
  await giveawayCh.send({
    embeds: [
      new EmbedBuilder()
        .setColor(COLORS.PINK)
        .setTitle('🎁 YASAN MT2 ÇEKİLİŞ & ETKİNLİK ALANI')
        .setDescription(
          `EP, Won, item ve sürpriz topluluk çekilişleri burada yayınlanır!\n\n` +
            `🎉 Yeni bir çekiliş açıldığında altındaki **Çekilişe Katıl** butonuna tek tıkla basarak katılabilirsin.\n` +
            `🔔 Çekilişleri kaçırmamak için <#${rolesCh.id}> kanalından **🎁 Çekiliş** bildirim rolünü almayı unutma!`
        )
        .setFooter({ text: 'YASAN MT2 • Adil & Otomatik Çekiliş Sistemi' }),
    ],
  });

  // --- #arti-basma-ve-itemler & #piyasa-ve-ticaret ---
  await upgradeCh.send({
    embeds: [
      new EmbedBuilder()
        .setColor(COLORS.ICE)
        .setTitle('⚒️ +BASMA & İTEM PAYLAŞIM ALANI')
        .setDescription(
          `Bastığın itemleri, yeni efsunlarını veya **“Bu item nasıl olmuş?”** dediğin ekipmanları ekran görüntüsüyle burada paylaşabilirsin! 🐍🔥`
        ),
    ],
  });

  await marketCh.send({
    embeds: [
      new EmbedBuilder()
        .setColor(COLORS.RED)
        .setTitle('⚠️ GÜVENLİ PİYASA & TİCARET KURALLARI')
        .setDescription(
          `• Bu kanal **sadece oyun içi piyasa fiyat sorma ve Won/item takası** içindir.\n` +
            `• **Gerçek para (TL/IBAN) veya hesap alım-satımı kesinlikle yasaktır.**\n` +
            `• Ticaretlerinizi her zaman dikkatli ve oyun içi güvenli ticaret penceresinden yapın.`
        ),
    ],
  });

  // --- #destek-ve-iletisim (Ticket Paneli) ---
  const ticketRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('yasan_ticket_support')
      .setLabel(TICKET_TYPES.yasan_ticket_support.label)
      .setEmoji(TICKET_TYPES.yasan_ticket_support.emoji)
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('yasan_ticket_collab')
      .setLabel(TICKET_TYPES.yasan_ticket_collab.label)
      .setEmoji(TICKET_TYPES.yasan_ticket_collab.emoji)
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('yasan_ticket_guild')
      .setLabel(TICKET_TYPES.yasan_ticket_guild.label)
      .setEmoji(TICKET_TYPES.yasan_ticket_guild.emoji)
      .setStyle(ButtonStyle.Success)
  );

  await supportCh.send({
    embeds: [
      new EmbedBuilder()
        .setColor(COLORS.GOLD)
        .setTitle('🎫 YASAN MT2 DESTEK & İLETİŞİM MERKEZİ')
        .setDescription(
          `Yetkililere veya doğrudan **YASAN**’a ulaşmak için ihtiyacına uygun butona tıkla — sana özel gizli kanal açılır:\n\n` +
            `🛠️ **Destek / Şikayet:** Kural ihlali, dolandırıcı bildirimi veya sunucu desteği.\n` +
            `🎥 **Video / İş Birliği:** Ortak video, sponsorluk veya İçerik Üreticisi rol başvurusu.\n` +
            `🤝 **Lonca / Ekip Başvurusu:** Oyun içi lonca/ekip katılım başvurusu.`
        )
        .setFooter({ text: 'Aşağıdaki butonlardan birine tıklayarak özel talep açabilirsin.' }),
    ],
    components: [ticketRow],
  });

  // --- #yetkili-sohbet kurulum özeti ---
  await staffChatCh.send({
    embeds: [
      new EmbedBuilder()
        .setColor(COLORS.GREEN)
        .setTitle('✅ YASAN MT2 Tam Kurulum Tamamlandı!')
        .setDescription(
          `**Aktif Özellikler:**\n` +
            `• 🚪 **Kayıt Kapısı:** Yeni gelenler sadece \`🚪 KAYIT & GİRİŞ\` kategorisini görür; <#${registerCh.id}> üzerinden kayıt olunca tüm odalar açılır.\n` +
            `• 📺 **Otomatik YouTube & Shorts:** <#${ytCh.id}> kanalına otomatik düşer.\n` +
            `• 📸 **Otomatik Instagram Reels:** <#${igCh.id}> kanalına otomatik düşer.\n` +
            `• 📣 **Slash Komutları:** \`/duyuru\`, \`/yayin-ac\`, \`/video-paylas\`, \`/reels-paylas\`, \`/son-videoyu-paylas\`, \`/kayit-et\`\n` +
            `• 🛡️ **7/24 AutoMod**, **Rol Butonları**, **Ticket** ve **Özel Ses Odaları** hazır!\n\n` +
            `👉 Şimdi **\`2-botu-baslat.bat\`** dosyasını çalıştırarak canlı botu aktif et!`
        )
        .setTimestamp(),
    ],
  });

  console.log(`\n🎉 BAŞARILI! "${guild.name}" sunucusu Kayıt Kapılı YASAN MT2 topluluk sunucusu olarak kuruldu!`);
  console.log('👉 Şimdi canlı botu başlatmak için "2-botu-baslat.bat" dosyasını açabilirsin.\n');
  setTimeout(() => process.exit(0), 2500);
}

client.once('clientReady', async () => {
  console.log(`\n🤖 Bot giriş yaptı: ${client.user.tag}`);
  const inviteUrl = `https://discord.com/oauth2/authorize?client_id=${client.user.id}&permissions=8&scope=bot%20applications.commands`;
  console.log(`🔗 Bot Davet Linki: ${inviteUrl}\n`);

  if (TARGET_GUILD_ID) {
    const target = client.guilds.cache.get(TARGET_GUILD_ID);
    if (target) {
      await buildYasanMt2Server(target);
      return;
    }
    console.log(`⏳ Bot henüz belirtilen sunucuda (${TARGET_GUILD_ID}) değil. Davet linki açılıyor...`);
    require('child_process').exec(`start "" "${inviteUrl}"`);
    return;
  }

  if (client.guilds.cache.size === 1) {
    await buildYasanMt2Server(client.guilds.cache.first());
  } else if (client.guilds.cache.size > 1) {
    console.log('⚠️ Bot birden fazla sunucuda! Yanlış sunucuyu silmemek için kurulum durduruldu.');
    console.log('   Kurmak istediğin sunucunun ID’sini .env dosyasına GUILD_ID=... olarak yaz:\n');
    for (const [id, g] of client.guilds.cache) {
      console.log(`   - ${g.name}  ==>  ID: ${id}`);
    }
    process.exit(1);
  } else {
    console.log('⏳ Botu kurmak istediğin Discord sunucusuna eklemen bekleniyor (davet linki açılıyor)...');
    require('child_process').exec(`start "" "${inviteUrl}"`);
  }
});

client.on('guildCreate', async (guild) => {
  if (TARGET_GUILD_ID && guild.id !== TARGET_GUILD_ID) return;
  await buildYasanMt2Server(guild);
});

client.login(TOKEN).catch((err) => {
  console.error('❌ Bot giriş yapamadı! Tokenı kontrol et:', err.message);
  process.exit(1);
});
