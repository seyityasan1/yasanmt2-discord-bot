const {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  PermissionFlagsBits,
  MessageFlags,
} = require('discord.js');
const { parseGenericRssOrAtom } = require('../../feeds');
const { COLORS, MEMBER_ROLE_NAME, UNREGISTERED_ROLE_NAME } = require('../../config');

const M2_BOARDS = [
  { id: '910', key: 'bakim', label: 'Bakım & Sunucu', emoji: '🔧', color: COLORS.ORANGE },
  { id: '809', key: 'happyhour', label: 'Mutlu Saatler (EP)', emoji: '💎', color: COLORS.GOLD },
  { id: '764', key: 'market', label: 'Nesne Market', emoji: '🛒', color: COLORS.PINK },
  { id: '688', key: 'event', label: 'Oyun Eventleri', emoji: '🎉', color: COLORS.GREEN },
  { id: '24', key: 'duyuru', label: 'Oyun Duyuruları', emoji: '📢', color: COLORS.ICE },
];

async function fetchBoardItems(board) {
  const url = `https://board.tr.metin2.gameforge.com/index.php?board-feed/${board.id}/`;
  const res = await fetch(url, {
    signal: AbortSignal.timeout(10_000),
    headers: { 'User-Agent': 'YASAN-MT2-DiscordBot/1.0' },
  });
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    return [];
  }
  const xml = await res.text();
  return parseGenericRssOrAtom(xml).map((item) => ({ ...item, board }));
}

async function ensureNewsChannel(guild) {
  let ch = guild.channels.cache.find(
    (c) => c.type === ChannelType.GuildText && c.name.includes('metin2-resmi-haberler')
  );
  if (ch) return ch;

  const m2Cat = guild.channels.cache.find(
    (c) => c.type === ChannelType.GuildCategory && /met[iİ]n2/i.test(c.name)
  );
  const memberRole = guild.roles.cache.find((r) => r.name === MEMBER_ROLE_NAME);
  const unregRole = guild.roles.cache.find((r) => r.name === UNREGISTERED_ROLE_NAME);

  const overwrites = [
    {
      id: guild.roles.everyone.id,
      deny: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages],
    },
  ];
  if (unregRole) {
    overwrites.push({
      id: unregRole.id,
      deny: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages],
    });
  }
  if (memberRole) {
    overwrites.push({
      id: memberRole.id,
      allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AddReactions],
      deny: [PermissionFlagsBits.SendMessages],
    });
  }

  try {
    ch = await guild.channels.create({
      name: '📢・metin2-resmi-haberler',
      type: ChannelType.GuildText,
      parent: m2Cat ? m2Cat.id : undefined,
      topic: 'Metin2 TR resmi Bakım, Mutlu Saatler (%EP), Nesne Market ve Oyun Eventleri otomatik akışı.',
      permissionOverwrites: overwrites,
    });
    await ch.send({
      embeds: [
        new EmbedBuilder()
          .setColor(COLORS.GOLD)
          .setTitle('📢 Metin2 TR Resmi Haber & Etkinlik Takip Kanalı Aktif!')
          .setDescription(
            'Bu kanal **Gameforge Metin2 TR Resmi Forumu**nu 5 dakikada bir otomatik izler:\n' +
              '• 🔧 **Bakım & Sunucu Haberleri**\n' +
              '• 💎 **Mutlu Saatler (Happy Hour %EP)**\n' +
              '• 🛒 **Nesne Market Kampanyaları**\n' +
              '• 🎉 **Oyun Eventleri & Duyurular**\n\n' +
              '*Anlık son haberlere bakmak için herhangi bir kanalda `/metin2-haberler` yazabilirsin!*'
          )
          .setFooter({ text: 'YASAN BOT • Metin2 TR Resmi RSS Takipçisi' })
          .setTimestamp(),
      ],
    });
    console.log(`📢 #${ch.name} kanalı otomatik oluşturuldu (${guild.name}).`);
    return ch;
  } catch (err) {
    console.log(`⚠️ #metin2-resmi-haberler oluşturulamadı: ${err.message}`);
    return guild.channels.cache.find((c) => c.type === ChannelType.GuildText && c.name.includes('duyurular')) || null;
  }
}

