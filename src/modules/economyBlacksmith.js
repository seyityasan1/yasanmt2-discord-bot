const crypto = require('crypto');
const {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  MessageFlags,
} = require('discord.js');
const { COLORS } = require('../../config');
const { ensureProfile, addWon, addXp } = require('../core/profiles');
const { checkCooldown } = require('../core/guards');

const BS_ITEMS = {
  yilan_hanceri: { key: 'yilan_hanceri', name: '🐍 Yılan Hançeri', maxPlus: 15, baseCost: 40 },
  zodyak_hancer: { key: 'zodyak_hancer', name: '🗡️ Zodyak Hançer', maxPlus: 9, baseCost: 25 },
  kyanit_kilic: { key: 'kyanit_kilic', name: '⚔️ Kyanit Kılıç', maxPlus: 9, baseCost: 30 },
  dolunay: { key: 'dolunay', name: '🌙 Dolunay Kılıcı', maxPlus: 9, baseCost: 15 },
};

// +0 -> +15 arası gerçekçi Metin2 gerilimli başarı oranları
const SUCCESS_RATES = [95, 90, 85, 78, 70, 62, 52, 42, 34, 28, 24, 20, 17, 14, 11];

const SHOP_ITEMS = {
  blessing: { id: 'blessing', name: '📜 Kutsama Kağıdı (x1)', desc: 'Yanınca item kırılmaz, sadece -1 düşer.', price: 120, col: 'blessings' },
  manual: { id: 'manual', name: '📘 Demirci El Kitabı (x1)', desc: 'Yanınca -1 düşer ama +%10 ekstra geçme şansı verir!', price: 220, col: 'manuals' },
  metal: { id: 'metal', name: '✨ Büyülü Metal (x1)', desc: 'Yanınca item NE KIRILIR NE SEVİYE DÜŞER!', price: 450, col: 'magic_metals' },
  ticket: { id: 'ticket', name: '🎟️ Çekiliş 2x Şans Bileti', desc: 'Katıldığın sıradaki çekilişte 2 kat kazanma şansı verir!', price: 600, col: 'giveaway_tickets' },
};

// Bekleyen PvP düello davetleri
const pendingDuels = new Map();

function getOrCreateItem(db, guildId, userId, itemKey) {
  let row = db
    .prepare('SELECT * FROM blacksmith_items WHERE guild_id = ? AND user_id = ? AND item_key = ?')
    .get(guildId, userId, itemKey);
  if (!row) {
    db.prepare(
      'INSERT INTO blacksmith_items (guild_id, user_id, item_key, plus_level, attempts, updated_at) VALUES (?, ?, ?, 0, 0, ?)'
    ).run(guildId, userId, itemKey, Date.now());
    row = { guild_id: guildId, user_id: userId, item_key: itemKey, plus_level: 0, attempts: 0 };
  }
  return row;
}

function buildBlacksmithEmbed(user, profile, itemDef, itemRow) {
  const cur = itemRow.plus_level;
  const next = cur + 1;
  const rate = cur < itemDef.maxPlus ? SUCCESS_RATES[Math.min(cur, SUCCESS_RATES.length - 1)] : 0;
  const cost = itemDef.baseCost + cur * 18;

  const embed = new EmbedBuilder()
    .setColor(cur >= 13 ? COLORS.GOLD : cur >= 9 ? COLORS.ICE : COLORS.ORANGE)
    .setAuthor({ name: `⚒️ YASAN DEMİRCİSİ • ${user.username}` })
    .setTitle(`${itemDef.name} **+${cur}** ${cur >= itemDef.maxPlus ? '👑 (MAKSİMUM!)' : `➜ +${next}`}`)
    .setDescription(
      cur >= itemDef.maxPlus
        ? `🏆 **EFSANE!** Bu eşya zaten maksimum **+${itemDef.maxPlus}** seviyesinde!`
        : `📊 **Geçme Şansı:** **%${rate}** *(El Kitabı ile %${Math.min(98, rate + 10)})*\n` +
            `💰 **Basım Ücreti:** **${cost} Won**\n` +
            `👛 **Bakiyen:** **${profile.won} Won**\n\n` +
            `🎒 **Basma Taşların:**\n` +
            `• 📜 Kutsama Kağıdı: **${profile.blessings}** • 📘 El Kitabı: **${profile.manuals}** • ✨ Büyülü Metal: **${profile.magic_metals}**`
    )
    .setFooter({ text: `Toplam deneme: ${itemRow.attempts} • Taş almak için /magaza • YASAN MT2` })
    .setTimestamp();
  return embed;
}

