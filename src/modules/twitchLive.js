const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ActivityType,
} = require('discord.js');
const { getKv, setKv } = require('../core/db');
const { updateTwitchCounter } = require('./serverStats');

const TWITCH_GQL_URL = 'https://gql.twitch.tv/gql';
const TWITCH_WEB_CLIENT_ID = 'kimne78kx3ncx6brgo4mv6wki5h1ko';
const COOLDOWN_MS = 15 * 60 * 1000; // 15 dk içinde OBS kopup tekrar açılırsa tekrar @everyone spamlama

let lastPresenceLive = null;

function parseTwitchLogin(raw) {
  const s = String(raw || 'yasanmt2').trim();
  const m = s.match(/twitch\.tv\/([a-zA-Z0-9_]+)/i);
  const login = (m ? m[1] : s.replace(/^@/, '')).toLowerCase().replace(/[^a-z0-9_]/g, '');
  return login || 'yasanmt2';
}

async function fetchTwitchStreamGql(login) {
  const query = `query($login:String!){user(login:$login){id login displayName profileImageURL(width:300) stream{id title createdAt viewersCount game{name} previewImageURL(width:1280,height:720)}}}`;
  const res = await fetch(TWITCH_GQL_URL, {
    method: 'POST',
    headers: {
      'Client-ID': TWITCH_WEB_CLIENT_ID,
      'Content-Type': 'application/json',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
    },
    body: JSON.stringify({ query, variables: { login } }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    throw new Error(`Twitch GQL HTTP ${res.status}`);
  }
  const json = await res.json();
  const user = json?.data?.user;
  if (!user) return { live: false };
  if (!user.stream || !user.stream.id) return { live: false, user };

  const st = user.stream;
  const cacheBust = Date.now();
  const previewBase = st.previewImageURL || `https://static-cdn.jtvnw.net/previews-ttv/live_user_${login}-1280x720.jpg`;
  return {
    live: true,
    login,
    displayName: user.displayName || 'YASAN MT2',
    avatarUrl: user.profileImageURL || null,
    streamId: String(st.id),
    title: (st.title || 'YASAN MT2 Canlı Yayında!').trim(),
    game: st.game?.name || 'Metin2',
    createdAt: st.createdAt || null,
    viewers: Number(st.viewersCount || 0),
    previewUrl: `${previewBase}${previewBase.includes('?') ? '&' : '?'}t=${cacheBust}`,
    channelUrl: `https://www.twitch.tv/${login}`,
  };
}

async function fetchTwitchStreamHtmlFallback(login) {
  const url = `https://www.twitch.tv/${encodeURIComponent(login)}`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'Accept-Language': 'tr-TR,tr;q=0.9,en;q=0.8',
    },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    return null;
  }
  const html = await res.text();
  if (!/"isLiveBroadcast"\s*:\s*true/.test(html)) return { live: false };

  const descM = html.match(/"description"\s*:\s*"([^"]{3,220})"/);
  const title = descM ? descM[1].replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))) : 'YASAN MT2 Canlı Yayında!';
  // Saatlik bucket fallback ID
  const bucketId = `html_${Math.floor(Date.now() / (60 * 60 * 1000))}`;
  return {
    live: true,
    login,
    displayName: 'YASAN MT2',
    avatarUrl: null,
    streamId: bucketId,
    title,
    game: 'Metin2',
    createdAt: new Date().toISOString(),
    viewers: 0,
    previewUrl: `https://static-cdn.jtvnw.net/previews-ttv/live_user_${login}-1280x720.jpg?t=${Date.now()}`,
    channelUrl: url,
  };
}

async function checkTwitchLive(login) {
  try {
    return await fetchTwitchStreamGql(login);
  } catch {
    return await fetchTwitchStreamHtmlFallback(login);
  }
}

