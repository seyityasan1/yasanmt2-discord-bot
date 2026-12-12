const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  GuildScheduledEventEntityType,
  GuildScheduledEventPrivacyLevel,
} = require('discord.js');
const { COLORS } = require('../../config');
const { getKv, setKv } = require('../core/db');

async function checkYouTubeLive(youtubeUrl) {
  const base = (youtubeUrl || 'https://www.youtube.com/@yasanmt2').replace(/\/+$/, '');
  const liveUrl = `${base}/live`;
  const res = await fetch(liveUrl, {
    signal: AbortSignal.timeout(10_000),
    redirect: 'follow',
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'Accept-Language': 'tr-TR,tr;q=0.9,en;q=0.8',
      Cookie: 'SOCS=CAI; CONSENT=YES+cb',
    },
  });
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    return null;
  }
  const html = await res.text();
  const isLiveNow = /"isLiveNow"\s*:\s*true/.test(html);
  if (!isLiveNow) return { live: false };

  const vidMatch = html.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/watch\?v=([a-zA-Z0-9_-]{11})"/);
  const videoId = vidMatch ? vidMatch[1] : '';
  const titleMatch = html.match(/<meta property="og:title" content="([^"]+)"/);
  const title = titleMatch ? titleMatch[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&') : 'YASAN MT2 Canlı Yayında!';
  const thumb = videoId ? `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg` : '';
  const watchUrl = videoId ? `https://www.youtube.com/watch?v=${videoId}` : liveUrl;

  return { live: true, videoId, title, thumb, watchUrl };
}

async function pollYouTubeLive(ctx) {
  const ytUrl = process.env.YOUTUBE_URL || 'https://youtube.com/@yasanmt2';
  const info = await checkYouTubeLive(ytUrl);
  if (!info || !info.live || !info.videoId) return;

  const lastAnnouncedId = getKv('last_yt_live_id', '');
  if (lastAnnouncedId === info.videoId) return;
  setKv('last_yt_live_id', info.videoId);

  for (const [, guild] of ctx.client.guilds.cache) {
    const ch =
      guild.channels.cache.find((c) => c.type === ChannelType.GuildText && c.name.includes('canli-yayinlar')) ||
      guild.channels.cache.find((c) => c.type === ChannelType.GuildText && c.name.includes('duyurular'));
    const pingRole = guild.roles.cache.find((r) => r.name.includes('Yayın Bildirimi'));

    const embed = new EmbedBuilder()
      .setColor('#FF0033')
      .setAuthor({ name: 'YASAN MT2 • YOUTUBE CANLI YAYIN BAŞLADI!' })
      .setTitle(`🔴 ${info.title.slice(0, 230)}`)
      .setURL(info.watchUrl)
      .setDescription('⚔️ **YASAN şu an YouTube’da canlı yayında!** Sohbete, +basmaya ve aksiyona hemen katıl!')
      .setFooter({ text: 'Otomatik YouTube Canlı Yayın Algılama • YASAN MT2' })
      .setTimestamp();
    if (info.thumb) embed.setImage(info.thumb);

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setLabel('Canlı Yayını İzle').setEmoji('🔴').setStyle(ButtonStyle.Link).setURL(info.watchUrl)
    );

    if (ch) {
      const content = pingRole ? `<@&${pingRole.id}> **🔴 YOUTUBE CANLI YAYINI BAŞLADI!**` : '**🔴 YOUTUBE CANLI YAYINI BAŞLADI!**';
      await ch.send({ content, embeds: [embed], components: [row] }).catch(() => {});
    }

    // Discord üst barında resmi Canlı Etkinlik (GuildScheduledEvent) oluştur
    try {
      const start = new Date(Date.now() + 15_000);
      const end = new Date(Date.now() + 3 * 60 * 60 * 1000);
      await guild.scheduledEvents.create({
        name: `🔴 ${info.title}`.slice(0, 100),
        scheduledStartTime: start,
        scheduledEndTime: end,
        privacyLevel: GuildScheduledEventPrivacyLevel.GuildOnly,
        entityType: GuildScheduledEventEntityType.External,
        entityMetadata: { location: info.watchUrl },
        description: `YASAN MT2 canlı yayını başladı! İzlemek için: ${info.watchUrl}`,
      });
    } catch {
      // Etkinlik izni yoksa sessiz geç
    }
  }
  console.log(`🔴 Otomatik YouTube Canlı Yayın algılandı ve duyuruldu: ${info.title}`);
}

module.exports = {
  id: 'youtube-live',
  commands: [],
  async init(ctx) {
    ctx.scheduler.register('youtube-live-check', 3 * 60 * 1000, () => pollYouTubeLive(ctx), {
      runImmediately: false,
    });
  },
};
