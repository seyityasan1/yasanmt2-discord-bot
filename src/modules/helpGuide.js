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
const { COLORS, MEMBER_ROLE_NAME, UNREGISTERED_ROLE_NAME } = require('../../config');

const HELP_MARKER = '📖 **YASAN MT2 SUNUCU REHBERİ**';

function buildMainHubEmbed(guild) {
  const find = (kw) => guild?.channels?.cache?.find((c) => c.name.includes(kw));
  const rolesCh = find('rol-secimi');
  const newsCh = find('metin2-resmi-haberler');
  const bossCh = find('boss-ve-zindan');
  const botCh = find('bot-komut');
  const gwCh = find('cekilisler');
  const musicCh = find('7/24 Müzik');
  const jtcCh = find('Özel Oda Oluştur');
  const supportCh = find('destek-ve-iletisim');

  return new EmbedBuilder()
    .setColor(COLORS.GOLD)
    .setAuthor({ name: 'YASAN MT2 • BAŞLANGIÇ & ÖZELLİK REHBERİ' })
    .setTitle('🐍 Sunucuda Neler Var? (10 Saniyede Özet)')
    .setDescription(
      'Her şey çok basit — bilmen gereken sadece **5 temel bölüm** var. Detaylı komutları görmek için **aşağıdaki butonlara tıkla** (sadece sana görünür, sohbeti kirletmez)!\n\n' +
        `🎭 **1. Sınıfını, Bayrağını & Bildirimlerini Seç**\n` +
        `└ ${rolesCh ? `<#${rolesCh.id}>` : '`#rol-secimi`'} kanalından tek tıkla Ninja/Savaşçı/Sura/Şaman, bayrağın ve video bildirimlerini al.\n\n` +
        `📢 **2. Metin2 TR Canlı Bakım, Happy Hour & Wiki**\n` +
        `└ ${newsCh ? `<#${newsCh.id}>` : '`#metin2-resmi-haberler`'} kanalında resmi bakım & %EP haberleri otomatik düşer. Her yerde \`/wiki\` ve \`/rehber\` yazabilirsin.\n\n` +
        `🐉 **3. Boss Ekibi Bul & Özel Ses Odası Aç**\n` +
        `└ ${bossCh ? `<#${bossCh.id}>` : '`#boss-ve-zindan-ekip`'} kanalında \`/parti-kur\` ile Hidra/Meley ekibi kur; ${jtcCh ? `<#${jtcCh.id}>` : '`➕・Özel Oda Oluştur`'} odasına girince kendi özel odan açılır.\n\n` +
        `⚒️ **4. YASAN Demircisi (+15), Won & Seviye Sistemi**\n` +
        `└ ${botCh ? `<#${botCh.id}>` : '`#bot-komut`'} kanalında \`/gunluk\` ve \`/avlan\` ile Won kas, \`/bas\` ile **Yılan Hançeri +15** dene, \`/magaza\`'dan **2x Çekiliş Bileti** al!\n\n` +
        `🎁 **5. Çekilişler, 7/24 Müzik & Destek**\n` +
        `└ ${gwCh ? `<#${gwCh.id}>` : '`#cekilisler`'}'de tek tıkla katıl, ${musicCh ? `<#${musicCh.id}>` : '`🎵・7/24 Müzik`'} odasında kesintisiz müzik dinle, sorun için ${supportCh ? `<#${supportCh.id}>` : '`#destek-ve-iletisim`'} kullan.`
    )
    .setFooter({ text: 'Herhangi bir kanalda /yardim yazarak da bu menüyü açabilirsin • YASAN MT2' })
    .setTimestamp();
}