function updateBotStreamingPresence(client, info) {
  try {
    if (!client?.user) return;
    if (info?.live && lastPresenceLive !== true) {
      lastPresenceLive = true;
      client.user.setPresence({
        status: 'online',
        activities: [
          {
            name: `🔴 twitch.tv/${info.login} | ${info.game || 'Metin2'}`,
            type: ActivityType.Streaming,
            url: info.channelUrl,
          },
        ],
      });
    } else if (!info?.live && lastPresenceLive === true) {
      lastPresenceLive = false;
      client.user.setPresence({
        status: 'online',
        activities: [{ name: 'YASAN MT2 | Metin2 TR 🐍', type: ActivityType.Watching }],
      });
    }
  } catch {
    // Presence güncellemesi sessiz geçsin
  }
}

async function markPreviousTwitchAlertEnded(client) {
  const meta = getKv('last_twitch_alert_meta', null);
  if (!meta || meta.ended || !meta.guildId || !meta.channelId || !meta.messageId) return;
  try {
    const guild = client.guilds.cache.get(meta.guildId);
    const ch = guild?.channels?.cache?.get(meta.channelId);
    if (!ch) return;
    const msg = await ch.messages.fetch(meta.messageId).catch(() => null);
    if (!msg) return;
    const durMin = Math.max(1, Math.round((Date.now() - (meta.startedAt || Date.now())) / 60000));
    const h = Math.floor(durMin / 60);
    const m = durMin % 60;
    const durText = h > 0 ? `${h} sa ${m} dk` : `${m} dk`;

    const endedEmbed = new EmbedBuilder()
      .setColor('#475569')
      .setAuthor({ name: `${meta.displayName || 'YASAN MT2'} • TWITCH YAYINI SONA ERDİ` })
      .setTitle(`⚫ ${(meta.title || 'YASAN MT2 Canlı Yayını').slice(0, 235)}`)
      .setURL(meta.channelUrl || 'https://www.twitch.tv/yasanmt2')
      .setDescription(
        `🙏 **Yayın sona erdi!** Katılan herkese çok teşekkürler.\n` +
          `⏱️ **Yayın Süresi:** **${durText}** • Bir sonraki yayında görüşmek üzere!`
      )
      .setFooter({ text: `YASAN MT2 • Yayın Bitti • Yayın ID: ${meta.streamId}` })
      .setTimestamp();

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setLabel('Twitch Kanalı & Tekrarlar')
        .setEmoji('📺')
        .setStyle(ButtonStyle.Link)
        .setURL(meta.channelUrl || 'https://www.twitch.tv/yasanmt2')
    );

    await msg.edit({
      content: '⚫ **Twitch yayını sona erdi.** *(Tekrarını ve yeni yayınları kaçırmamak için takip et!)*',
      embeds: [endedEmbed],
      components: [row],
      allowedMentions: { parse: [] },
    });
    setKv('last_twitch_alert_meta', { ...meta, ended: true });
    console.log(`⚫ Twitch yayın kartı sessizce "Yayın Sona Erdi" olarak güncellendi (${durText}).`);
  } catch {}
}

