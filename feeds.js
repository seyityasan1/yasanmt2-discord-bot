const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, 'data');
const STATE_PATH = path.join(DATA_DIR, 'state.json');

const DEFAULT_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  'Accept-Language': 'tr-TR,tr;q=0.9,en;q=0.8',
};

function loadState() {
  try {
    if (fs.existsSync(STATE_PATH)) {
      return JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
    }
  } catch (err) {
    console.log('⚠️ state.json okunamadı, sıfırdan başlatılıyor:', err.message);
  }
  return {
    youtubeChannelId: null,
    youtubeInitialized: false,
    postedYouTubeIds: [],
    instagramInitialized: false,
    postedInstagramIds: [],
  };
}

function saveState(state) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    // Son 200 kaydı tut ki dosya büyümesin
    state.postedYouTubeIds = (state.postedYouTubeIds || []).slice(-200);
    state.postedInstagramIds = (state.postedInstagramIds || []).slice(-200);
    fs.writeFileSync(STATE_PATH, JSON.stringify(state, null, 2), 'utf8');
  } catch (err) {
    console.log('⚠️ state.json yazılamadı:', err.message);
  }
}

function decodeXmlEntities(str) {
  if (!str) return '';
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      try { return String.fromCodePoint(parseInt(hex, 16)); } catch { return ''; }
    })
    .replace(/&#(\d+);/g, (_, code) => {
      try { return String.fromCodePoint(Number(code)); } catch { return ''; }
    })
    .trim();
}

function extractTag(xml, tagName) {
  const re = new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const m = xml.match(re);
  return m ? decodeXmlEntities(m[1]) : '';
}

function extractAttr(xml, tagName, attrName) {
  const re = new RegExp(`<${tagName}[^>]*\\b${attrName}=["']([^"']+)["']`, 'i');
  const m = xml.match(re);
  return m ? decodeXmlEntities(m[1]) : '';
}

/**
 * YouTube kanal URL'sinden (@yasanmt2, /channel/UC..., vs.) Channel ID (UC...) çözer.
 */
