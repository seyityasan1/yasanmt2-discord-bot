const {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  MessageFlags,
} = require('discord.js');
const { COLORS } = require('../../config');

const GUIDE_PAGES = {
  boss_elements: {
    title: '🧊 Metin2 TR Boss Element & Direnç Tablosu',
    color: COLORS.ICE,
    body:
      '**🐉 Gemi Savunması (Hidra)**\n' +
      '• Element: **Buz** • Gereken: **Buz Tılsımı (Buzun Gücü)** + **Buz Direnci** + **Canavarlara Karşı Güçlü** + yüksek Delici/STR.\n' +
      '• Solo ipucu: Yakut (STR + Ort + Savunma/Direniş) + Dönüşüm/Yılan Hançeri ile 70K–80K+ düz hasar hedeflenir.\n\n' +
      '**🔥 Meley’in İni**\n' +
      '• Element: **Ateş** • Gereken: **Ateş Direnci** + **Ateşin Gücü** + **Canavarlara Karşı** (Heykellerde Yüksek STR & Ort).\n\n' +
      '**❄️ Alastor (Kuzey Rüzgarı)**\n' +
      '• Element: **Buz** • Gereken: Yüksek **Sung Ma İradesi (STR/VIT/RES/INT)** + **Buz Direnci** + **Beceri Hasarına Karşı Koyma**.\n\n' +
      '**🌋 Razadör / 🧊 Nemere / 🌲 Jotun Thrym**\n' +
      '• Razadör: **Ateş** • Nemere: **Buz** • Jotun: **Toprak + Orklara Karşı Güçlü**.',
  },
  yilan_yohara: {
    title: '🐍 Yılan Silahları (+0 → +15) & Yohara Sung Ma Rehberi',
    color: COLORS.GOLD,
    body:
      '**🗡️ Yılan Silahları (Lv.120 / Şampiyon)**\n' +
      '• 3 özel değişken bonus slotu bulunur (**Ortalama Zarar**, **Beceri Hasarı**, **Canavarlara Karşı**, **Yarı İnsan**, **Element Gücü** vb.).\n' +
      '• +10 sonrası basımlarda **Büyülü Metal** veya **Demirci El Kitabı** ile güvenli ilerlemek kritik önem taşır.\n' +
      '• İyi bir Yılan Hançeri başlangıç taban değerleri (Ort/Canavar/Beceri) yüksek geldiğinde +14/+15 basımında oyunun zirvesine çıkar!\n\n' +
      '**⚡ Yohara Sung Ma Statüleri**\n' +
      '• **STR:** Hasarını korur (düşükse hasarın yarıya düşer!).\n' +
      '• **VIT:** Maksimum HP cezasını kaldırır.\n' +
      '• **RES:** Hareket hızı cezasını kaldırır.\n' +
      '• **INT:** Element & zehir/kanama direncini dengeler.',
  },
  simya: {
    title: '💎 Mitsi Simya Dizilim Rehberi (PvM / Boss)',
    color: COLORS.PURPLE,
    body:
      '• **🔴 Mitsi Yakut (En Kritik!):** Saldırı Değeri (STR) + Ortalama Zarar + Savunma / Ort. Zarara Direniş.\n' +
      '• **🟢 Mitsi Yeşim:** Maks. HP + %HP + HP Absorbe (veya HP Yenileme).\n' +
      '• **🔷 Mitsi Elmas:** Beceri Hasarı + Beceri Hasarına Karşı Koyma *(Boss ve Yohara için vazgeçilmez)*.\n' +
      '• **⚫ Mitsi Oniks:** Yakın Dövüş Bloklama + Kritik Direnci + Delici Direnci.\n' +
      '• **🟡 Mitsi Grena:** Maks. SP + SP Absorbe / SP Yenileme.\n' +
      '• **🔵 Mitsi Safir:** PvP odaklıysa sınıf savunma/güç; saf PvM için set bonusu tamamlama önceliklidir.',
  },
  sinif_efsun: {
    title: '⚔️ Sınıflara Göre İdeal PvM & PvP Efsun Özeti',
    color: COLORS.GREEN,
    body:
      '**🗡️ Ninja (Bıçakçı / Yaycı — YASAN Main!):**\n' +
      '• PvM: Yüksek Ortalama + Delici + Kritik + Çeviklik + Canavar + Element Gücü.\n' +
      '• PvP: Yarı İnsan + Kritik + Delici + Çeviklik + Büyü Hızı + Çoklu Savunma.\n\n' +
      '**⚔️ Savaşçı (Bedensel / Zihinsel):**\n' +
      '• Güç (STR) + Kritik + Delici + HP Absorbe + Ok/Bloklama + Element Direnci.\n\n' +
      '**🔮 Sura (Büyülü Silah / Karabüyü):**\n' +
      '• Zeka (INT) + Kritik/Delici + HP Absorbe + Büyü Hızı *(Büyülü Keskinlik açarken tam INT seti tak!)*. \n\n' +
      '**🪭 Şaman (Ejderha Gücü / İyileştirme):**\n' +
      '• Tam Zeka (INT) + Büyü Hızı + Kritik + Beceri Hasarı.',
  },
  yasan_kanal: {
    title: '🐍 YASAN MT2 Kanal & Bot Komutları Özeti',
    color: COLORS.GOLD,
    body:
      '• **📖 Canlı Bilgi:** `/wiki <arama>` (Resmi Metin2 TR Wiki), `/metin2-haberler` (Bakım & Happy Hour)\n' +
      '• **🐉 Ekip Bul:** `/parti-kur` (Hidra/Meley/Alastor/Yohara canlı kadro)\n' +
      '• **⚒️ Eğlence & Ekonomi:** `/bas` (YASAN Demircisi +15!), `/gunluk`, `/avlan`, `/duello`, `/magaza`, `/profil`, `/siralama`\n' +
      '• **🎬 Topluluk:** `/klip-gonder`, `/rekor-gonder`, `/seref-tablosu`, `/oneri`\n' +
      '• **📻 Müzik:** `🎵・7/24 Müzik` ses odasında kesintisiz yayın (`/radyo-durum`)!',
  },
};