function buildBlacksmithButtons(userId, itemKey, profile, itemDef, itemRow) {
  const maxed = itemRow.plus_level >= itemDef.maxPlus;
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`bs_up:normal:${itemKey}:${userId}`)
      .setLabel('Demirci (Kırılır!)')
      .setEmoji('🔨')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(maxed),
    new ButtonBuilder()
      .setCustomId(`bs_up:blessing:${itemKey}:${userId}`)
      .setLabel(`Kutsama (${profile.blessings})`)
      .setEmoji('📜')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(maxed || profile.blessings <= 0),
    new ButtonBuilder()
      .setCustomId(`bs_up:manual:${itemKey}:${userId}`)
      .setLabel(`El Kitabı +10% (${profile.manuals})`)
      .setEmoji('📘')
      .setStyle(ButtonStyle.Success)
      .setDisabled(maxed || profile.manuals <= 0),
    new ButtonBuilder()
      .setCustomId(`bs_up:metal:${itemKey}:${userId}`)
      .setLabel(`Büyülü Metal (${profile.magic_metals})`)
      .setEmoji('✨')
      .setStyle(ButtonStyle.Success)
      .setDisabled(maxed || profile.magic_metals <= 0)
  );
}

function buildShopEmbed(profile) {
  const lines = Object.values(SHOP_ITEMS).map(
    (it) => `**${it.name}** — 💰 **${it.price} Won**\n└ *${it.desc}*`
  );
  return new EmbedBuilder()
    .setColor(COLORS.GOLD)
    .setAuthor({ name: 'YASAN MT2 • TOPLULUK MAĞAZASI' })
    .setTitle('🛒 Sanal Won Ödül Mağazası')
    .setDescription(
      `👛 **Mevcut Bakiyen:** **${profile.won} Won**\n` +
        `🎒 📜 Kutsama: **${profile.blessings}** | 📘 El Kitabı: **${profile.manuals}** | ✨ Metal: **${profile.magic_metals}** | 🎟️ 2x Çekiliş Bileti: **${profile.giveaway_tickets}**\n\n` +
        lines.join('\n\n')
    )
    .setFooter({ text: 'Satın almak için aşağıdaki butonlara tıkla • /gunluk ve /avlan ile Won kas!' });
}

function buildShopButtons(userId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`eco_buy:blessing:${userId}`).setLabel('Kutsama (120W)').setEmoji('📜').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`eco_buy:manual:${userId}`).setLabel('El Kitabı (220W)').setEmoji('📘').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`eco_buy:metal:${userId}`).setLabel('Büyülü Metal (450W)').setEmoji('✨').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`eco_buy:ticket:${userId}`).setLabel('2x Çekiliş (600W)').setEmoji('🎟️').setStyle(ButtonStyle.Success)
  );
}