async function pollTwitchLive(ctx) {
  const login = parseTwitchLogin(process.env.TWITCH_USERNAME || process.env.TWITCH_URL || 'yasanmt2');
  const info = await checkTwitchLive(login);
  if (!info) return;

  updateBotStreamingPresence(ctx.client, info);
  updateTwitchCounter(ctx.client, Boolean(info.live)).catch(() => {});

  if (!info.live || !info.streamId) {
    await markPreviousTwitchAlertEnded(ctx.client);
    return;
  }

  const lastStreamId = String(getKv('last_twitch_stream_id', ''));
  const lastAnnouncedAt = Number(getKv('last_twitch_announced_at', 0)) || 0;
  if (lastStreamId === info.streamId) return;
  if (Date.now() - lastAnnouncedAt < COOLDOWN_MS) return;

  const startUnix = info.createdAt ? Math.floor(Date.parse(info.createdAt) / 1000) : Math.floor(Date.now() / 1000);

  const embed = new EmbedBuilder()
    .setColor('#9146FF')
    .setAuthor({
      name: `${info.displayName} • TWITCH CANLI YAYIN BAŞLADI!`,
      iconURL: info.avatarUrl || undefined,
      url: info.channelUrl,
    })
    .setTitle(`🟣 ${info.title.slice(0, 235)}`)
    .setURL(info.channelUrl)
    .setDescription(
      `🔥 **YASAN şu an Twitch'te canlı yayında!**\n` +
        `Sohbete, aksiyona ve topluluk etkinliklerine katılmak için hemen tıkla!`
    )
    .addFields(
      { name: '🎮 Oyun', value: `**${info.game}**`, inline: true },
      { name: '📺 Kanal', value: `[twitch.tv/${info.login}](${info.channelUrl})`, inline: true },
      { name: '🕒 Başlangıç', value: `<t:${startUnix}:R>`, inline: true }
    )
    .setImage(info.previewUrl)
    .setFooter({ text: `YASAN MT2 • Otomatik Twitch Bildirimi • Yayın ID: ${info.streamId}` })
    .setTimestamp();

  if (info.avatarUrl) embed.setThumbnail(info.avatarUrl);

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setLabel('Twitch Yayınına Katıl')
      .setEmoji('🟣')
      .setStyle(ButtonStyle.Link)
      .setURL(info.channelUrl)
  );

  let sentCount = 0;
  for (const [, guild] of ctx.client.guilds.cache) {
    const ch =
      ctx.findTextChannel(guild, 'canli-yayinlar') ||
      ctx.findTextChannel(guild, 'canli-yayin') ||
      ctx.findTextChannel(guild, 'duyurular');
    if (!ch) {
      console.log(`⚠️ Twitch canlı yayın kanalı bulunamadı (${guild.name}): #canli-yayinlar`);
      continue;
    }

    // Restart / DB sıfırlanması durumunda son 12 mesajı kontrol et — aynı yayın için tekrar @everyone atma!
    const recent = await ch.messages.fetch({ limit: 12 }).catch(() => null);
    if (recent) {
      const alreadyPosted = recent.some((m) => {
        if (m.author?.id !== ctx.client.user?.id) return false;
        const emb = m.embeds?.[0];
        if (!emb) return false;
        const footerTxt = emb.footer?.text || '';
        if (footerTxt.includes(`Yayın ID: ${info.streamId}`)) return true;
        if ((emb.url || '').toLowerCase().includes(`twitch.tv/${info.login}`) && Date.now() - m.createdTimestamp < COOLDOWN_MS) {
          return true;
        }
        return false;
      });
      if (alreadyPosted) {
        sentCount++;
        continue;
      }
    }

    try {
      const sentMsg = await ch.send({
        content: `@everyone 🔴 **YASAN TWITCH'TE CANLI YAYINDA!** Hemen yayına gel! 🟣`,
        embeds: [embed],
        components: [row],
        allowedMentions: { parse: ['everyone'] },
      });
      sentCount++;
      setKv('last_twitch_alert_meta', {
        guildId: guild.id,
        channelId: ch.id,
        messageId: sentMsg.id,
        streamId: info.streamId,
        title: info.title,
        displayName: info.displayName,
        channelUrl: info.channelUrl,
        startedAt: info.createdAt ? Date.parse(info.createdAt) || Date.now() : Date.now(),
        ended: false,
      });
      console.log(`🟣 Twitch canlı yayını #${ch.name} kanalına @everyone ile duyuruldu: ${info.title} (ID: ${info.streamId})`);
    } catch (err) {
      console.log(`⚠️ Twitch duyuru gönderim hatası (${guild.name}): ${err.message}`);
    }
  }

  if (sentCount > 0) {
    setKv('last_twitch_stream_id', info.streamId);
    setKv('last_twitch_announced_at', Date.now());
    if (typeof ctx.scheduleCloudBackup === 'function') ctx.scheduleCloudBackup();
  }
}

module.exports = {
  id: 'twitch-live',
  commands: [],
  checkTwitchLive,
  async init(ctx) {
    ctx.scheduler.register('twitch-live-check', 60 * 1000, () => pollTwitchLive(ctx), {
      runImmediately: true,
    });
  },
};
