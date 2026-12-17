const {
  SlashCommandBuilder,
  ChannelType,
  PermissionFlagsBits,
  AttachmentBuilder,
  EmbedBuilder,
  MessageFlags,
} = require('discord.js');
const { COLORS } = require('../../config');
const { getKv, setKv } = require('../core/db');
const { generateWelcomeCard } = require('../core/welcomeCard');

// Discord ses kanalı isim güncelleme limiti: 10 dk'da max 2 istek -> 6 dk güvenli bekleme!
const RENAME_COOLDOWN_MS = 6 * 60 * 1000;
const lastRenameAt = new Map(); // channelId -> timestamp
let cachedTwitchLive = false;

async function safeRenameChannel(ch, targetName, force = false) {
  if (!ch || ch.name === targetName) return false;
  const now = Date.now();
  const prev = lastRenameAt.get(ch.id) || 0;
  if (!force && now - prev < RENAME_COOLDOWN_MS) return false;
  try {
    await ch.setName(targetName, 'YASAN MT2 Canlı Sunucu Sayacı');
    lastRenameAt.set(ch.id, now);
    return true;
  } catch (err) {
    console.log(`⚠️ Sayaç kanal adı güncellenemedi (${targetName}): ${err.message}`);
    return false;
  }
}

async function ensureStatsChannels(guild) {
  const key = `stats_channels:${guild.id}`;
  const saved = getKv(key, {}) || {};

  const lockedOverwrites = [
    {
      id: guild.roles.everyone.id,
      allow: [PermissionFlagsBits.ViewChannel],
      deny: [PermissionFlagsBits.Connect, PermissionFlagsBits.Speak],
    },
  ];

  // 1) Kategori (en üstte position 0)
  let cat =
    (saved.categoryId && guild.channels.cache.get(saved.categoryId)) ||
    guild.channels.cache.find((c) => c.type === ChannelType.GuildCategory && /sunucu durumu|istatistik/i.test(c.name));

  if (!cat) {
    try {
      cat = await guild.channels.create({
        name: '📊 ┃ SUNUCU DURUMU',
        type: ChannelType.GuildCategory,
        position: 0,
        permissionOverwrites: lockedOverwrites,
      });
    } catch (err) {
      console.log(`⚠️ Sayaç kategorisi oluşturulamadı (${guild.name}): ${err.message}`);
      return null;
    }
  }

  // 2) Üye Sayacı
  const memberName = `👥・Toplam Üye: ${guild.memberCount}`;
  let memberCh =
    (saved.memberChId && guild.channels.cache.get(saved.memberChId)) ||
    guild.channels.cache.find((c) => c.type === ChannelType.GuildVoice && /Toplam Üye|Üye:/i.test(c.name));

  if (!memberCh) {
    try {
      memberCh = await guild.channels.create({
        name: memberName,
        type: ChannelType.GuildVoice,
        parent: cat.id,
        permissionOverwrites: lockedOverwrites,
      });
    } catch (err) {
      console.log(`⚠️ Üye sayacı oluşturulamadı (${guild.name}): ${err.message}`);
    }
  }

  // 3) Twitch Canlı Durum Sayacı
  const twitchName = cachedTwitchLive ? '🟣・Twitch: CANLI!' : '⚫・Twitch: Çevrimdışı';
  let twitchCh =
    (saved.twitchChId && guild.channels.cache.get(saved.twitchChId)) ||
    guild.channels.cache.find((c) => c.type === ChannelType.GuildVoice && /Twitch:/i.test(c.name));

  if (!twitchCh) {
    try {
      twitchCh = await guild.channels.create({
        name: twitchName,
        type: ChannelType.GuildVoice,
        parent: cat.id,
        permissionOverwrites: lockedOverwrites,
      });
    } catch (err) {
      console.log(`⚠️ Twitch sayacı oluşturulamadı (${guild.name}): ${err.message}`);
    }
  }

  const nextSaved = {
    categoryId: cat?.id || '',
    memberChId: memberCh?.id || '',
    twitchChId: twitchCh?.id || '',
  };
  if (
    nextSaved.categoryId !== saved.categoryId ||
    nextSaved.memberChId !== saved.memberChId ||
    nextSaved.twitchChId !== saved.twitchChId
  ) {
    setKv(key, nextSaved);
  }
  return { cat, memberCh, twitchCh };
}