function buildGuideEmbed(key) {
  const page = GUIDE_PAGES[key] || GUIDE_PAGES.boss_elements;
  return new EmbedBuilder()
    .setColor(page.color)
    .setAuthor({ name: 'YASAN MT2 • Metin2 TR Hızlı Rehber' })
    .setTitle(page.title)
    .setDescription(page.body)
    .setFooter({ text: 'Aşağıdaki menüden başka bir rehber başlığı seçebilirsin • YASAN MT2' })
    .setTimestamp();
}

function buildGuideMenu(selectedKey) {
  return new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId('m2g_sel')
      .setPlaceholder('Bir Metin2 TR rehber başlığı seç...')
      .addOptions(
        { label: 'Boss Element & Direnç Tablosu', value: 'boss_elements', emoji: '🧊', default: selectedKey === 'boss_elements' },
        { label: 'Yılan Silahları & Yohara Sung Ma', value: 'yilan_yohara', emoji: '🐍', default: selectedKey === 'yilan_yohara' },
        { label: 'Mitsi Simya Dizilim Rehberi', value: 'simya', emoji: '💎', default: selectedKey === 'simya' },
        { label: 'Sınıf Efsunları (PvM / PvP)', value: 'sinif_efsun', emoji: '⚔️', default: selectedKey === 'sinif_efsun' },
        { label: 'YASAN MT2 Bot & Komut Rehberi', value: 'yasan_kanal', emoji: '📖', default: selectedKey === 'yasan_kanal' }
      )
  );
}

module.exports = {
  id: 'metin2-guide',
  selectPrefixes: ['m2g_'],
  commands: [
    new SlashCommandBuilder()
      .setName('rehber')
      .setDescription('Metin2 TR Boss Elementleri, Yılan Silahları, Mitsi Simya ve Efsun Rehberi'),
  ],

  async onCommand(interaction) {
    return interaction.reply({
      embeds: [buildGuideEmbed('boss_elements')],
      components: [buildGuideMenu('boss_elements')],
      flags: MessageFlags.Ephemeral,
    });
  },

  async onSelect(interaction) {
    const key = interaction.values?.[0] || 'boss_elements';
    return interaction.update({
      embeds: [buildGuideEmbed(key)],
      components: [buildGuideMenu(key)],
    });
  },
};
