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
const { COLORS } = require('../../config');
const { isValidHttpUrl } = require('../core/guards');
const { addWon, addXp } = require('../core/profiles');

module.exports = {
  id: 'clip-submit',
  buttonPrefixes: ['clip_'],
  commands: [
    new SlashCommandBuilder()
      .setName('klip-gonder')
      .setDescription('🎬 Epik +Basma, Boss Hasarı veya Komik Metin2 kesitini YASAN Shorts/Reels için gönder!')
      .addStringOption((opt) =>
        opt
          .setName('kategori')
          .setDescription('Kesit türü')
          .setRequired(true)
          .addChoices(
            { name: '⚒️ +Basma Anı', value: 'basma' },
            { name: '🐉 Boss / Hasar Şov', value: 'boss' },
            { name: '😂 Komik / Fail Anı', value: 'komik' },
            { name: '💡 Video Fikri / Kesit', value: 'fikir' }
          )
      )
      .addStringOption((opt) => opt.setName('baslik').setDescription('Kısa başlık / açıklama').setRequired(true))
      .addStringOption((opt) => opt.setName('link').setDescription('Video, Shorts, Reels veya ekran görüntüsü linki').setRequired(true)),
  ],

  async onCommand(interaction, ctx) {
    const category = interaction.options.getString('kategori', true);
    const title = interaction.options.getString('baslik', true).slice(0, 180);
    const link = interaction.options.getString('link', true).trim();

    if (!isValidHttpUrl(link)) {
      return interaction.reply({ content: '❌ Geçerli bir `https://...` linki gir!', flags: MessageFlags.Ephemeral });
    }

    const res = ctx.db
      .prepare('INSERT INTO clip_submissions (guild_id, user_id, category, title, link, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(interaction.guild.id, interaction.user.id, category, title, link, 'pending', Date.now());
    const clipId = res.lastInsertRowid;

    const staffCh =
      interaction.guild.channels.cache.find((c) => c.type === ChannelType.GuildText && c.name.includes('yetkili-sohbet')) ||
      interaction.guild.channels.cache.find((c) => c.type === ChannelType.GuildText && c.name.includes('log-kayitlari'));

    if (staffCh) {
      const embed = new EmbedBuilder()
        .setColor(COLORS.PINK)
        .setAuthor({ name: `Yeni İzleyici Klip Başvurusu #${clipId}` })
        .setTitle(`🎬 ${title}`)
        .setDescription(`**Gönderen:** <@${interaction.user.id}>\n**Kategori:** \`${category}\`\n**Link:** ${link}`)
        .setTimestamp();
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`clip_pub:${clipId}`).setLabel('Onayla & Kesitlerde Paylaş (+150W)').setEmoji('✅').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`clip_arch:${clipId}`).setLabel('Video Arşivine Al (+150W)').setEmoji('🎬').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`clip_rej:${clipId}`).setLabel('Reddet').setEmoji('❌').setStyle(ButtonStyle.Danger)
      );
      await staffCh.send({ embeds: [embed], components: [row] }).catch(() => {});
    }

    return interaction.reply({
      content: '✅ Klip / kesit gönderin YASAN ekibine iletildi! Onaylanınca **+150 Won** kazanacaksın. 🎬',
      flags: MessageFlags.Ephemeral,
    });
  },

  async onButton(interaction, ctx) {
    if (!interaction.member.permissions.has(PermissionFlagsBits.ManageMessages)) {
      return interaction.reply({ content: '❌ Sadece yetkililer onaylayabilir.', flags: MessageFlags.Ephemeral });
    }
    const [action, idStr] = interaction.customId.split(':');
    const clipId = Number(idStr);
    const clip = ctx.db.prepare('SELECT * FROM clip_submissions WHERE id = ?').get(clipId);
    if (!clip) return interaction.reply({ content: '⚠️ Klip kaydı bulunamadı.', flags: MessageFlags.Ephemeral });

    if (action === 'clip_rej') {
      ctx.db.prepare('UPDATE clip_submissions SET status = ? WHERE id = ?').run('rejected', clipId);
      return interaction.update({ content: `❌ Klip **#${clipId}** reddedildi (<@${interaction.user.id}>).`, components: [] });
    }

    ctx.db.prepare('UPDATE clip_submissions SET status = ? WHERE id = ?').run(action === 'clip_pub' ? 'published' : 'archived', clipId);
    addWon(interaction.guild.id, clip.user_id, 150);
    addXp(interaction.guild.id, clip.user_id, 50);

    if (action === 'clip_pub') {
      const clipsCh = interaction.guild.channels.cache.find(
        (c) => c.type === ChannelType.GuildText && c.name.includes('kesit')
      );
      if (clipsCh) {
        const embed = new EmbedBuilder()
          .setColor(COLORS.GOLD)
          .setAuthor({ name: 'YASAN MT2 • ÖNE ÇIKAN TOPLULUK KESİTİ' })
          .setTitle(`🎬 ${clip.title}`)
          .setDescription(`**Gönderen:** <@${clip.user_id}>\n🔗 ${clip.link}`)
          .setFooter({ text: 'Sen de kesitini göndermek için /klip-gonder yaz!' })
          .setTimestamp();
        await clipsCh.send({ embeds: [embed] }).catch(() => {});
      }
      return interaction.update({
        content: `✅ Klip **#${clipId}** onaylandı, \`#kesit-ve-ekran-goruntusu\` kanalında paylaşıldı ve <@${clip.user_id}> **+150 Won** kazandı!`,
        components: [],
      });
    }

    return interaction.update({
      content: `🎬 Klip **#${clipId}** YASAN video arşivine alındı (<@${interaction.user.id}>) ve <@${clip.user_id}> **+150 Won** kazandı!`,
      components: [],
    });
  },
};
