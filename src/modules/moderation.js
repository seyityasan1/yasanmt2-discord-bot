const {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  PermissionFlagsBits,
  ChannelType,
  MessageFlags,
} = require('discord.js');
const { COLORS, MEMBER_ROLE_NAME } = require('../../config');
const { parseDurationMs } = require('../../giveaways');

// Anti-Raid zaman damgası penceresi (guildId -> timestamps[])
const joinWindows = new Map();
const raidAlertCooldown = new Map();

module.exports = {
  id: 'moderation',
  buttonPrefixes: ['mod_'],
  commands: [
    new SlashCommandBuilder()
      .setName('uyar')
      .setDescription('⚠️ Bir üyeye resmi uyarı ver — 3 uyarıda oto 1sa, 5 uyarıda 24sa susturma (Yetkili)')
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addUserOption((opt) => opt.setName('uye').setDescription('Uyarılacak üye').setRequired(true))
      .addStringOption((opt) => opt.setName('sebep').setDescription('Uyarı sebebi').setRequired(true)),

    new SlashCommandBuilder()
      .setName('sicil')
      .setDescription('📋 Bir üyenin uyarı ve moderasyon geçmişini gör (Yetkili)')
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addUserOption((opt) => opt.setName('uye').setDescription('Üye').setRequired(true)),

    new SlashCommandBuilder()
      .setName('sustur')
      .setDescription('🔇 Üyeyi süreli sustur / Timeout (Örn: 10dk, 2sa, 1g) (Yetkili)')
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addUserOption((opt) => opt.setName('uye').setDescription('Susturulacak üye').setRequired(true))
      .addStringOption((opt) => opt.setName('sure').setDescription('Süre (10dk, 1sa, 1g — maks 28 gün)').setRequired(true))
      .addStringOption((opt) => opt.setName('sebep').setDescription('Sebep')),

    new SlashCommandBuilder()
      .setName('temizle')
      .setDescription('🧹 Kanaldaki son mesajları toplu sil (1 - 100) (Yetkili)')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
      .addIntegerOption((opt) => opt.setName('adet').setDescription('Silinecek mesaj sayısı (1 - 100)').setMinValue(1).setMaxValue(100).setRequired(true)),

    new SlashCommandBuilder()
      .setName('kanal-kilit')
      .setDescription('🔒 Bulunduğun kanalı üyelerin yazmasına kilitle veya aç (Yetkili)')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
      .addStringOption((opt) =>
        opt
          .setName('durum')
          .setDescription('Kilitle veya aç')
          .setRequired(true)
          .addChoices(
            { name: '🔒 Kanalı Kilitle', value: 'lock' },
            { name: '🔓 Kilidi Aç', value: 'unlock' }
          )
      ),

    new SlashCommandBuilder()
      .setName('yavas-mod')
      .setDescription('🐢 Kanalda yavaş modu (slowmode) ayarla (0 = kapat) (Yetkili)')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
      .addIntegerOption((opt) => opt.setName('saniye').setDescription('0 - 21600 saniye arası').setMinValue(0).setMaxValue(21600).setRequired(true)),
  ],

  async onMemberAdd(member, ctx) {
    if (member.user?.bot) return;
    const guild = member.guild;
    const now = Date.now();

    // 1) Şüpheli yeni hesap kontrolü (<7 gün)
    const accountAgeDays = (now - member.user.createdTimestamp) / (24 * 60 * 60 * 1000);
    if (accountAgeDays < 7) {
      await ctx.sendLog(
        guild,
        new EmbedBuilder()
          .setColor(COLORS.ORANGE)
          .setTitle('⚠️ Şüpheli Yeni Hesap Uyarısı')
          .setDescription(
            `**Üye:** <@${member.id}> (\`${member.user.tag}\`)\n` +
              `**Hesap Yaşı:** **${accountAgeDays.toFixed(1)} gün** (<t:${Math.floor(member.user.createdTimestamp / 1000)}:R>)\n` +
              `*Not: Kayıt Kapısı nedeniyle tüm ana odalar zaten kilitli.*`
          )
          .setTimestamp()
      );
    }

    // 2) Anti-Raid algılama (15 saniyede 8+ katılım)
    const arr = (joinWindows.get(guild.id) || []).filter((ts) => now - ts < 15_000);
    arr.push(now);
    joinWindows.set(guild.id, arr);

    if (arr.length >= 8 && now - (raidAlertCooldown.get(guild.id) || 0) > 5 * 60 * 1000) {
      raidAlertCooldown.set(guild.id, now);
      const alertCh =
        guild.channels.cache.find((c) => c.type === ChannelType.GuildText && c.name.includes('yetkili-sohbet')) ||
        guild.channels.cache.find((c) => c.type === ChannelType.GuildText && c.name.includes('log-kayitlari'));
      if (alertCh) {
        await alertCh
          .send({
            content: '🚨 **OLASI BASKIN (RAID) ALGILANDI!**',
            embeds: [
              new EmbedBuilder()
                .setColor(COLORS.RED)
                .setTitle('🚨 Anti-Raid Alarmı!')
                .setDescription(
                  `Son **15 saniyede ${arr.length} hesap** sunucuya katıldı!\n` +
                    'Aşağıdaki butonla sunucu davetlerini tek tıkla 30 dakikalığına duraklatabilirsin.'
                )
                .setTimestamp(),
            ],
            components: [
              new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId(`mod_pause_invites:${guild.id}`).setLabel('Davetleri 30dk Duraklat').setEmoji('🔒').setStyle(ButtonStyle.Danger)
              ),
            ],
          })
          .catch(() => {});
      }
    }
  },

  async onCommand(interaction, ctx) {
    const cmd = interaction.commandName;
    const guild = interaction.guild;

    if (cmd === 'uyar') {
      const targetUser = interaction.options.getUser('uye', true);
      const reason = interaction.options.getString('sebep', true).slice(0, 300);
      if (targetUser.bot) return interaction.reply({ content: '❌ Botlara uyarı verilemez.', flags: MessageFlags.Ephemeral });

      ctx.db
        .prepare('INSERT INTO user_warnings (guild_id, user_id, mod_id, reason, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(guild.id, targetUser.id, interaction.user.id, reason, Date.now());

      const countRow = ctx.db
        .prepare('SELECT COUNT(*) AS cnt FROM user_warnings WHERE guild_id = ? AND user_id = ?')
        .get(guild.id, targetUser.id);
      const total = countRow?.cnt || 1;

      let autoAction = '';
      const targetMember = await guild.members.fetch(targetUser.id).catch(() => null);
      if (targetMember && targetMember.moderatable) {
        if (total === 3) {
          await targetMember.timeout(60 * 60 * 1000, 'YASAN MT2: 3. Uyarı Otomatik Timeout').catch(() => {});
          autoAction = '\n🔇 **Otomatik Ceza:** 3. uyarıya ulaştığı için **1 saat susturuldu!**';
        } else if (total >= 5) {
          await targetMember.timeout(24 * 60 * 60 * 1000, 'YASAN MT2: 5+ Uyarı Otomatik Timeout').catch(() => {});
          autoAction = '\n🔇 **Otomatik Ceza:** 5+ uyarıya ulaştığı için **24 saat susturuldu!**';
        }
      }

      await targetUser
        .send(`⚠️ **${guild.name}** sunucusunda uyarı aldın (**#${total}**).\n**Sebep:** ${reason}${autoAction}`)
        .catch(() => {});

      await ctx.sendLog(
        guild,
        new EmbedBuilder()
          .setColor(COLORS.ORANGE)
          .setTitle(`⚠️ Uyarı Verildi (#${total})`)
          .setDescription(`**Üye:** <@${targetUser.id}>\n**Yetkili:** <@${interaction.user.id}>\n**Sebep:** ${reason}${autoAction}`)
          .setTimestamp()
      );

      return interaction.reply({
        content: `✅ <@${targetUser.id}> uyarıldı (Toplam: **${total}**).${autoAction}`,
        flags: MessageFlags.Ephemeral,
      });
    }

    if (cmd === 'sicil') {
      const targetUser = interaction.options.getUser('uye', true);
      const rows = ctx.db
        .prepare('SELECT * FROM user_warnings WHERE guild_id = ? AND user_id = ? ORDER BY id DESC LIMIT 10')
        .all(guild.id, targetUser.id);
      const desc =
        rows.length > 0
          ? rows.map((r) => `• **#${r.id}** (<t:${Math.floor(r.created_at / 1000)}:d>) — ${r.reason} *(Yetkili: <@${r.mod_id}>)*`).join('\n')
          : '✅ Bu üyenin sicili tertemiz!';
      return interaction.reply({
        embeds: [
          new EmbedBuilder()
            .setColor(rows.length ? COLORS.ORANGE : COLORS.GREEN)
            .setTitle(`📋 Sicil Kaydı: ${targetUser.username} (${rows.length} uyarı)`)
            .setDescription(desc)
            .setTimestamp(),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }

    if (cmd === 'sustur') {
      const targetUser = interaction.options.getUser('uye', true);
      const sureRaw = interaction.options.getString('sure', true);
      const reason = (interaction.options.getString('sebep') || 'Kural ihlali').slice(0, 250);
      const ms = parseDurationMs(sureRaw);
      if (!ms || ms > 28 * 24 * 60 * 60 * 1000) {
        return interaction.reply({ content: '❌ Geçersiz süre! Örnek: `10dk`, `2sa`, `1g` (en fazla 28 gün).', flags: MessageFlags.Ephemeral });
      }
      const targetMember = await guild.members.fetch(targetUser.id).catch(() => null);
      if (!targetMember || !targetMember.moderatable) {
        return interaction.reply({ content: '❌ Bu üye susturulamıyor (yetkisi bottan yüksek olabilir).', flags: MessageFlags.Ephemeral });
      }
      await targetMember.timeout(ms, `${interaction.user.tag}: ${reason}`);
      await ctx.sendLog(
        guild,
        new EmbedBuilder()
          .setColor(COLORS.RED)
          .setTitle('🔇 Üye Susturuldu (Timeout)')
          .setDescription(`**Üye:** <@${targetUser.id}>\n**Süre:** ${sureRaw}\n**Yetkili:** <@${interaction.user.id}>\n**Sebep:** ${reason}`)
          .setTimestamp()
      );
      return interaction.reply({ content: `🔇 <@${targetUser.id}> **${sureRaw}** boyunca susturuldu.`, flags: MessageFlags.Ephemeral });
    }

    if (cmd === 'temizle') {
      const count = interaction.options.getInteger('adet', true);
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const deleted = await interaction.channel.bulkDelete(count, true);
      await ctx.sendLog(
        guild,
        new EmbedBuilder()
          .setColor(COLORS.ICE)
          .setTitle('🧹 Toplu Mesaj Temizlendi')
          .setDescription(`**Kanal:** <#${interaction.channel.id}>\n**Silinen:** ${deleted.size} mesaj\n**Yetkili:** <@${interaction.user.id}>`)
          .setTimestamp()
      );
      return interaction.editReply(`🧹 **${deleted.size}** mesaj silindi *(14 günden eski mesajlar Discord kuralı gereği toplu silinemez)*.`);
    }

    if (cmd === 'kanal-kilit') {
      const mode = interaction.options.getString('durum', true);
      const memberRole = guild.roles.cache.find((r) => r.name === MEMBER_ROLE_NAME) || guild.roles.everyone;
      const lock = mode === 'lock';
      await interaction.channel.permissionOverwrites.edit(memberRole.id, { SendMessages: lock ? false : true });
      await interaction.channel.send(
        lock ? '🔒 **Bu kanal yetkili tarafından geçici olarak sohbete kilitlendi.**' : '🔓 **Kanal kilidi açıldı, sohbete devam edebilirsiniz!**'
      );
      return interaction.reply({ content: lock ? '🔒 Kanal kilitlendi.' : '🔓 Kanal kilidi açıldı.', flags: MessageFlags.Ephemeral });
    }

    if (cmd === 'yavas-mod') {
      const sec = interaction.options.getInteger('saniye', true);
      await interaction.channel.setRateLimitPerUser(sec, `Yetkili: ${interaction.user.tag}`);
      return interaction.reply({
        content: sec === 0 ? '✅ Bu kanaldaki yavaş mod kapatıldı.' : `🐢 Yavaş mod **${sec} saniye** olarak ayarlandı.`,
        flags: MessageFlags.Ephemeral,
      });
    }
  },

  async onButton(interaction) {
    if (interaction.customId.startsWith('mod_pause_invites:')) {
      if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return interaction.reply({ content: '❌ Davet duraklatmak için Sunucuyu Yönet yetkisi gerekir.', flags: MessageFlags.Ephemeral });
      }
      try {
        await interaction.guild.disableInvites(true);
        setTimeout(() => {
          interaction.guild.disableInvites(false).catch(() => {});
        }, 30 * 60 * 1000);
        return interaction.update({
          content: `🔒 Sunucu davetleri <@${interaction.user.id}> tarafından **30 dakikalığına duraklatıldı!**`,
          components: [],
        });
      } catch (err) {
        return interaction.reply({ content: `⚠️ Davet duraklatılamadı: ${err.message}`, flags: MessageFlags.Ephemeral });
      }
    }
  },
};