async function resolveYouTubeChannelId(urlOrId) {
  const raw = (urlOrId || '').trim();
  if (!raw) return null;

  // Doğrudan UC... ID verilmişse
  if (/^UC[a-zA-Z0-9_-]{20,}$/.test(raw)) return raw;

  // /channel/UC... formatındaysa
  const directMatch = raw.match(/\/channel\/(UC[a-zA-Z0-9_-]{20,})/);
  if (directMatch) return directMatch[1];

  // @handle veya kanal URL'sini fetch et
  const targetUrl = raw.startsWith('http')
    ? raw
    : `https://www.youtube.com/${raw.startsWith('@') ? raw : '@' + raw}`;

  try {
    const res = await fetch(targetUrl, {
      headers: DEFAULT_HEADERS,
      redirect: 'follow',
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      return null;
    }
    const html = await res.text();
    const patterns = [
      /"channelId"\s*:\s*"(UC[a-zA-Z0-9_-]{20,})"/,
      /"externalId"\s*:\s*"(UC[a-zA-Z0-9_-]{20,})"/,
      /youtube\.com\/channel\/(UC[a-zA-Z0-9_-]{20,})/,
      /itemprop="identifier"\s+content="(UC[a-zA-Z0-9_-]{20,})"/,
    ];
    for (const p of patterns) {
      const m = html.match(p);
      if (m) return m[1];
    }
  } catch (err) {
    console.log(`⚠️ YouTube Channel ID çözülemedi (${targetUrl}): ${err.message}`);
  }
  return null;
}

/**
 * Bir YouTube videosunun Shorts mu yoksa normal video mu olduğunu kontrol eder.
 */
async function isYouTubeShort(videoId, title = '') {
  if (/#shorts\b/i.test(title)) return true;
  try {
    const res = await fetch(`https://www.youtube.com/shorts/${videoId}`, {
      method: 'HEAD',
      headers: DEFAULT_HEADERS,
      redirect: 'manual',
      signal: AbortSignal.timeout(6_000),
    });
    await res.body?.cancel().catch(() => {});
    // 200 -> gerçek Shorts, 303/302 -> normal /watch videosuna yönlendirir
    return res.status === 200;
  } catch {
    return false;
  }
}

/**
 * YouTube resmi XML RSS beslemesini çeker ve en yeni videolardan eskiye sıralı döner.
 */
async function fetchYouTubeEntries(channelId) {
  const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`;
  const res = await fetch(feedUrl, { headers: DEFAULT_HEADERS, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    throw new Error(`YouTube RSS HTTP ${res.status}`);
  }
  const xml = await res.text();
  return parseYouTubeAtom(xml);
}

function parseYouTubeAtom(xml) {
  const entries = [];
  const entryRegex = /<entry>([\s\S]*?)<\/entry>/gi;
  let m;
  while ((m = entryRegex.exec(xml)) !== null) {
    const block = m[1];
    const videoId = extractTag(block, 'yt:videoId');
    if (!videoId) continue;
    const title = extractTag(block, 'title');
    const published = extractTag(block, 'published');
    const author = extractTag(block, 'name') || 'YASAN MT2';
    const description = extractTag(block, 'media:description');
    const thumb =
      extractAttr(block, 'media:thumbnail', 'url') ||
      `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    const link =
      extractAttr(block, 'link', 'href') || `https://www.youtube.com/watch?v=${videoId}`;

    entries.push({
      id: videoId,
      title,
      published,
      author,
      description,
      thumbnail: thumb,
      link,
    });
  }
  return entries;
}

/**
 * RSS 2.0 veya Atom XML beslemesini (ör. RSS.app / FetchRSS Instagram beslemesi) parse eder.
 */
function parseGenericRssOrAtom(xml) {
  const items = [];

  // RSS 2.0 <item>
  const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
  let m;
  while ((m = itemRegex.exec(xml)) !== null) {
    const block = m[1];
    const link = extractTag(block, 'link');
    const guid = extractTag(block, 'guid') || link;
    if (!guid) continue;
    const title = extractTag(block, 'title') || 'Yeni Instagram Paylaşımı';
    const descRaw = extractTag(block, 'description');
    const pubDate = extractTag(block, 'pubDate');

    // Thumbnail: media:content, media:thumbnail, enclosure veya img src
    let thumb =
      extractAttr(block, 'media:content', 'url') ||
      extractAttr(block, 'media:thumbnail', 'url') ||
      extractAttr(block, 'enclosure', 'url') ||
      '';
    if (!thumb && descRaw) {
      const imgM = descRaw.match(/<img[^>]+src=["']([^"']+)["']/i);
      if (imgM) thumb = decodeXmlEntities(imgM[1]);
    }
    const cleanDesc = descRaw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const isReel = /\/reel\//i.test(link) || /\breels?\b/i.test(title);

    items.push({
      id: guid,
      title: title.slice(0, 220),
      description: cleanDesc.slice(0, 400),
      link,
      thumbnail: thumb,
      published: pubDate,
      isReel,
    });
  }

  // Atom <entry> fallback
  if (items.length === 0) {
    const entryRegex = /<entry>([\s\S]*?)<\/entry>/gi;
    while ((m = entryRegex.exec(xml)) !== null) {
      const block = m[1];
      const link = extractAttr(block, 'link', 'href') || extractTag(block, 'link');
      const id = extractTag(block, 'id') || link;
      if (!id) continue;
      const title = extractTag(block, 'title') || 'Yeni Instagram Paylaşımı';
      const summary = extractTag(block, 'summary') || extractTag(block, 'content');
      const published = extractTag(block, 'published') || extractTag(block, 'updated');
      let thumb = extractAttr(block, 'media:thumbnail', 'url') || '';
      if (!thumb && summary) {
        const imgM = summary.match(/<img[^>]+src=["']([^"']+)["']/i);
        if (imgM) thumb = decodeXmlEntities(imgM[1]);
      }
      const cleanDesc = summary.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const isReel = /\/reel\//i.test(link) || /\breels?\b/i.test(title);
      items.push({
        id,
        title: title.slice(0, 220),
        description: cleanDesc.slice(0, 400),
        link,
        thumbnail: thumb,
        published,
        isReel,
      });
    }
  }

  return items;
}

/**
 * Instagram paylaşımlarını çeker:
 * 1) INSTAGRAM_RSS_URL verilmişse %100 güvenilir RSS/Atom beslemesini okur (Önerilen: rss.app)
 * 2) Verilmemişse opsiyonel olarak Instagram public JSON endpoint'ini dener (rate-limit varsa sessizce geçer).
 */
async function fetchInstagramEntries({ rssUrl, handle }) {
  if (rssUrl && rssUrl.startsWith('http')) {
    const res = await fetch(rssUrl, { headers: DEFAULT_HEADERS, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw new Error(`Instagram RSS HTTP ${res.status}`);
    }
    const xml = await res.text();
    return { source: 'rss', items: parseGenericRssOrAtom(xml) };
  }

  const cleanHandle = (handle || '').replace(/^@/, '').trim();
  if (!cleanHandle) return { source: 'none', items: [] };

  try {
    const res = await fetch(
      `https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(cleanHandle)}`,
      {
        signal: AbortSignal.timeout(8_000),
        headers: {
          ...DEFAULT_HEADERS,
          'x-ig-app-id': '936619743392459',
          Referer: `https://www.instagram.com/${cleanHandle}/`,
        },
      }
    );
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      return { source: 'blocked', status: res.status, items: [] };
    }
    const json = await res.json();
    const edges = json?.data?.user?.edge_owner_to_timeline_media?.edges || [];
    const items = edges.map((e) => {
      const n = e.node;
      const isVideo = Boolean(n.is_video || n.__typename === 'GraphVideo');
      const caption = n.edge_media_to_caption?.edges?.[0]?.node?.text || '';
      const link = isVideo
        ? `https://www.instagram.com/reel/${n.shortcode}/`
        : `https://www.instagram.com/p/${n.shortcode}/`;
      return {
        id: n.shortcode || n.id,
        title: caption ? caption.split('\n')[0].slice(0, 180) : `@${cleanHandle} yeni ${isVideo ? 'Reels' : 'paylaşım'}!`,
        description: caption.slice(0, 400),
        link,
        thumbnail: n.display_url || n.thumbnail_src || '',
        published: n.taken_at_timestamp ? new Date(n.taken_at_timestamp * 1000).toISOString() : '',
        isReel: isVideo,
      };
    });
    return { source: 'instagram-public', items };
  } catch {
    return { source: 'blocked', status: 0, items: [] };
  }
}

module.exports = {
  loadState,
  saveState,
  resolveYouTubeChannelId,
  isYouTubeShort,
  fetchYouTubeEntries,
  parseYouTubeAtom,
  parseGenericRssOrAtom,
  fetchInstagramEntries,
};