async function syncAllGuildCounters(client, { force = false } = {}) {
  let updated = 0;
  for (const [, guild] of client.guilds.cache) {
    const chs = await ensureStatsChannels(guild);
    if (!chs) continue;
    if (chs.memberCh) {
      if (await safeRenameChannel(chs.memberCh, `👥・Toplam Üye: ${guild.memberCount}`, force)) updated++;
    }
    if (chs.twitchCh) {
      const twName = cachedTwitchLive ? '🟣・Twitch: CANLI!' : '⚫・Twitch: Çevrimdışı';
      if (await safeRenameChannel(chs.twitchCh, twName, force)) updated++;
    }
  }
  return updated;
}

async function updateTwitchCounter(client, isLive) {
  const next = Boolean(isLive);
  const changed = next !== cachedTwitchLive;
  cachedTwitchLive = next;
  if (!client || !client.isReady()) return;
  if (!changed) return;
  await syncAllGuildCounters(client, { force: false });
}

module.exports = {
  id: 'server-stats',
  updateTwitchCounter,
  syncAllGuildCounters,
  commands: [
    new SlashCommandBuilder()
      .setName('sayac-guncelle')
      .setDescription('📊 Üstteki canlı Üye & Twitch sayaç kanallarını hemen kontrol et/güncelle (Yetkili)')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels),

    new SlashCommandBuilder()
      .setName('hosgeldin-test')
      .setDescription('🖼️ Yeni YASAN MT2 görsel hoş geldin kartını hemen test et (Yetkili)')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),
  ],

  async init(ctx) {
    await syncAllGuildCounters(ctx.client, { force: false });
    ctx.scheduler.register(
      'server-stats-sync',
      10 * 60 * 1000,
      () => syncAllGuildCounters(ctx.client, { force: false }),
      { runImmediately: false }
    );
  },

  async onMemberAdd(member, ctx) {
    if (member.user?.bot) return;
    await syncAllGuildCounters(ctx.client, { force: false });
  },

  async onCommand(interaction, ctx) {
    const cmd = interaction.commandName;

    if (cmd === 'sayac-guncelle') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const count = await syncAllGuildCounters(ctx.client, { force: true });
      ctx.scheduleCloudBackup();
      return interaction.editReply(
        `✅ Canlı sunucu sayaçları kontrol edildi! (${count > 0 ? `${count} sayaç güncellendi` : 'tüm sayaçlar zaten güncel'})`
      );
    }

    if (cmd === 'hosgeldin-test') {
      await interaction.deferReply();
      const member = interaction.member;
      const guild = interaction.guild;
      const pngBuf = await generateWelcomeCard({
        username: member.displayName || interaction.user.username,
        avatarUrl: interaction.user.displayAvatarURL({ extension: 'png', size: 256 }),
        memberCount: guild.memberCount,
      });
      const file = new AttachmentBuilder(pngBuf, { name: 'yasan-hosgeldin.png' });
      const embed = new EmbedBuilder()
        .setColor(COLORS.GOLD)
        .setDescription(
          `🐍 **YASAN MT2** sunucusuna hoş geldin <@${interaction.user.id}>!\n` +
            `*(Bu özel görsel kart yeni üye katıldığında otomatik olarak \`#hos-geldiniz\` kanalına atılır!)*`
        )
        .setImage('attachment://yasan-hosgeldin.png')
        .setFooter({ text: `Sunucumuzda ${guild.memberCount}. üyesin!` })
        .setTimestamp();
      return interaction.editReply({ embeds: [embed], files: [file] });
    }
  },
};
