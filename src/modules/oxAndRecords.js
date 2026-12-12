const crypto = require('crypto');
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
const { COLORS } = require('../../config');
const { addWon, addXp } = require('../core/profiles');
const { isValidHttpUrl } = require('../core/guards');

// Gerçek Metin2 TR & YASAN MT2 OX Soruları (answer: true = O, false = X)
const OX_QUESTIONS = [
  { q: 'Gemi Savunması (Hidra) zindanında etkili element Buz’dur.', a: true },
  { q: 'Meley’in İni boss’u Şimşek elementine zayıftır.', a: false },
  { q: 'Yılan Silahları maksimum +15 seviyesine kadar basılabilir.', a: true },
  { q: 'Büyülü Metal ile basılan eşya yandığında +1 seviye düşer.', a: false },
  { q: 'Kutsama Kağıdı ile basılan eşya yandığında kırılıp tamamen yok olur.', a: false },
  { q: 'Dolunay Kılıcı 30. seviye bir silahtır.', a: true },
  { q: 'Ninja karakterinin temel hasar statüsü Çeviklik (DEX)’tir.', a: true },
  { q: 'Yohara haritalarında Sung Ma İradesi düşükse hasar ve HP cezası yenir.', a: true },
  { q: 'Razadör Kırmızı Ejderha Kalesi’nin element türü Ateş’tir.', a: true },
  { q: 'Nemere’nin Gözetleme Kulesi’ne sadece Savaşçı karakteri girebilir.', a: false },
  { q: 'Mitsi Yakut simyasında Saldırı Değeri (STR) ve Ortalama Zarar gelebilir.', a: true },
  { q: 'Jotun Thrym boss’una karşı Orklara Karşı Güçlü efsunu etkilidir.', a: true },
  { q: 'Alastor zindanı klasik 1. köy haritasında bulunur.', a: false },
  { q: 'Sura Büyülü Silah sınıfının en önemli statüsü Zeka (INT)’tir.', a: true },
  { q: 'Jinno krallığının bayrak rengi Kırmızıdır.', a: false },
  { q: 'Shinsoo krallığının bayrak rengi Kırmızıdır.', a: true },
  { q: 'Chunjo krallığının bayrak rengi Sarıdır.', a: true },
  { q: 'Delici Vuruş rakibin savunmasını yok sayarak ekstra hasar verir.', a: true },
  { q: 'Biyolog görevleri karakterine kalıcı saldırı ve savunma bonusları verir.', a: true },
  { q: 'Yılan Hançeri sadece Savaşçı karakterinin kullanabildiği bir silahtır.', a: false },
  { q: 'Mitsi Elmas simyasında Beceri Hasarı efsunu gelebilir.', a: true },
  { q: 'Kırmızı İksir karakterin SP’sini doldurur.', a: false },
  { q: 'Mavi İksir karakterin SP’sini doldurur.', a: true },
  { q: 'Şaman karakterinin Kutsama becerisi yakın dövüş hasarını azaltır.', a: true },
  { q: 'Yarı İnsanlara Karşı Güçlü efsunu sadece canavarlara (PvM) etki eder.', a: false },
];

// Sunucu bazlı aktif OX oyunu
const activeOxGames = new Map();

