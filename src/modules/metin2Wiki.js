const {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
} = require('discord.js');
const { COLORS } = require('../../config');

const WIKI_API = 'https://tr-wiki.metin2.gameforge.com/api.php';
const WIKI_BASE = 'https://tr-wiki.metin2.gameforge.com/index.php/';
const wikiCache = new Map();
const CACHE_TTL_MS = 10 * 60 * 1000;

async function searchWikiTitles(query, limit = 8) {
  const clean = (query || '').trim();
  if (!clean) {
    return ['Yılan Hançeri', 'Hidra', "Meley'in İni", 'Alastor', 'Kutsama Kağıdı', 'Büyülü Metal', 'Razadör', 'Nemere'];
  }

  const cacheKey = `sr:${clean.toLowerCase()}:${limit}`;
  const cached = wikiCache.get(cacheKey);
  if (cached && cached.exp > Date.now()) return cached.val;

  let titles = [];
  try {
    const r = await fetch(
      `${WIKI_API}?action=opensearch&search=${encodeURIComponent(clean)}&limit=${limit}&format=json`,
      { signal: AbortSignal.timeout(4500), headers: { 'User-Agent': 'YASAN-MT2-DiscordBot/1.0' } }
    );
    if (r.ok) {
      const json = await r.json();
      if (Array.isArray(json[1])) titles = json[1];
    }
    if (titles.length < 3) {
      const r2 = await fetch(
        `${WIKI_API}?action=query&list=search&srsearch=${encodeURIComponent(clean)}&srlimit=${limit}&format=json`,
        { signal: AbortSignal.timeout(4500), headers: { 'User-Agent': 'YASAN-MT2-DiscordBot/1.0' } }
      );
      if (r2.ok) {
        const j2 = await r2.json();
        const extra = (j2?.query?.search || []).map((x) => x.title);
        titles = [...new Set([...titles, ...extra])].slice(0, limit);
      }
    }
  } catch {
    // Sessiz geç
  }

  if (wikiCache.size > 200) wikiCache.clear();
  wikiCache.set(cacheKey, { val: titles, exp: Date.now() + CACHE_TTL_MS });
  return titles;
}

async function fetchWikiPage(query) {
  const titles = await searchWikiTitles(query, 5);
  const title = titles[0];
  if (!title) return null;

  const cacheKey = `pg:${title.toLowerCase()}`;
  const cached = wikiCache.get(cacheKey);
  if (cached && cached.exp > Date.now()) return cached.val;

  const r = await fetch(
    `${WIKI_API}?action=parse&page=${encodeURIComponent(title)}&prop=text|images&format=json`,
    { signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'YASAN-MT2-DiscordBot/1.0' } }
  );
  if (!r.ok) return null;
  const json = await r.json();
  if (!json.parse) return null;

  const html = json.parse.text?.['*'] || '';
  const cleanText = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<tr[^>]*>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();

  // En alakalı item/boss PNG görselini seç
  const images = json.parse.images || [];
  const preferredImg =
    images.find((img) => /_IG\.png$/i.test(img)) ||
    images.find((img) => !/cerceve|flag|icon|uyari|blank|nav|spacer/i.test(img) && /\.(png|jpg|jpeg|webp)$/i.test(img)) ||
    images[0];

  let iconUrl = '';
  if (preferredImg) {
    try {
      const ir = await fetch(
        `${WIKI_API}?action=query&titles=${encodeURIComponent('File:' + preferredImg)}&prop=imageinfo&iiprop=url&format=json`,
        { signal: AbortSignal.timeout(5000), headers: { 'User-Agent': 'YASAN-MT2-DiscordBot/1.0' } }
      );
      if (ir.ok) {
        const ij = await ir.json();
        const firstPage = Object.values(ij?.query?.pages || {})[0];
        iconUrl = firstPage?.imageinfo?.[0]?.url || '';
      }
    } catch {}
  }

  const pageUrl = `${WIKI_BASE}${encodeURIComponent(title.replace(/ /g, '_'))}`;
  const result = {
    title,
    snippet: cleanText.slice(0, 950) + (cleanText.length > 950 ? '...' : ''),
    iconUrl,
    pageUrl,
    related: titles.slice(1, 4),
  };

  wikiCache.set(cacheKey, { val: result, exp: Date.now() + CACHE_TTL_MS });
  return result;
}

module.exports = {
  id: 'metin2-wiki',
  commands: [
    new SlashCommandBuilder()
      .setName('wiki')
      .setDescription('Metin2 TR Resmi Wiki’de canlı item, boss, harita veya görev ara')
      .addStringOption((opt) =>
        opt
          .setName('arama')
          .setDescription('Örn: Yılan Hançeri, Hidra, Meley, Alastor, Kutsama Kağıdı')
          .setAutocomplete(true)
          .setRequired(true)
      ),
  ],

  async onAutocomplete(interaction) {
    const focused = interaction.options.getFocused();
    const titles = await searchWikiTitles(focused, 8);
    await interaction
      .respond(titles.slice(0, 10).map((t) => ({ name: t.slice(0, 100), value: t.slice(0, 100) })))
      .catch(() => {});
  },

  async onCommand(interaction) {
    const query = interaction.options.getString('arama', true);
    await interaction.deferReply();

    const page = await fetchWikiPage(query);
    if (!page) {
      return interaction.editReply(`❌ Metin2 TR Wiki'de **${query}** için sonuç bulunamadı. Farklı bir yazımla dene!`);
    }

    const embed = new EmbedBuilder()
      .setColor(COLORS.ICE)
      .setAuthor({ name: 'Metin2 TR Resmi Wiki' })
      .setTitle(`📖 ${page.title}`)
      .setURL(page.pageUrl)
      .setDescription(page.snippet || 'Detaylar için aşağıdaki Wiki butonuna tıkla.')
      .setFooter({ text: 'Kaynak: tr-wiki.metin2.gameforge.com • YASAN MT2' })
      .setTimestamp();

    if (page.iconUrl) embed.setThumbnail(page.iconUrl);
    if (page.related.length > 0) {
      embed.addFields({ name: '🔎 Benzer Sayfalar', value: page.related.map((r) => `• ${r}`).join('\n') });
    }

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setLabel('Metin2 TR Wiki’de Aç').setEmoji('📖').setStyle(ButtonStyle.Link).setURL(page.pageUrl)
    );

    return interaction.editReply({ embeds: [embed], components: [row] });
  },
};
