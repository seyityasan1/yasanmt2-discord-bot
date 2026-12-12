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

const STATUS_META = {
  open: { label: '🟡 Oylamada', color: COLORS.GOLD },
  approved: { label: '✅ Onaylandı', color: COLORS.GREEN },
  in_progress: { label: '🎬 Yapılıyor / Videoya Alındı', color: COLORS.ICE },
  rejected: { label: '❌ Reddedildi', color: COLORS.RED },
};

function buildSuggestionEmbed(row) {
  const up = JSON.parse(row.upvotes_json || '[]');
  const down = JSON.parse(row.downvotes_json || '[]');
  const meta = STATUS_META[row.status] || STATUS_META.open;
  return new EmbedBuilder()
    .setColor(meta.color)
    .setAuthor({ name: `YASAN MT2 • TOPLULUK ÖNERİSİ (${meta.label})` })
    .setDescription(`💡 **Öneri:**\n${row.text}\n\n👤 **Gönderen:** <@${row.author_id}> • 👍 **${up.length}** | 👎 **${down.length}**`)
    .setFooter({ text: 'Aşağıdaki butonlarla oy ver, alt başlıkta tartış! • YASAN MT2' })
    .setTimestamp(row.created_at);
}

function buildSuggestionRows(row) {
  const up = JSON.parse(row.upvotes_json || '[]');
  const down = JSON.parse(row.downvotes_json || '[]');
  const closed = row.status !== 'open';
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`sug_up:${row.message_id}`).setLabel(`Destekle (${up.length})`).setEmoji('👍').setStyle(ButtonStyle.Success).setDisabled(closed),
      new ButtonBuilder().setCustomId(`sug_dn:${row.message_id}`).setLabel(`Karşı (${down.length})`).setEmoji('👎').setStyle(ButtonStyle.Danger).setDisabled(closed),
      new ButtonBuilder().setCustomId(`sug_ok:${row.message_id}`).setLabel('Onayla').setEmoji('✅').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(`sug_wip:${row.message_id}`).setLabel('Yapılıyor').setEmoji('🎬').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(`sug_no:${row.message_id}`).setLabel('Reddet').setEmoji('❌').setStyle(ButtonStyle.Secondary)
    ),
  ];
}

module.exports = {
  id: 'suggestions',
  buttonPrefixes: ['sug_'],
  commands: [
    new SlashCommandBuilder()
      .setName('oneri')
      .setDescription('💡 Sunucu veya YASAN MT2 videosu için oylanabilir öneri gönder')
      .addStringOption((opt) => opt.setName('fikir').setDescription('Önerini veya video fikrini yaz').setRequired(true)),
  ],

  async onCommand(interaction, ctx) {
    const text = interaction.options.getString('fikir', true).slice(0, 1000);
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const targetCh =
      interaction.guild.channels.cache.find(
        (c) => c.type === ChannelType.GuildText && c.name.includes('video-fikirleri')
      ) || interaction.channel;

    const tempRow = {
      message_id: 'pending',
      guild_id: interaction.guild.id,
      channel_id: targetCh.id,
      author_id: interaction.user.id,
      text,
      status: 'open',
      upvotes_json: JSON.stringify([interaction.user.id]),
      downvotes_json: '[]',
      created_at: Date.now(),
    };

    const msg = await targetCh.send({ embeds: [buildSuggestionEmbed(tempRow)] });
    tempRow.message_id = msg.id;

    ctx.db
      .prepare(
        'INSERT INTO suggestions (message_id, guild_id, channel_id, author_id, text, status, upvotes_json, downvotes_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run(msg.id, tempRow.guild_id, targetCh.id, interaction.user.id, text, 'open', tempRow.upvotes_json, '[]', tempRow.created_at);

    await msg.edit({ embeds: [buildSuggestionEmbed(tempRow)], components: buildSuggestionRows(tempRow) });
    await msg.startThread({ name: `💡 ${text.slice(0, 80)}`, autoArchiveDuration: 1440 }).catch(() => {});

    return interaction.editReply(`✅ Önerin <#${targetCh.id}> kanalında oylamaya açıldı!`);
  },

  async onButton(interaction, ctx) {
    const [action, msgId] = interaction.customId.split(':');
    const row = ctx.db.prepare('SELECT * FROM suggestions WHERE message_id = ?').get(msgId);
    if (!row) return interaction.reply({ content: '⚠️ Bu öneri kaydı bulunamadı.', flags: MessageFlags.Ephemeral });

    if (action === 'sug_up' || action === 'sug_dn') {
      if (row.status !== 'open') {
        return interaction.reply({ content: '🔒 Bu öneri sonuçlandırılmış.', flags: MessageFlags.Ephemeral });
      }
      let up = JSON.parse(row.upvotes_json || '[]');
      let dn = JSON.parse(row.downvotes_json || '[]');
      const uid = interaction.user.id;

      if (action === 'sug_up') {
        dn = dn.filter((id) => id !== uid);
        up = up.includes(uid) ? up.filter((id) => id !== uid) : [...up, uid];
      } else {
        up = up.filter((id) => id !== uid);
        dn = dn.includes(uid) ? dn.filter((id) => id !== uid) : [...dn, uid];
      }

      row.upvotes_json = JSON.stringify(up);
      row.downvotes_json = JSON.stringify(dn);
      ctx.db.prepare('UPDATE suggestions SET upvotes_json=?, downvotes_json=? WHERE message_id=?').run(row.upvotes_json, row.downvotes_json, msgId);
      return interaction.update({ embeds: [buildSuggestionEmbed(row)], components: buildSuggestionRows(row) });
    }

    // Yetkili durum güncellemesi
    if (!interaction.member.permissions.has(PermissionFlagsBits.ManageMessages)) {
      return interaction.reply({ content: '❌ Öneri durumunu sadece yetkililer güncelleyebilir.', flags: MessageFlags.Ephemeral });
    }
    const statusMap = { sug_ok: 'approved', sug_wip: 'in_progress', sug_no: 'rejected' };
    row.status = statusMap[action] || 'open';
    ctx.db.prepare('UPDATE suggestions SET status=? WHERE message_id=?').run(row.status, msgId);
    return interaction.update({ embeds: [buildSuggestionEmbed(row)], components: buildSuggestionRows(row) });
  },
};