async function pollMetin2Boards(ctx) {
  const { client, db } = ctx;
  const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM posted_m2_news').get();
  const isFirstSeed = !countRow || countRow.cnt === 0;
  const insertStmt = db.prepare(
    'INSERT OR IGNORE INTO posted_m2_news (guid, board_id, title, posted_at) VALUES (?, ?, ?, ?)'
  );
  const existsStmt = db.prepare('SELECT 1 FROM posted_m2_news WHERE guid = ?');

  let seededCount = 0;
  for (const board of M2_BOARDS) {
    let items = [];
    try {
      items = await fetchBoardItems(board);
    } catch {
      continue;
    }
    if (!items.length) continue;

    if (isFirstSeed) {
      for (const item of items) {
        const guid = `${board.id}:${item.id || item.link || item.title}`;
        insertStmt.run(guid, board.id, item.title || '', Date.now());
        seededCount++;
      }
      continue;
    }

    const unseen = items
      .filter((item) => {
        const guid = `${board.id}:${item.id || item.link || item.title}`;
        return !existsStmt.get(guid);
      })
      .reverse()
      .slice(-3); // Ani taşma engeli

    for (const item of unseen) {
      const guid = `${board.id}:${item.id || item.link || item.title}`;
      insertStmt.run(guid, board.id, item.title || '', Date.now());

      const desc = (item.description || '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 420);

      const embed = new EmbedBuilder()
        .setColor(board.color)
        .setAuthor({ name: `Metin2 TR Resmi Forum • ${board.label}` })
        .setTitle(`${board.emoji} ${(item.title || 'Yeni Metin2 TR Duyurusu').slice(0, 230)}`)
        .setDescription(desc || 'Detaylar için aşağıdaki resmi Metin2 TR forum linkine tıkla!')
        .setFooter({ text: 'YASAN MT2 • Resmi Gameforge TR Akışı' })
        .setTimestamp();
      if (item.link && item.link.startsWith('http')) embed.setURL(item.link);

      const components =
        item.link && item.link.startsWith('http')
          ? [
              new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                  .setLabel('Resmi Forumda Oku')
                  .setEmoji('🔗')
                  .setStyle(ButtonStyle.Link)
                  .setURL(item.link)
              ),
            ]
          : [];

      let anyPosted = false;
      for (const [, guild] of client.guilds.cache) {
        const ch = await ensureNewsChannel(guild);
        if (ch) {
          let content = '';
          if (board.key === 'happyhour') {
            const eventRole = guild.roles.cache.find((r) => r.name.includes('Çekiliş & Etkinlik'));
            content = eventRole
              ? `<@&${eventRole.id}> 💎 **METİN2 TR MUTLU SAATLER (%EP) KAMPANYASI BAŞLADI!**`
              : '💎 **METİN2 TR MUTLU SAATLER (%EP) KAMPANYASI BAŞLADI!**';
          }
          await ch.send({ content: content || undefined, embeds: [embed], components }).catch(() => {});
          anyPosted = true;
        }
      }
      if (anyPosted && typeof ctx.scheduleCloudBackup === 'function') {
        ctx.scheduleCloudBackup();
      }
      console.log(`📢 Metin2 TR Resmi [${board.label}] paylaşıldı: ${item.title}`);
    }
  }

  if (isFirstSeed && seededCount > 0) {
    console.log(`📢 Metin2 TR Resmi RSS başlatıldı (${seededCount} mevcut duyuru indekslendi, yenileri anlık düşecek).`);
  }
}

module.exports = {
  id: 'metin2-news',
  commands: [
    new SlashCommandBuilder()
      .setName('metin2-haberler')
      .setDescription('Metin2 TR resmi Bakım, Mutlu Saatler (%EP), Nesne Market & Event duyurularını göster')
      .addStringOption((opt) =>
        opt
          .setName('kategori')
          .setDescription('Hangi kategori? (Varsayılan: Bakım & Sunucu)')
          .setRequired(false)
          .addChoices(...M2_BOARDS.map((b) => ({ name: `${b.emoji} ${b.label}`, value: b.key })))
      ),
  ],

  async init(ctx) {
    for (const [, guild] of ctx.client.guilds.cache) {
      await ensureNewsChannel(guild);
    }
    ctx.scheduler.register('metin2-news-rss', 5 * 60 * 1000, () => pollMetin2Boards(ctx), {
      runImmediately: true,
    });
  },

  async onCommand(interaction) {
    const key = interaction.options.getString('kategori') || 'bakim';
    const board = M2_BOARDS.find((b) => b.key === key) || M2_BOARDS[0];
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const items = await fetchBoardItems(board);
    if (!items.length) {
      return interaction.editReply('⚠️ Metin2 TR resmi forum akışına şu an ulaşılamadı, birazdan tekrar dene.');
    }

    const lines = items.slice(0, 6).map((it, idx) => {
      const linkPart = it.link && it.link.startsWith('http') ? `[${it.title}](${it.link})` : `**${it.title}**`;
      return `**${idx + 1}.** ${linkPart}`;
    });

    const embed = new EmbedBuilder()
      .setColor(board.color)
      .setAuthor({ name: 'Metin2 TR Resmi Forum (Canlı)' })
      .setTitle(`${board.emoji} Son ${board.label} Duyuruları`)
      .setDescription(lines.join('\n\n'))
      .setFooter({ text: 'Kaynak: board.tr.metin2.gameforge.com • YASAN MT2' })
      .setTimestamp();

    return interaction.editReply({ embeds: [embed] });
  },
};