function buildHubButtons() {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('help_cat:metin2').setLabel('Metin2 Bilgi & Boss').setEmoji('📖').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('help_cat:eco').setLabel('Demirci & Ekonomi').setEmoji('⚒️').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId('help_cat:rank').setLabel('Seviye, Klip & Rekor').setEmoji('🏆').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('help_cat:voice').setLabel('Müzik, Oda & Çekiliş').setEmoji('🔊').setStyle(ButtonStyle.Secondary)
    ),
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('help_cat:staff').setLabel('Yetkili Komutları').setEmoji('🛡️').setStyle(ButtonStyle.Secondary)
    ),
  ];
}

function buildCategoryEmbed(cat) {
  if (cat === 'metin2') {
    return new EmbedBuilder()
      .setColor(COLORS.ICE)
      .setTitle('📖 Metin2 TR Bilgi, Haber & Boss Komutları')
      .setDescription(
        '• **`/wiki <arama>`** — Resmi Metin2 TR Wiki’de anlık arama *(yazarken otomatik tamamlar, oyun içi ikonla gelir!)*\n' +
          '  *Örnek:* `/wiki Yılan Hançeri`, `/wiki Hidra`, `/wiki Büyülü Metal`\n\n' +
          '• **`/metin2-haberler`** — Resmi Metin2 TR **Bakım**, **Mutlu Saatler (%EP)**, **Nesne Market** ve **Oyun Event** duyurularını anında gör.\n\n' +
          '• **`/rehber`** — Boss Element/Direnç tablosu, Yılan Silahları (+0→+15), Yohara Sung Ma, Mitsi Simya ve Sınıf Efsun rehberi.\n\n' +
          '• **`/parti-kur`** — Hidra, Meley, Alastor, Nemere, Razadör veya Yohara için butonlu canlı ekip ilanı aç + tek tıkla parti ses odası oluştur!'
      )
      .setFooter({ text: 'YASAN MT2 • Metin2 TR Yardım' });
  }

  if (cat === 'eco') {
    return new EmbedBuilder()
      .setColor(COLORS.GOLD)
      .setTitle('⚒️ YASAN Demircisi (+15) & Sanal Won Ekonomisi')
      .setDescription(
        '*Bu komutları `#bot-komut` kanalında kullanman önerilir!*\n\n' +
          '• **`/gunluk`** — 24 saatte bir ücretsiz Won al. Her gün girersen seri büyür; **3. günde 📜 Kutsama**, **7. günde ✨ Büyülü Metal** hediye!\n\n' +
          '• **`/avlan`** — 20 dakikada bir **🪨 Metin Kes**, **🎣 Balık Tut** veya **🐉 Solo Hidra Dene** — Won ve basma taşı düşür!\n\n' +
          '• **`/bas`** — **YASAN Demircisi!** 🐍 Yılan Hançeri (+15’e kadar!), Zodyak, Kyanit veya Dolunay bas!\n' +
          '  *(🔨 Demirci kırar • 📜 Kutsama -1 düşürür • 📘 El Kitabı +%10 şans • ✨ Büyülü Metal hiç düşürmez! +13/+14/+15 geçince `#arti-basma-ve-itemler` kanalına duyuru düşer!)*\n\n' +
          '• **`/duello @uye <bahis>`** — Başka bir üyeyle Won bahisli 1v1 Metin2 PvP kapışması yap!\n\n' +
          '• **`/magaza`** — Kazandığın Won’larla Kutsama Kağıdı, El Kitabı, Büyülü Metal veya **🎟️ Çekiliş 2x Şans Bileti** satın al!'
      )
      .setFooter({ text: 'YASAN MT2 • Demirci & Ekonomi' });
  }

  if (cat === 'rank') {
    return new EmbedBuilder()
      .setColor(COLORS.GREEN)
      .setTitle('🏆 Seviye, Sıralama, Klip & Rekor Komutları')
      .setDescription(
        '• **`/profil [uye]`** — Metin2 rütbeni (`1. Köy Savaşçısı` → `Yohara Şampiyonu`), XP çubuğunu, Won bakiyeni, ses süreni ve en yüksek +basmanı gör.\n' +
          '  *(Sohbette yazdıkça ve ses odalarında takıldıkça otomatik XP kazanırsın!)*\n\n' +
          '• **`/siralama`** — **Aylık Sezon XP**, **Genel Seviye**, **Won Zenginleri**, **En Yüksek +Basma** ve **Ses Aktifliği** liderlik tabloları.\n\n' +
          '• **`/rekor-gonder`** — Hidra hasarı, Meley süresi veya efsane +basma rekorunu gönder; yetkili onaylayınca **`/seref-tablosu`**’na gir + **+200 Won** kazan!\n\n' +
          '• **`/klip-gonder`** — YASAN Shorts/Reels’te çıkabilecek +basma, drop veya komik anını yolla; onaylanınca **+150 Won** kazan!\n\n' +
          '• **`/oneri <fikir>`** — Video fikri veya sunucu önerisi gönder — topluluk oy versin, alt başlıkta tartışılsın!\n\n' +
          '• **`/istatistik`** — Sunucunun canlı üye ve aktivite istatistiklerini gör.'
      )
      .setFooter({ text: 'YASAN MT2 • Topluluk & Rekabet' });
  }

  if (cat === 'voice') {
    return new EmbedBuilder()
      .setColor(COLORS.PURPLE)
      .setTitle('🔊 7/24 Müzik, Özel Ses Odaları, Çekiliş & Destek')
      .setDescription(
        '• **`🎵・7/24 Müzik` Odası:** Sadece botun müzik çaldığı, kimsenin konuşamadığı huzurlu dinleme odası! Hangi radyonun çaldığını görmek için `/radyo-durum` yazabilirsin.\n\n' +
          '• **`➕・Özel Oda Oluştur`:** Bu ses odasına girdiğin an sadece sana ait özel ses odası açılır (oda yöneticisi sen olursun; herkes çıkınca otomatik silinir).\n\n' +
          '• **`#cekilisler`:** Çekiliş başladığında **🎉 Çekilişe Katıl** butonuna tıkla! `/magaza`’dan **🎟️ 2x Şans Bileti** aldıysan katıldığında otomatik 2 kat şansın aktif olur.\n\n' +
          '• **`#rol-secimi`:** YouTube Shorts, Instagram Reels, Canlı Yayın, Çekiliş ve Boss bildirim rollerini istediğin zaman açıp kapatabilirsin.\n\n' +
          '• **`#destek-ve-iletisim`:** Şikayet, ödül teslimi, iş birliği veya lonca başvurusu için tek tıkla özel destek talebi açabilirsin.'
      )
      .setFooter({ text: 'YASAN MT2 • Ses & Sunucu Özellikleri' });
  }

  // Yetkili komutları
  return new EmbedBuilder()
    .setColor(COLORS.ORANGE)
    .setTitle('🛡️ Yetkili & Kurucu Komutları Özeti')
    .setDescription(
      '**📣 Duyuru & İçerik:**\n' +
        '• `/duyuru` • `/yayin-ac` • `/video-paylas` • `/reels-paylas` • `/son-videoyu-paylas` • `/anket`\n\n' +
        '**🎁 Çekiliş & Etkinlik:**\n' +
        '• `/cekilis-olustur` *(opsiyonel `gerekli_rol` ve `bonus_rol` 2x şans!)* • `/cekilis-bitir` • `/cekilis-yeniden-cek`\n' +
        '• `/ox-baslat` *(elemeli Metin2 OX yarışması!)*\n\n' +
        '**📻 7/24 Müzik Kontrolü:**\n' +
        '• `/radyo-cal` • `/radyo-durdur` • `/radyo-panel` *(tek tık kumanda)*\n\n' +
        '**🛡️ Moderasyon, Kayıt & Sağlık:**\n' +
        '• `/kayit-et` • `/uyar` *(3 uyarı oto 1sa, 5 oto 24sa)* • `/sicil` • `/sustur` • `/temizle` • `/kanal-kilit` • `/yavas-mod`\n' +
        '• `/bot-saglik` *(RAM / Ping / SQLite / Modül durumu)*'
    )
    .setFooter({ text: 'Sadece yetkili roller bu komutları kullanabilir • YASAN MT2' });
}