module.exports = {
  id: 'economy-blacksmith',
  buttonPrefixes: ['bs_', 'eco_'],
  commands: [
    new SlashCommandBuilder()
      .setName('bas')
      .setDescription('⚒️ YASAN Demircisi — Yılan Hançeri +15, Zodyak, Kyanit +Basma Simülatörü!')
      .addStringOption((opt) =>
        opt
          .setName('item')
          .setDescription('Hangi eşyayı basmak istiyorsun? (Varsayılan: Yılan Hançeri)')
          .setRequired(false)
          .addChoices(...Object.values(BS_ITEMS).map((i) => ({ name: `${i.name} (Maks +${i.maxPlus})`, value: i.key })))
      ),

    new SlashCommandBuilder()
      .setName('gunluk')
      .setDescription('💰 Günlük Won ödülünü ve 7 günlük giriş serisi bonusunu al'),

    new SlashCommandBuilder()
      .setName('avlan')
      .setDescription('🐉 Metin kes, balık tut veya Solo Hidra dene — Won & Basma taşı kazan!'),

    new SlashCommandBuilder()
      .setName('duello')
      .setDescription('⚔️ Başka bir üyeyle Won bahisli 1v1 Metin2 PvP düellosu yap')
      .addUserOption((opt) => opt.setName('rakip').setDescription('Düello atacağın üye').setRequired(true))
      .addIntegerOption((opt) =>
        opt.setName('bahis').setDescription('Bahis miktarı (20 - 5000 Won)').setMinValue(20).setMaxValue(5000).setRequired(true)
      ),

    new SlashCommandBuilder()
      .setName('magaza')
      .setDescription('🛒 Kazandığın Won ile Kutsama Kağıdı, Büyülü Metal ve 2x Çekiliş Bileti al'),
  ],

  async onCommand(interaction, ctx) {
    const cmd = interaction.commandName;
    const guildId = interaction.guild.id;
    const userId = interaction.user.id;
    const profile = ensureProfile(guildId, userId);

    if (cmd === 'bas') {
      const itemKey = interaction.options.getString('item') || 'yilan_hanceri';
      const itemDef = BS_ITEMS[itemKey] || BS_ITEMS.yilan_hanceri;
      const itemRow = getOrCreateItem(ctx.db, guildId, userId, itemDef.key);
      return interaction.reply({
        embeds: [buildBlacksmithEmbed(interaction.user, profile, itemDef, itemRow)],
        components: [buildBlacksmithButtons(userId, itemDef.key, profile, itemDef, itemRow)],
      });
    }

    if (cmd === 'gunluk') {
      const now = Date.now();
      const DAY = 24 * 60 * 60 * 1000;
      const elapsed = now - (profile.last_daily_at || 0);
      if (elapsed < DAY) {
        const nextUnix = Math.floor(((profile.last_daily_at || 0) + DAY) / 1000);
        return interaction.reply({
          content: `⏰ Günlük ödülünü zaten aldın! Sonraki ödül: <t:${nextUnix}:R>`,
          flags: MessageFlags.Ephemeral,
        });
      }

      const streak = elapsed < 48 * 60 * 60 * 1000 ? (profile.daily_streak || 0) + 1 : 1;
      const bonusWon = 150 + Math.min(7, streak) * 35;
      const bonusMetal = streak % 7 === 0 ? 1 : 0;
      const bonusBlessing = streak % 3 === 0 ? 1 : 0;

      ctx.db
        .prepare(
          `UPDATE user_profiles
           SET won = won + ?, daily_streak = ?, last_daily_at = ?, magic_metals = magic_metals + ?, blessings = blessings + ?, updated_at = ?
           WHERE guild_id = ? AND user_id = ?`
        )
        .run(bonusWon, streak, now, bonusMetal, bonusBlessing, now, guildId, userId);
      addXp(guildId, userId, 40);

      const extras = [];
      if (bonusBlessing) extras.push('📜 **+1 Kutsama Kağıdı** (3. gün bonusu!)');
      if (bonusMetal) extras.push('✨ **+1 Büyülü Metal** (7. gün efsane seri bonusu!)');

      const embed = new EmbedBuilder()
        .setColor(COLORS.GOLD)
        .setTitle('💰 Günlük Metin2 Ödülü Alındı!')
        .setDescription(
          `🎉 **+${bonusWon} Won** & **+40 XP** kazandın!\n` +
            `🔥 **Giriş Serisi:** **${streak}. gün** *(her 7. günde bedava ✨ Büyülü Metal!)*\n` +
            `👛 **Yeni Bakiye:** **${profile.won + bonusWon} Won**` +
            (extras.length ? `\n\n🎁 **Seri Bonusların:**\n${extras.join('\n')}` : '')
        )
        .setFooter({ text: 'YASAN MT2 • Günlük Ödül' })
        .setTimestamp();
      return interaction.reply({ embeds: [embed] });
    }

    if (cmd === 'avlan') {
      const now = Date.now();
      const COOLDOWN = 20 * 60 * 1000;
      const elapsed = now - (profile.last_hunt_at || 0);
      if (elapsed < COOLDOWN) {
        const nextUnix = Math.floor(((profile.last_hunt_at || 0) + COOLDOWN) / 1000);
        return interaction.reply({
          content: `⏳ Karakterin dinleniyor! Tekrar avlanmak için: <t:${nextUnix}:R>`,
          flags: MessageFlags.Ephemeral,
        });
      }

      const embed = new EmbedBuilder()
        .setColor(COLORS.GREEN)
        .setTitle('⚔️ Metin2 TR Farm & Avlanma')
        .setDescription(
          'Nereye gitmek istiyorsun? Risk arttıkça ödül büyür!\n\n' +
            '• **🪨 Metin Taşı Kes:** Güvenli farm (`60 – 130 Won` + Kutsama şansı)\n' +
            '• **🎣 Balık Tut:** Sakin şans (`40 – 180 Won` + Altın Sudak sürprizi)\n' +
            '• **🐉 Solo Hidra Dene:** Yüksek risk (`%55` başarı → `250 – 450 Won` + Büyülü Metal şansı; yatarsan `40 Won` pot masrafı!)'
        );
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`eco_hunt:metin:${userId}`).setLabel('Metin Kes').setEmoji('🪨').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`eco_hunt:fish:${userId}`).setLabel('Balık Tut').setEmoji('🎣').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`eco_hunt:hidra:${userId}`).setLabel('Solo Hidra!').setEmoji('🐉').setStyle(ButtonStyle.Danger)
      );
      return interaction.reply({ embeds: [embed], components: [row] });
    }

    if (cmd === 'duello') {
      const opponent = interaction.options.getUser('rakip', true);
      const bet = interaction.options.getInteger('bahis', true);
      if (opponent.bot || opponent.id === userId) {
        return interaction.reply({ content: '❌ Kendine veya bir bota düello atamazsın!', flags: MessageFlags.Ephemeral });
      }
      if (profile.won < bet) {
        return interaction.reply({ content: `❌ Yetersiz Won! Bakiyen: **${profile.won} Won**.`, flags: MessageFlags.Ephemeral });
      }
      const oppProfile = ensureProfile(guildId, opponent.id);
      if (oppProfile.won < bet) {
        return interaction.reply({
          content: `❌ <@${opponent.id}> kullanıcısının bu bahis için yeterli Won'u yok (**${oppProfile.won} Won**).`,
          flags: MessageFlags.Ephemeral,
        });
      }

      const duelId = `${Date.now().toString(36)}${crypto.randomInt(10, 99)}`;
      pendingDuels.set(duelId, {
        challengerId: userId,
        opponentId: opponent.id,
        bet,
        createdAt: Date.now(),
      });
      if (pendingDuels.size > 100) {
        for (const [k, v] of pendingDuels) {
          if (Date.now() - v.createdAt > 120_000) pendingDuels.delete(k);
        }
      }

      const embed = new EmbedBuilder()
        .setColor(COLORS.RED)
        .setTitle('⚔️ METİN2 PvP DÜELLO DAVETİ!')
        .setDescription(
          `<@${userId}>, <@${opponent.id}> oyuncusunu **${bet} Won** bahisli 1v1 düelloya davet etti!\n\n` +
            `Kabul etmek için <@${opponent.id}> aşağıdaki butona tıklasın *(60 sn geçerli)*.`
        );
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`eco_duel_ok:${duelId}`).setLabel('Düelloyu Kabul Et').setEmoji('⚔️').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`eco_duel_no:${duelId}`).setLabel('Reddet').setEmoji('❌').setStyle(ButtonStyle.Danger)
      );
      return interaction.reply({ content: `<@${opponent.id}>`, embeds: [embed], components: [row] });
    }

    if (cmd === 'magaza') {
      return interaction.reply({
        embeds: [buildShopEmbed(profile)],
        components: [buildShopButtons(userId)],
        flags: MessageFlags.Ephemeral,
      });
    }
  },

  async onButton(interaction, ctx) {
    const guildId = interaction.guild.id;
    const userId = interaction.user.id;
    const parts = interaction.customId.split(':');

    // --- DEMİRCİ +BASMA ---
    if (parts[0] === 'bs_up') {
      const [, stone, itemKey, ownerId] = parts;
      if (userId !== ownerId) {
        return interaction.reply({ content: '⚠️ Bu demirci tezgahı başkasına ait! Kendi `/bas` komutunu yaz.', flags: MessageFlags.Ephemeral });
      }
      const cd = checkCooldown('bs', userId, 2500);
      if (cd > 0) {
        return interaction.reply({ content: `⏳ Demirci çekici ısıtıyor, ${cd} sn bekle!`, flags: MessageFlags.Ephemeral });
      }

      const itemDef = BS_ITEMS[itemKey];
      if (!itemDef) return;
      const profile = ensureProfile(guildId, userId);
      const itemRow = getOrCreateItem(ctx.db, guildId, userId, itemKey);

      if (itemRow.plus_level >= itemDef.maxPlus) {
        return interaction.reply({ content: `🏆 Bu eşya zaten maksimum **+${itemDef.maxPlus}**!`, flags: MessageFlags.Ephemeral });
      }

      const cur = itemRow.plus_level;
      const cost = itemDef.baseCost + cur * 18;
      if (profile.won < cost) {
        return interaction.reply({
          content: `❌ Yetersiz Won! Gereken: **${cost} Won**, Bakiyen: **${profile.won} Won** (\`/gunluk\` veya \`/avlan\` yap!).`,
          flags: MessageFlags.Ephemeral,
        });
      }

      // Taş kontrolü
      if (stone === 'blessing' && profile.blessings <= 0) return interaction.reply({ content: '❌ Kutsama Kağıdın kalmadı! `/magaza` ile al.', flags: MessageFlags.Ephemeral });
      if (stone === 'manual' && profile.manuals <= 0) return interaction.reply({ content: '❌ Demirci El Kitabın kalmadı! `/magaza` ile al.', flags: MessageFlags.Ephemeral });
      if (stone === 'metal' && profile.magic_metals <= 0) return interaction.reply({ content: '❌ Büyülü Metalin kalmadı! `/magaza` ile al.', flags: MessageFlags.Ephemeral });

      // Ücret ve taşı düş
      const colDelta = {
        blessings: stone === 'blessing' ? 1 : 0,
        manuals: stone === 'manual' ? 1 : 0,
        magic_metals: stone === 'metal' ? 1 : 0,
      };
      ctx.db
        .prepare(
          `UPDATE user_profiles
           SET won = won - ?, blessings = blessings - ?, manuals = manuals - ?, magic_metals = magic_metals - ?, updated_at = ?
           WHERE guild_id = ? AND user_id = ?`
        )
        .run(cost, colDelta.blessings, colDelta.manuals, colDelta.magic_metals, Date.now(), guildId, userId);

      // Gerilim animasyonu
      await interaction.update({
        embeds: [
          new EmbedBuilder()
            .setColor(COLORS.ORANGE)
            .setTitle(`⚒️ ${itemDef.name} +${cur} ➜ +${cur + 1} Basılıyor...`)
            .setDescription('*Kıvılcımlar uçuşuyor... Demirci çekici indirdi!* 🔥'),
        ],
        components: [],
      });

      await new Promise((r) => setTimeout(r, 1100));

      const baseRate = SUCCESS_RATES[Math.min(cur, SUCCESS_RATES.length - 1)];
      const finalRate = stone === 'manual' ? Math.min(98, baseRate + 10) : baseRate;
      const roll = crypto.randomInt(1, 101);
      const passed = roll <= finalRate;

      let nextPlus = cur;
      let outcomeBanner = '';
      if (passed) {
        nextPlus = cur + 1;
        outcomeBanner = `✅ **TEBRİKLER! EŞYA GEÇTİ!**\n🔥 **${itemDef.name} +${nextPlus}** oldu!`;
        addXp(guildId, userId, 20 + nextPlus * 5);
      } else if (stone === 'metal') {
        nextPlus = cur;
        outcomeBanner = `✨ **YANDI AMA BÜYÜLÜ METAL KURTARDI!**\n**${itemDef.name} +${nextPlus}** seviyesinde kaldı!`;
      } else if (stone === 'blessing' || stone === 'manual') {
        nextPlus = Math.max(0, cur - 1);
        outcomeBanner = `📜 **BAŞARISIZ!** Taş eşyayı korudu ama seviye düştü: **${itemDef.name} +${nextPlus}**`;
      } else {
        nextPlus = 0;
        outcomeBanner = `💥 **DEMİRCİ ALNINI SİLDİ... EŞYA KIRILDI!**\n**${itemDef.name}** sıfırlandı (**+0**)!`;
      }

      ctx.db
        .prepare('UPDATE blacksmith_items SET plus_level = ?, attempts = attempts + 1, updated_at = ? WHERE guild_id = ? AND user_id = ? AND item_key = ?')
        .run(nextPlus, Date.now(), guildId, userId, itemKey);

      const updatedProfile = ensureProfile(guildId, userId);
      if (passed && nextPlus > (updatedProfile.best_plus || 0)) {
        ctx.db
          .prepare('UPDATE user_profiles SET best_plus = ?, best_item = ?, updated_at = ? WHERE guild_id = ? AND user_id = ?')
          .run(nextPlus, itemDef.name, Date.now(), guildId, userId);
      }

      const updatedItem = getOrCreateItem(ctx.db, guildId, userId, itemKey);
      const resEmbed = buildBlacksmithEmbed(interaction.user, updatedProfile, itemDef, updatedItem);
      resEmbed.setDescription(`${outcomeBanner}\n\n${resEmbed.data.description}`);
      if (!passed) resEmbed.setColor(COLORS.RED);
      else if (nextPlus >= 13) resEmbed.setColor(COLORS.GOLD);
      else resEmbed.setColor(COLORS.GREEN);

      await interaction.editReply({
        embeds: [resEmbed],
        components: [buildBlacksmithButtons(userId, itemKey, updatedProfile, itemDef, updatedItem)],
      });

      // +13 / +14 / +15 efsane basım duyurusu!
      if (passed && nextPlus >= 13) {
        const plusCh = interaction.guild.channels.cache.find(
          (c) => c.type === ChannelType.GuildText && c.name.includes('arti-basma')
        );
        if (plusCh && plusCh.id !== interaction.channel.id) {
          await plusCh
            .send({
              embeds: [
                new EmbedBuilder()
                  .setColor(COLORS.GOLD)
                  .setTitle(`🔥 EFSANE BASIM! ${itemDef.name} +${nextPlus}!`)
                  .setDescription(`⚒️ <@${userId}> YASAN Demircisi'nde **${itemDef.name} +${nextPlus}** basmayı başardı! 🏆`)
                  .setTimestamp(),
              ],
            })
            .catch(() => {});
        }
      }
      return;
    }

    // --- AVLANMA ---
    if (parts[0] === 'eco_hunt') {
      const [, mode, ownerId] = parts;
      if (userId !== ownerId) {
        return interaction.reply({ content: '⚠️ Bu avlanma menüsü başkasına ait, kendi `/avlan` komutunu kullan.', flags: MessageFlags.Ephemeral });
      }
      const profile = ensureProfile(guildId, userId);
      const now = Date.now();
      if (now - (profile.last_hunt_at || 0) < 20 * 60 * 1000) {
        return interaction.reply({ content: '⏳ Zaten az önce avlandın!', flags: MessageFlags.Ephemeral });
      }

      ctx.db.prepare('UPDATE user_profiles SET last_hunt_at = ?, updated_at = ? WHERE guild_id = ? AND user_id = ?').run(now, now, guildId, userId);

      let title = '';
      let desc = '';
      let wonGain = 0;
      let color = COLORS.GREEN;

      if (mode === 'metin') {
        wonGain = crypto.randomInt(60, 131);
        const dropBless = crypto.randomInt(1, 101) <= 22;
        if (dropBless) {
          ctx.db.prepare('UPDATE user_profiles SET blessings = blessings + 1 WHERE guild_id = ? AND user_id = ?').run(guildId, userId);
        }
        title = '🪨 Metin Taşı Parçalandı!';
        desc = `**+${wonGain} Won** topladın!` + (dropBless ? '\n🎁 **Şanslı Drop:** 📜 **+1 Kutsama Kağıdı** düştü!' : '');
      } else if (mode === 'fish') {
        wonGain = crypto.randomInt(40, 185);
        title = '🎣 Balık Avı Tamamlandı!';
        desc = wonGain >= 150 ? `🐟 **Altın Sudak yakaladın!** **+${wonGain} Won**!` : `🐟 Güzel av! **+${wonGain} Won** kazandın.`;
      } else {
        const win = crypto.randomInt(1, 101) <= 55;
        if (win) {
          wonGain = crypto.randomInt(250, 451);
          const dropMetal = crypto.randomInt(1, 101) <= 18;
          if (dropMetal) {
            ctx.db.prepare('UPDATE user_profiles SET magic_metals = magic_metals + 1 WHERE guild_id = ? AND user_id = ?').run(guildId, userId);
          }
          title = '🐉 SOLO HİDRA KESİLDİ! 🔥';
          desc = `80K hasarla gemiyi savundun! **+${wonGain} Won**!` + (dropMetal ? '\n💎 **SANDIKTAN ÇIKTI:** ✨ **+1 Büyülü Metal**!' : '');
          color = COLORS.GOLD;
        } else {
          wonGain = -40;
          title = '💀 Hidra Buz Nefesi Yedin!';
          desc = 'Direk dayanamadı... Pot ve tılsım masrafı: **-40 Won**. Bir dahaki sefere!';
          color = COLORS.RED;
        }
      }

      const newBal = addWon(guildId, userId, wonGain);
      addXp(guildId, userId, 25);

      return interaction.update({
        embeds: [
          new EmbedBuilder()
            .setColor(color)
            .setTitle(title)
            .setDescription(`${desc}\n\n👛 **Yeni Bakiye:** **${newBal} Won** • **+25 XP**`)
            .setFooter({ text: '20 dakika sonra tekrar /avlanabilirsin • YASAN MT2' }),
        ],
        components: [],
      });
    }

    // --- MAĞAZA SATIN ALMA ---
    if (parts[0] === 'eco_buy') {
      const [, itemKey, ownerId] = parts;
      if (userId !== ownerId) {
        return interaction.reply({ content: '⚠️ Kendi `/magaza` menünü aç.', flags: MessageFlags.Ephemeral });
      }
      const item = SHOP_ITEMS[itemKey];
      if (!item) return;
      const profile = ensureProfile(guildId, userId);
      if (profile.won < item.price) {
        return interaction.reply({
          content: `❌ Yetersiz Won! Gereken: **${item.price} Won**, Bakiyen: **${profile.won} Won**.`,
          flags: MessageFlags.Ephemeral,
        });
      }

      ctx.db
        .prepare(`UPDATE user_profiles SET won = won - ?, ${item.col} = ${item.col} + 1, updated_at = ? WHERE guild_id = ? AND user_id = ?`)
        .run(item.price, Date.now(), guildId, userId);

      const fresh = ensureProfile(guildId, userId);
      await interaction.update({
        embeds: [buildShopEmbed(fresh)],
        components: [buildShopButtons(userId)],
      });
      return interaction.followUp({
        content: `✅ **${item.name}** satın alındı! Kalan bakiyen: **${fresh.won} Won**.`,
        flags: MessageFlags.Ephemeral,
      });
    }

    // --- DÜELLO KABUL / RET ---
    if (parts[0] === 'eco_duel_ok' || parts[0] === 'eco_duel_no') {
      const duelId = parts[1];
      const duel = pendingDuels.get(duelId);
      if (!duel || Date.now() - duel.createdAt > 65_000) {
        pendingDuels.delete(duelId);
        return interaction.reply({ content: '⏰ Bu düello davetinin süresi doldu.', flags: MessageFlags.Ephemeral });
      }
      if (userId !== duel.opponentId) {
        return interaction.reply({ content: '⚠️ Bu daveti sadece davet edilen oyuncu yanıtlayabilir!', flags: MessageFlags.Ephemeral });
      }
      pendingDuels.delete(duelId);

      if (parts[0] === 'eco_duel_no') {
        return interaction.update({
          embeds: [new EmbedBuilder().setColor(COLORS.RED).setDescription(`❌ <@${duel.opponentId}> düelloyu reddetti.`)],
          components: [],
        });
      }

      const p1 = ensureProfile(guildId, duel.challengerId);
      const p2 = ensureProfile(guildId, duel.opponentId);
      if (p1.won < duel.bet || p2.won < duel.bet) {
        return interaction.update({
          embeds: [new EmbedBuilder().setColor(COLORS.RED).setDescription('❌ Taraflardan birinin bakiyesi artık bahis için yetersiz.')],
          components: [],
        });
      }

      const skills = ['Suikast (Kritik!)', 'Hava Kılıcı Kombo', 'Karanlık Küre', 'Ejderha Kükremesi', 'Bıçak Çevirme 3x', 'Parmak Darbesi'];
      const winnerId = crypto.randomInt(0, 2) === 0 ? duel.challengerId : duel.opponentId;
      const loserId = winnerId === duel.challengerId ? duel.opponentId : duel.challengerId;
      const skill = skills[crypto.randomInt(0, skills.length)];

      addWon(guildId, winnerId, duel.bet);
      addWon(guildId, loserId, -duel.bet);
      addXp(guildId, winnerId, 30);

      return interaction.update({
        embeds: [
          new EmbedBuilder()
            .setColor(COLORS.GOLD)
            .setTitle('⚔️ PvP DÜELLO SONA ERDİ!')
            .setDescription(
              `💥 <@${winnerId}>, **${skill}** ile <@${loserId}> oyuncusunu yere serdi!\n\n` +
                `🏆 **Kazanan:** <@${winnerId}> (**+${duel.bet} Won** & +30 XP)\n` +
                `💀 **Kaybeden:** <@${loserId}> (**-${duel.bet} Won**)`
            )
            .setTimestamp(),
        ],
        components: [],
      });
    }
  },
};
