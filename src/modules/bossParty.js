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

const BOSS_OPTIONS = [
  { name: '🐉 Gemi Savunması (Hidra)', value: '🐉 Hidra (Gemi Savunması)' },
  { name: '🔥 Meley’in İni', value: '🔥 Meley’in İni' },
  { name: '❄️ Alastor (Kuzey Rüzgarı)', value: '❄️ Alastor' },
  { name: '🧊 Nemere’nin Gözetleme Kulesi', value: '🧊 Nemere' },
  { name: '🌋 Razadör (Kırmızı Ejderha Kalesi)', value: '🌋 Razadör' },
  { name: '🌲 Jotun Thrym', value: '🌲 Jotun Thrym' },
  { name: '🐍 Yohara / Yılan Tapınağı Farm', value: '🐍 Yohara / Yılan Tapınağı' },
  { name: '⚔️ Lonca / Özel Boss Ekibi', value: '⚔️ Özel Boss Ekibi' },
];

function buildPartyEmbed(party) {
  const members = JSON.parse(party.members_json || '[]');
  const backups = JSON.parse(party.backups_json || '[]');
  const isFull = members.length >= party.max_players;
  const closed = Boolean(party.closed);

  const memberLines =
    members.length > 0
      ? members.map((id, i) => `${i === 0 ? '👑' : '⚔️'} <@${id}>`).join('\n')
      : '*Henüz kimse yok*';
  const backupLines = backups.length > 0 ? backups.map((id) => `🔄 <@${id}>`).join(', ') : 'Yok';

  const statusBadge = closed ? '🔒 KAPATILDI' : isFull ? '✅ KADRO DOLDU!' : '🟢 KATILIMA AÇIK';

  const embed = new EmbedBuilder()
    .setColor(closed ? COLORS.RED : isFull ? COLORS.GREEN : COLORS.GOLD)
    .setAuthor({ name: `YASAN MT2 • BOSS & ZİNDAN EKİP BULUCU (${statusBadge})` })
    .setTitle(`${party.boss}`)
    .setDescription(
      `🌍 **Sunucu:** ${party.server_name}\n` +
        `⏰ **Saat / Plan:** ${party.time_text}\n` +
        `👥 **Kadro:** **${members.length} / ${party.max_players}**` +
        (party.voice_channel_id ? `\n🔊 **Parti Odası:** <#${party.voice_channel_id}>` : '') +
        (party.note ? `\n📝 **Not / Şart:** ${party.note}` : '')
    )
    .addFields(
      { name: `⚔️ Asıl Kadro (${members.length}/${party.max_players})`, value: memberLines, inline: true },
      { name: `🔄 Yedek (${backups.length})`, value: backupLines, inline: true }
    )
    .setFooter({ text: `Parti Lideri tarafından açıldı • YASAN MT2` })
    .setTimestamp(party.created_at);

  return embed;
}

function buildPartyButtons(party) {
  const closed = Boolean(party.closed);
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`lfg_join:${party.message_id}`)
      .setLabel('Katıl')
      .setEmoji('⚔️')
      .setStyle(ButtonStyle.Success)
      .setDisabled(closed),
    new ButtonBuilder()
      .setCustomId(`lfg_backup:${party.message_id}`)
      .setLabel('Yedek')
      .setEmoji('🔄')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(closed),
    new ButtonBuilder()
      .setCustomId(`lfg_leave:${party.message_id}`)
      .setLabel('Ayrıl')
      .setEmoji('🚪')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(closed),
    new ButtonBuilder()
      .setCustomId(`lfg_voice:${party.message_id}`)
      .setLabel('Parti Ses Odası')
      .setEmoji('🔊')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(closed || Boolean(party.voice_channel_id)),
    new ButtonBuilder()
      .setCustomId(`lfg_close:${party.message_id}`)
      .setLabel('Kapat')
      .setEmoji('🔒')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(closed)
  );
}