async function ensureHelpChannel(guild, botUserId) {
  let ch = guild.channels.cache.find(
    (c) => c.type === ChannelType.GuildText && c.name.includes('nasil-kullanilir')
  );

  if (!ch) {
    const annCat = guild.channels.cache.find(
      (c) => c.type === ChannelType.GuildCategory && /kanal|duyuru/i.test(c.name)
    );
    const memberRole = guild.roles.cache.find((r) => r.name === MEMBER_ROLE_NAME);
    const unregRole = guild.roles.cache.find((r) => r.name === UNREGISTERED_ROLE_NAME);

    const overwrites = [
      { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] },
    ];
    if (unregRole) {
      overwrites.push({ id: unregRole.id, deny: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] });
    }
    if (memberRole) {
      overwrites.push({
        id: memberRole.id,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory],
        deny: [PermissionFlagsBits.SendMessages, PermissionFlagsBits.AddReactions],
      });
    }

    try {
      ch = await guild.channels.create({
        name: '📖・nasil-kullanilir',
        type: ChannelType.GuildText,
        parent: annCat ? annCat.id : undefined,
        position: 0,
        topic: 'YASAN MT2 sunucusundaki tüm özelliklerin basit, butonlu kullanım rehberi.',
        permissionOverwrites: overwrites,
      });
      console.log(`📖 #${ch.name} rehber kanalı otomatik oluşturuldu (${guild.name}).`);
    } catch (err) {
      console.log(`⚠️ #nasil-kullanilir oluşturulamadı: ${err.message}`);
      return null;
    }
  }

  // Kanalda rehber kartı yoksa gönder, varsa güncel tut
  try {
    const recent = await ch.messages.fetch({ limit: 10 }).catch(() => null);
    const existing = recent?.find((m) => m.author?.id === botUserId && (m.content || '').startsWith(HELP_MARKER));
    const payload = {
      content: HELP_MARKER,
      embeds: [buildMainHubEmbed(guild)],
      components: buildHubButtons(),
    };
    if (existing) {
      await existing.edit(payload).catch(() => {});
    } else {
      await ch.send(payload);
    }
  } catch (err) {
    console.log(`⚠️ Rehber kartı gönderim uyarısı: ${err.message}`);
  }

  return ch;
}

module.exports = {
  id: 'help-guide',
  buttonPrefixes: ['help_'],
  commands: [
    new SlashCommandBuilder()
      .setName('yardim')
      .setDescription('📖 Sunucudaki tüm özellikleri ve komutları basit, anlaşılır menüyle gör'),
  ],

  async init(ctx) {
    for (const [, guild] of ctx.client.guilds.cache) {
      await ensureHelpChannel(guild, ctx.client.user.id);
    }
  },

  async onCommand(interaction) {
    return interaction.reply({
      embeds: [buildMainHubEmbed(interaction.guild)],
      components: buildHubButtons(),
      flags: MessageFlags.Ephemeral,
    });
  },

  async onButton(interaction) {
    const [, cat] = interaction.customId.split(':');
    if (cat === 'staff' && !interaction.member.permissions.has(PermissionFlagsBits.ManageMessages)) {
      return interaction.reply({
        content: '🛡️ Bu bölüm sadece yetkililer içindir — üye komutları için üstteki 4 butonu kullanabilirsin!',
        flags: MessageFlags.Ephemeral,
      });
    }
    return interaction.reply({
      embeds: [buildCategoryEmbed(cat)],
      flags: MessageFlags.Ephemeral,
    });
  },
};
