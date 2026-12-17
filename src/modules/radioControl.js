const {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  PermissionFlagsBits,
  MessageFlags,
} = require('discord.js');
const { COLORS } = require('../../config');
const { RADIO_STATIONS, startRadio, stopRadio, getRadioStatus } = require('../../radio');

function buildPanelEmbed(guildId) {
  const st = getRadioStatus(guildId);
  return new EmbedBuilder()
    .setColor(st ? COLORS.GREEN : COLORS.GOLD)
    .setAuthor({ name: 'YASAN MT2 • 7/24 MÜZİK KUMANDASI' })
    .setTitle('🎛️ Tek Tıkla 7/24 Radyo Kontrol Paneli')
    .setDescription(
      (st
        ? `▶️ **İstasyon:** **${st.stationName}**\n` +
          (st.nowPlaying ? `🎶 **Şu An Çalan:** \`${st.nowPlaying}\`\n` : '') +
          `🔊 **Oda:** <#${st.channelId}> • **Motor:** ${st.mode === 'direct-opus' ? '⚡ Sıfır-FFmpeg (0 Kasma)' : '🎛️ FFmpeg'}\n\n`
        : '⏹️ **Durum:** Şu an radyo kapalı.\n\n') +
        'Yetkililer aşağıdaki menüden tek tıkla **`🎵・7/24 Müzik`** odasındaki istasyonu değiştirebilir!\n' +
        '*(0 Kasma etiketli istasyonlar sıfır FFmpeg kullanır ve çalan şarkıyı otomatik gösterir.)*'
    )
    .setFooter({ text: 'YASAN BOT • 7/24 Kesintisiz Müzik' })
    .setTimestamp();
}

function buildPanelComponents() {
  const menu = new StringSelectMenuBuilder()
    .setCustomId('radc_select')
    .setPlaceholder('📻 Bir radyo istasyonu seç ve hemen başlat...')
    .addOptions(
      Object.values(RADIO_STATIONS).map((s) => ({
        label: s.name.slice(0, 100),
        value: s.key,
        description: s.directOpus ? '⚡ Sıfır-FFmpeg Doğrudan 20ms Opus (0 Kasma)' : '🎛️ FFmpeg Canlı Türk Radyosu',
      }))
    );

  const btnRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('radc_refresh').setLabel('Durumu Yenile').setEmoji('🔄').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('radc_stop').setLabel('Radyoyu Durdur').setEmoji('⏹️').setStyle(ButtonStyle.Danger)
  );
  return [new ActionRowBuilder().addComponents(menu), btnRow];
}

module.exports = {
  id: 'radio-control',
  selectPrefixes: ['radc_'],
  buttonPrefixes: ['radc_'],
  commands: [
    new SlashCommandBuilder()
      .setName('radyo-panel')
      .setDescription('🎛️ Tek tıkla istasyon değiştirmeli 7/24 Radyo Kumandası gönder (Yetkili)')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),
  ],

  async onCommand(interaction) {
    await interaction.channel.send({
      embeds: [buildPanelEmbed(interaction.guild.id)],
      components: buildPanelComponents(),
    });
    return interaction.reply({ content: '✅ 7/24 Radyo Kontrol Paneli bu kanala eklendi!', flags: MessageFlags.Ephemeral });
  },

  async onSelect(interaction, ctx) {
    if (!interaction.member.permissions.has(PermissionFlagsBits.ManageMessages)) {
      return interaction.reply({ content: '❌ İstasyonu sadece yetkililer değiştirebilir.', flags: MessageFlags.Ephemeral });
    }
    const stationKey = interaction.values?.[0] || 'dancewave';
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const musicCh =
      interaction.guild.channels.cache.find((c) => c.type === ChannelType.GuildVoice && /müzik|muzik/i.test(c.name)) ||
      interaction.member.voice?.channel;
    if (!musicCh) {
      return interaction.editReply('❌ `🎵・7/24 Müzik` ses odası bulunamadı.');
    }

    const session = await startRadio({
      guild: interaction.guild,
      channel: musicCh,
      stationKey,
      volume: 100,
      onStateChange: () => ctx.scheduleCloudBackup(),
    });

    await interaction.message
      .edit({ embeds: [buildPanelEmbed(interaction.guild.id)], components: buildPanelComponents() })
      .catch(() => {});
    return interaction.editReply(`✅ **${session.stationName}** <#${musicCh.id}> odasında başlatıldı!`);
  },

  async onButton(interaction, ctx) {
    if (interaction.customId === 'radc_refresh') {
      return interaction.update({
        embeds: [buildPanelEmbed(interaction.guild.id)],
        components: buildPanelComponents(),
      });
    }
    if (interaction.customId === 'radc_stop') {
      if (!interaction.member.permissions.has(PermissionFlagsBits.ManageMessages)) {
        return interaction.reply({ content: '❌ Radyoyu sadece yetkililer durdurabilir.', flags: MessageFlags.Ephemeral });
      }
      stopRadio(interaction.guild.id, () => ctx.scheduleCloudBackup(), interaction.guild);
      await interaction.update({
        embeds: [buildPanelEmbed(interaction.guild.id)],
        components: buildPanelComponents(),
      });
      return interaction.followUp({ content: '⏹️ 7/24 radyo durduruldu.', flags: MessageFlags.Ephemeral });
    }
  },
};