module.exports = {
  id: 'boss-party',
  buttonPrefixes: ['lfg_'],
  commands: [
    new SlashCommandBuilder()
      .setName('parti-kur')
      .setDescription('Hidra, Meley, Alastor, Yohara için canlı butonlu boss ekibi kur')
      .addStringOption((opt) =>
        opt
          .setName('boss')
          .setDescription('Hangi boss / zindan?')
          .setRequired(true)
          .addChoices(...BOSS_OPTIONS)
      )
      .addStringOption((opt) =>
        opt.setName('sunucu').setDescription('Hangi Metin2 TR sunucusu? (Örn: Ezel, Barbaros, Ruby)').setRequired(true)
      )
      .addIntegerOption((opt) =>
        opt.setName('kisi_sayisi').setDescription('Toplam kişi sayısı (2 - 8, varsayılan: 4)').setMinValue(2).setMaxValue(8)
      )
      .addStringOption((opt) => opt.setName('saat').setDescription('Ne zaman? (Örn: Şimdi, 22:30)'))
      .addStringOption((opt) => opt.setName('not').setDescription('Şart / not (Örn: Buz direnci + mitsi simya)')),
  ],

  async onCommand(interaction, ctx) {
    const boss = interaction.options.getString('boss', true);
    const serverName = interaction.options.getString('sunucu', true).slice(0, 40);
    const maxPlayers = interaction.options.getInteger('kisi_sayisi') || 4;
    const timeText = (interaction.options.getString('saat') || 'Hazır olunca hemen').slice(0, 40);
    const note = (interaction.options.getString('not') || '').slice(0, 200);

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const bossCh =
      interaction.guild.channels.cache.find(
        (c) => c.type === ChannelType.GuildText && c.name.includes('boss-ve-zindan')
      ) || interaction.channel;

    const pingRole = interaction.guild.roles.cache.find((r) => r.name.includes('Boss & Zindan'));
    const pingText = pingRole ? `<@&${pingRole.id}> **⚔️ Yeni Boss Ekibi Kuruluyor!**` : '**⚔️ Yeni Boss Ekibi Kuruluyor!**';

    const tempParty = {
      message_id: 'pending',
      guild_id: interaction.guild.id,
      channel_id: bossCh.id,
      host_id: interaction.user.id,
      boss,
      server_name: serverName,
      max_players: maxPlayers,
      time_text: timeText,
      note,
      members_json: JSON.stringify([interaction.user.id]),
      backups_json: '[]',
      voice_channel_id: '',
      closed: 0,
      created_at: Date.now(),
    };

    const msg = await bossCh.send({ content: pingText, embeds: [buildPartyEmbed(tempParty)] });
    tempParty.message_id = msg.id;

    ctx.db
      .prepare(
        `INSERT INTO boss_parties
        (message_id, guild_id, channel_id, host_id, boss, server_name, max_players, time_text, note, members_json, backups_json, voice_channel_id, closed, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
      )
      .run(
        tempParty.message_id,
        tempParty.guild_id,
        tempParty.channel_id,
        tempParty.host_id,
        tempParty.boss,
        tempParty.server_name,
        tempParty.max_players,
        tempParty.time_text,
        tempParty.note,
        tempParty.members_json,
        tempParty.backups_json,
        '',
        tempParty.created_at
      );

    await msg.edit({ embeds: [buildPartyEmbed(tempParty)], components: [buildPartyButtons(tempParty)] });
    return interaction.editReply(`✅ Boss ekip ilanın <#${bossCh.id}> kanalında açıldı!`);
  },

  async onButton(interaction, ctx) {
    const [action, messageId] = interaction.customId.split(':');
    const party = ctx.db.prepare('SELECT * FROM boss_parties WHERE message_id = ?').get(messageId);
    if (!party) {
      return interaction.reply({ content: '⚠️ Bu parti kaydı artık aktif değil.', flags: MessageFlags.Ephemeral });
    }
    if (party.closed) {
      return interaction.reply({ content: '🔒 Bu parti zaten kapatılmış.', flags: MessageFlags.Ephemeral });
    }

    let members = JSON.parse(party.members_json || '[]');
    let backups = JSON.parse(party.backups_json || '[]');
    const uid = interaction.user.id;
    const isStaff = interaction.member.permissions.has(PermissionFlagsBits.ManageMessages);

    if (action === 'lfg_join') {
      if (members.includes(uid)) {
        return interaction.reply({ content: 'ℹ️ Zaten asıl kadrodasın!', flags: MessageFlags.Ephemeral });
      }
      if (members.length >= party.max_players) {
        return interaction.reply({
          content: '⚠️ Kadro dolu! İstersen **🔄 Yedek** butonuna basabilirsin.',
          flags: MessageFlags.Ephemeral,
        });
      }
      backups = backups.filter((id) => id !== uid);
      members.push(uid);
      party.members_json = JSON.stringify(members);
      party.backups_json = JSON.stringify(backups);
      ctx.db.prepare('UPDATE boss_parties SET members_json=?, backups_json=? WHERE message_id=?').run(party.members_json, party.backups_json, messageId);

      await interaction.reply({ content: '⚔️ Asıl kadroya katıldın!', flags: MessageFlags.Ephemeral });
      await interaction.message.edit({ embeds: [buildPartyEmbed(party)], components: [buildPartyButtons(party)] }).catch(() => {});

      if (members.length === party.max_players) {
        await interaction.channel
          .send(`✅ **${party.boss}** kadrosu doldu! ${members.map((id) => `<@${id}>`).join(' ')} — İyi droplar! 🔥`)
          .catch(() => {});
      }
      return;
    }

    if (action === 'lfg_backup') {
      if (backups.includes(uid)) {
        return interaction.reply({ content: 'ℹ️ Zaten yedek listedesin.', flags: MessageFlags.Ephemeral });
      }
      if (uid === party.host_id) {
        return interaction.reply({ content: '👑 Parti lideri yedeğe geçemez.', flags: MessageFlags.Ephemeral });
      }
      members = members.filter((id) => id !== uid);
      backups.push(uid);
      party.members_json = JSON.stringify(members);
      party.backups_json = JSON.stringify(backups);
      ctx.db.prepare('UPDATE boss_parties SET members_json=?, backups_json=? WHERE message_id=?').run(party.members_json, party.backups_json, messageId);
      await interaction.reply({ content: '🔄 Yedek listeye eklendin!', flags: MessageFlags.Ephemeral });
      return interaction.message.edit({ embeds: [buildPartyEmbed(party)], components: [buildPartyButtons(party)] }).catch(() => {});
    }

    if (action === 'lfg_leave') {
      if (uid === party.host_id) {
        return interaction.reply({
          content: '👑 Parti lideri ayrılmak yerine **🔒 Kapat** butonunu kullanabilir.',
          flags: MessageFlags.Ephemeral,
        });
      }
      members = members.filter((id) => id !== uid);
      backups = backups.filter((id) => id !== uid);
      // Boşalan yere ilk yedeği otomatik terfi ettir
      let promoted = null;
      if (members.length < party.max_players && backups.length > 0) {
        promoted = backups.shift();
        members.push(promoted);
      }
      party.members_json = JSON.stringify(members);
      party.backups_json = JSON.stringify(backups);
      ctx.db.prepare('UPDATE boss_parties SET members_json=?, backups_json=? WHERE message_id=?').run(party.members_json, party.backups_json, messageId);
      await interaction.reply({ content: '🚪 Partiden ayrıldın.', flags: MessageFlags.Ephemeral });
      await interaction.message.edit({ embeds: [buildPartyEmbed(party)], components: [buildPartyButtons(party)] }).catch(() => {});
      if (promoted) {
        await interaction.channel.send(`⬆️ <@${promoted}> yedekten **${party.boss}** asıl kadrosuna alındı!`).catch(() => {});
      }
      return;
    }

    if (action === 'lfg_voice') {
      if (uid !== party.host_id && !isStaff) {
        return interaction.reply({ content: '⚠️ Parti ses odasını sadece parti lideri veya yetkili açabilir.', flags: MessageFlags.Ephemeral });
      }
      if (party.voice_channel_id) {
        return interaction.reply({ content: `🔊 Parti ses odası zaten açık: <#${party.voice_channel_id}>`, flags: MessageFlags.Ephemeral });
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const voiceCh = await ctx.createProtectedTempVoice(
        interaction.guild,
        `⚔️・${party.boss.replace(/^[^\wğüşöçıİĞÜŞÖÇ]+/u, '').slice(0, 18)}`,
        interaction.user.id,
        party.max_players
      );
      if (!voiceCh) {
        return interaction.editReply('❌ Ses odası oluşturulamadı.');
      }
      party.voice_channel_id = voiceCh.id;
      ctx.db.prepare('UPDATE boss_parties SET voice_channel_id=? WHERE message_id=?').run(voiceCh.id, messageId);
      await interaction.message.edit({ embeds: [buildPartyEmbed(party)], components: [buildPartyButtons(party)] }).catch(() => {});
      return interaction.editReply(`🔊 Parti ses odası açıldı: <#${voiceCh.id}> *(boşalınca otomatik silinir)*`);
    }

    if (action === 'lfg_close') {
      if (uid !== party.host_id && !isStaff) {
        return interaction.reply({ content: '⚠️ Partiyi sadece parti lideri veya yetkili kapatabilir.', flags: MessageFlags.Ephemeral });
      }
      party.closed = 1;
      ctx.db.prepare('UPDATE boss_parties SET closed=1 WHERE message_id=?').run(messageId);
      await interaction.reply({ content: '🔒 Boss partisi kapatıldı.', flags: MessageFlags.Ephemeral });
      return interaction.message.edit({ embeds: [buildPartyEmbed(party)], components: [buildPartyButtons(party)] }).catch(() => {});
    }
  },
};