module.exports = {
  id: 'ox-and-records',
  buttonPrefixes: ['ox_', 'hof_'],
  commands: [
    new SlashCommandBuilder()
      .setName('ox-baslat')
      .setDescription('⭕❌ Metin2 TR OX Bilgi Yarışması başlat — Kazanan Won ödülü alır! (Yetkili)')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
      .addIntegerOption((opt) =>
        opt.setName('tur_sayisi').setDescription('Kaç soru sorulsun? (3 - 10, varsayılan: 5)').setMinValue(3).setMaxValue(10)
      )
      .addIntegerOption((opt) =>
        opt.setName('odul_won').setDescription('Kazanana verilecek sanal Won ödülü (varsayılan: 500)').setMinValue(50).setMaxValue(10000)
      ),

    new SlashCommandBuilder()
      .setName('rekor-gonder')
      .setDescription('🏆 Hidra hasarı, Meley süresi veya +Basma rekorunu Şeref Tablosu için gönder!')
      .addStringOption((opt) =>
        opt
          .setName('kategori')
          .setDescription('Rekor kategorisi')
          .setRequired(true)
          .addChoices(
            { name: '🐉 Solo Hidra Hasarı', value: 'hidra' },
            { name: '🔥 Meley Süresi', value: 'meley' },
            { name: '⚒️ Efsane +Basma', value: 'basma' },
            { name: '⚔️ Genel Hasar Rekoru', value: 'hasar' }
          )
      )
      .addStringOption((opt) => opt.setName('deger').setDescription('Rekor değeri (Örn: 84.5K, 14dk 20sn, +14 Yılan Hançeri)').setRequired(true))
      .addStringOption((opt) => opt.setName('aciklama').setDescription('Sunucu, karakter, kısa not').setRequired(true))
      .addStringOption((opt) => opt.setName('gorsel_link').setDescription('Kanıt ekran görüntüsü linki (opsiyonel)')),

    new SlashCommandBuilder()
      .setName('seref-tablosu')
      .setDescription('🏆 YASAN MT2 onaylı Hasar, Boss ve +Basma Şeref Tablosunu görüntüle'),
  ],

  async onCommand(interaction, ctx) {
    const cmd = interaction.commandName;
    const guildId = interaction.guild.id;

    if (cmd === 'ox-baslat') {
      if (activeOxGames.has(guildId)) {
        return interaction.reply({ content: '⚠️ Bu sunucuda zaten aktif bir OX yarışması sürüyor!', flags: MessageFlags.Ephemeral });
      }
      const rounds = interaction.options.getInteger('tur_sayisi') || 5;
      const reward = interaction.options.getInteger('odul_won') || 500;

      const game = {
        guildId,
        channel: interaction.channel,
        rounds,
        reward,
        phase: 'join',
        players: new Set(),
        answers: new Map(),
      };
      activeOxGames.set(guildId, game);

      const joinEmbed = new EmbedBuilder()
        .setColor(COLORS.GOLD)
        .setTitle('⭕❌ METİN2 TR OX YARIŞMASI BAŞLIYOR!')
        .setDescription(
          `📜 **Soru Sayısı:** ${rounds} tur\n` +
            `💰 **Ödül:** Hayatta kalan kazanan(lar)a **${reward} Won** + 100 XP!\n` +
            `⏰ **Kayıt:** 20 saniye içinde aşağıdaki butona bas ve arenaya gir!`
        );
      const joinRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`ox_join:${guildId}`).setLabel('OX Arenasına Katıl!').setEmoji('⚔️').setStyle(ButtonStyle.Success)
      );

      await interaction.reply({ embeds: [joinEmbed], components: [joinRow] });

      // 20sn sonra turları sırayla oynat
      setTimeout(async () => {
        try {
          if (game.players.size === 0) {
            activeOxGames.delete(guildId);
            await game.channel.send('😔 OX yarışmasına kimse katılmadığı için iptal edildi.').catch(() => {});
            return;
          }

          const shuffled = [...OX_QUESTIONS].sort(() => crypto.randomInt(-1, 2));
          const chosenQuestions = shuffled.slice(0, rounds);

          for (let r = 0; r < chosenQuestions.length; r++) {
            if (game.players.size === 0) break;
            const item = chosenQuestions[r];
            game.phase = 'question';
            game.answers.clear();

            const qEmbed = new EmbedBuilder()
              .setColor(COLORS.ICE)
              .setTitle(`⭕❌ OX Tur ${r + 1} / ${chosenQuestions.length} — Hayatta Kalan: ${game.players.size}`)
              .setDescription(`**Soru:**\n> ${item.q}\n\n⏰ **12 saniyen var!**`)
              .setFooter({ text: 'Doğruysa ⭕ O, Yanlışsa ❌ X butonuna tıkla!' });
            const qRow = new ActionRowBuilder().addComponents(
              new ButtonBuilder().setCustomId(`ox_ans:${guildId}:O`).setLabel('O (Doğru)').setEmoji('⭕').setStyle(ButtonStyle.Success),
              new ButtonBuilder().setCustomId(`ox_ans:${guildId}:X`).setLabel('X (Yanlış)').setEmoji('❌').setStyle(ButtonStyle.Danger)
            );

            const qMsg = await game.channel.send({ embeds: [qEmbed], components: [qRow] });
            await new Promise((res) => setTimeout(res, 12_000));

            game.phase = 'reveal';
            const correctChoice = item.a ? 'O' : 'X';
            const eliminated = [];
            for (const pid of [...game.players]) {
              if (game.answers.get(pid) !== correctChoice) {
                game.players.delete(pid);
                eliminated.push(pid);
              }
            }

            await qMsg
              .edit({
                embeds: [
                  new EmbedBuilder()
                    .setColor(COLORS.GOLD)
                    .setTitle(`📣 Tur ${r + 1} Sonucu: Cevap ${item.a ? '⭕ O (DOĞRU)' : '❌ X (YANLIŞ)'}!`)
                    .setDescription(
                      `✅ **Kalanlar (${game.players.size}):** ${game.players.size ? [...game.players].map((id) => `<@${id}>`).join(', ') : 'Kimse kalmadı!'}\n` +
                        `💀 **Elenenler (${eliminated.length}):** ${eliminated.length ? eliminated.slice(0, 12).map((id) => `<@${id}>`).join(', ') : 'Yok!'}`
                    ),
                ],
                components: [],
              })
              .catch(() => {});

            if (game.players.size <= 1 && r + 1 < chosenQuestions.length) break;
            await new Promise((res) => setTimeout(res, 3000));
          }

          const winners = [...game.players];
          for (const wid of winners) {
            addWon(guildId, wid, reward);
            addXp(guildId, wid, 100);
          }

          await game.channel.send({
            embeds: [
              new EmbedBuilder()
                .setColor(winners.length ? COLORS.GREEN : COLORS.RED)
                .setTitle('🏆 METİN2 TR OX YARIŞMASI TAMAMLANDI!')
                .setDescription(
                  winners.length
                    ? `🎉 **KAZANAN(LAR):** ${winners.map((id) => `<@${id}>`).join(', ')}\n💰 Her birine **+${reward} Won** & **+100 XP** yatırıldı!`
                    : '💀 Bu sefer herkes elendi! Bir sonraki OX etkinliğinde görüşürüz!'
                )
                .setTimestamp(),
            ],
          });
        } finally {
          activeOxGames.delete(guildId);
        }
      }, 20_000);
      return;
    }

    if (cmd === 'rekor-gonder') {
      const cat = interaction.options.getString('kategori', true);
      const val = interaction.options.getString('deger', true).slice(0, 80);
      const note = interaction.options.getString('aciklama', true).slice(0, 220);
      const img = (interaction.options.getString('gorsel_link') || '').trim();
      const safeImg = isValidHttpUrl(img) ? img : '';

      const res = ctx.db
        .prepare(
          'INSERT INTO hall_of_fame (guild_id, user_id, category, value_text, note, image_url, approved, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)'
        )
        .run(guildId, interaction.user.id, cat, val, note, safeImg, Date.now());
      const recId = res.lastInsertRowid;

      const staffCh =
        interaction.guild.channels.cache.find((c) => c.type === ChannelType.GuildText && c.name.includes('yetkili-sohbet')) ||
        interaction.guild.channels.cache.find((c) => c.type === ChannelType.GuildText && c.name.includes('log-kayitlari'));

      if (staffCh) {
        const embed = new EmbedBuilder()
          .setColor(COLORS.GOLD)
          .setTitle(`🏆 Yeni Şeref Tablosu Rekor Başvurusu (#${recId})`)
          .setDescription(
            `**Üye:** <@${interaction.user.id}>\n**Kategori:** \`${cat}\`\n**Değer:** **${val}**\n**Açıklama:** ${note}`
          )
          .setTimestamp();
        if (safeImg) embed.setImage(safeImg);

        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(`hof_ok:${recId}`).setLabel('Onayla (+200 Won)').setEmoji('✅').setStyle(ButtonStyle.Success),
          new ButtonBuilder().setCustomId(`hof_no:${recId}`).setLabel('Reddet').setEmoji('❌').setStyle(ButtonStyle.Danger)
        );
        await staffCh.send({ embeds: [embed], components: [row] }).catch(() => {});
      }

      return interaction.reply({
        content: `✅ Rekor başvurun (**${val}**) yetkili onayına gönderildi! Onaylanınca \`/seref-tablosu\` listesine eklenecek ve **+200 Won** kazanacaksın.`,
        flags: MessageFlags.Ephemeral,
      });
    }

    if (cmd === 'seref-tablosu') {
      const rows = ctx.db
        .prepare('SELECT * FROM hall_of_fame WHERE guild_id = ? AND approved = 1 ORDER BY id DESC LIMIT 12')
        .all(guildId);

      const catLabels = { hidra: '🐉 Hidra', meley: '🔥 Meley', basma: '⚒️ +Basma', hasar: '⚔️ Hasar' };
      const desc =
        rows.length > 0
          ? rows
              .map((r, i) => `**${i + 1}.** ${catLabels[r.category] || r.category} • **${r.value_text}** — <@${r.user_id}>\n└ *${r.note}*`)
              .join('\n\n')
          : '*Henüz onaylı rekor yok! İlk rekoru sen kaydetmek için `/rekor-gonder` kullan!*';

      return interaction.reply({
        embeds: [
          new EmbedBuilder()
            .setColor(COLORS.GOLD)
            .setAuthor({ name: 'YASAN MT2 • HALL OF FAME' })
            .setTitle('🏆 YASAN MT2 Şeref Tablosu')
            .setDescription(desc)
            .setFooter({ text: 'Sen de rekorunu paylaşmak için /rekor-gonder yaz!' })
            .setTimestamp(),
        ],
      });
    }
  },

  async onButton(interaction, ctx) {
    const parts = interaction.customId.split(':');
    const guildId = interaction.guild.id;

    if (parts[0] === 'ox_join') {
      const game = activeOxGames.get(parts[1]);
      if (!game || game.phase !== 'join') {
        return interaction.reply({ content: '⏰ OX kayıt süresi kapandı!', flags: MessageFlags.Ephemeral });
      }
      if (game.players.has(interaction.user.id)) {
        return interaction.reply({ content: 'ℹ️ Zaten OX arenadasın!', flags: MessageFlags.Ephemeral });
      }
      game.players.add(interaction.user.id);
      return interaction.reply({
        content: `⚔️ OX arenasına katıldın! (Toplam yarışmacı: **${game.players.size}**)`,
        flags: MessageFlags.Ephemeral,
      });
    }

    if (parts[0] === 'ox_ans') {
      const [, gId, choice] = parts;
      const game = activeOxGames.get(gId);
      if (!game || game.phase !== 'question') {
        return interaction.reply({ content: '⏰ Bu sorunun süresi bitti!', flags: MessageFlags.Ephemeral });
      }
      if (!game.players.has(interaction.user.id)) {
        return interaction.reply({ content: '⚠️ Bu OX turunda aktif yarışmacı değilsin.', flags: MessageFlags.Ephemeral });
      }
      game.answers.set(interaction.user.id, choice);
      return interaction.reply({
        content: `✅ Cevabın kaydedildi: **${choice === 'O' ? '⭕ O (Doğru)' : '❌ X (Yanlış)'}**`,
        flags: MessageFlags.Ephemeral,
      });
    }

    if (parts[0] === 'hof_ok' || parts[0] === 'hof_no') {
      if (!interaction.member.permissions.has(PermissionFlagsBits.ManageMessages)) {
        return interaction.reply({ content: '❌ Sadece yetkililer onaylayabilir.', flags: MessageFlags.Ephemeral });
      }
      const recId = Number(parts[1]);
      const rec = ctx.db.prepare('SELECT * FROM hall_of_fame WHERE id = ?').get(recId);
      if (!rec) return interaction.reply({ content: '⚠️ Kayıt bulunamadı.', flags: MessageFlags.Ephemeral });

      if (parts[0] === 'hof_ok') {
        ctx.db.prepare('UPDATE hall_of_fame SET approved = 1, approved_by = ? WHERE id = ?').run(interaction.user.id, recId);
        addWon(guildId, rec.user_id, 200);
        addXp(guildId, rec.user_id, 50);
        return interaction.update({
          content: `✅ **#${recId}** onaylandı (<@${interaction.user.id}>) — <@${rec.user_id}> **+200 Won** kazandı ve \`/seref-tablosu\` listesine eklendi!`,
          components: [],
        });
      }
      ctx.db.prepare('DELETE FROM hall_of_fame WHERE id = ?').run(recId);
      return interaction.update({
        content: `❌ **#${recId}** reddedildi (<@${interaction.user.id}>).`,
        components: [],
      });
    }
  },
};
