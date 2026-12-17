const {
  SlashCommandBuilder,
  EmbedBuilder,
  PermissionFlagsBits,
  MessageFlags,
} = require('discord.js');
const { COLORS, MEMBER_ROLE_NAME, UNREGISTERED_ROLE_NAME } = require('../../config');
const { getDbFileSizeBytes } = require('../core/db');
const { loadGiveaways } = require('../../giveaways');
const { getActiveRadioCount } = require('../../radio');
const { escapeHtml } = require('../core/guards');

// Sunucu davet önbelleği (guildId -> Map(code -> uses))
const inviteCache = new Map();
let ramAlertSent = false;

async function syncGuildInvites(guild, db) {
  try {
    const invites = await guild.invites.fetch();
    const map = new Map();
    const upsert = db.prepare(
      'INSERT INTO invite_stats (guild_id, code, inviter_id, uses, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(guild_id, code) DO UPDATE SET uses=excluded.uses, inviter_id=excluded.inviter_id, updated_at=excluded.updated_at'
    );
    for (const [, inv] of invites) {
      map.set(inv.code, inv.uses || 0);
      upsert.run(guild.id, inv.code, inv.inviterId || '', inv.uses || 0, Date.now());
    }
    inviteCache.set(guild.id, map);
  } catch {
    // ManageGuild yoksa sessiz geç
  }
}

async function buildTicketTranscriptHtml(channel) {
  const fetched = await channel.messages.fetch({ limit: 100 }).catch(() => null);
  const msgs = fetched ? [...fetched.values()].reverse() : [];
  const rowsHtml = msgs
    .map((m) => {
      const ts = new Date(m.createdTimestamp).toLocaleString('tr-TR');
      const author = escapeHtml(m.author?.tag || 'Bilinmeyen');
      const text = escapeHtml(m.content || (m.embeds.length ? '[Embed Kartı]' : '[Mesaj İçeriği Kapalı / Ek]'));
      const atts = [...m.attachments.values()].map((a) => `<a href="${escapeHtml(a.url)}">${escapeHtml(a.name)}</a>`).join(' ');
      return `<div class="msg"><span class="ts">[${ts}]</span> <strong class="u">${author}:</strong> <span class="c">${text}</span> ${atts}</div>`;
    })
    .join('\n');

  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>YASAN MT2 Ticket Dökümü - ${escapeHtml(channel.name)}</title>
<style>body{background:#0b0f14;color:#e2e8f0;font-family:Segoe UI,Arial,sans-serif;padding:24px;line-height:1.5}
h1{color:#e6c068;border-bottom:1px solid #334155;padding-bottom:8px}.meta{color:#94a3b8;margin-bottom:16px}
.msg{padding:6px 10px;border-bottom:1px solid #1e293b}.ts{color:#64748b;font-size:12px}.u{color:#38bdf8}.c{white-space:pre-wrap}a{color:#e6c068}</style>
</head><body><h1>🐍 YASAN MT2 — Destek Talebi Dökümü</h1>
<div class="meta">Kanal: #${escapeHtml(channel.name)} • Konu: ${escapeHtml(channel.topic || '-')} • Mesaj Sayısı: ${msgs.length} • Tarih: ${new Date().toLocaleString('tr-TR')}</div>
${rowsHtml || '<p>Mesaj kaydı bulunamadı.</p>'}</body></html>`;
}

module.exports = {
  id: 'analytics-health',
  buildTicketTranscriptHtml,
  commands: [
    new SlashCommandBuilder()
      .setName('istatistik')
      .setDescription('📊 YASAN MT2 sunucu istatistikleri, davet linki performansı ve topluluk özeti'),

    new SlashCommandBuilder()
      .setName('bot-saglik')
      .setDescription('🩺 Render 512MB RAM, SQLite Bulut Yedek, Ping ve Aktif Modül Sağlık Raporu (Yetkili)')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),
  ],

  async init(ctx) {
    for (const [, guild] of ctx.client.guilds.cache) {
      await syncGuildInvites(guild, ctx.db);
    }

    // Her 10 dakikada bir RAM & davet kontrolü (Render Free: 512 MB limit)
    ctx.scheduler.register('health-watchdog', 10 * 60 * 1000, async () => {
      const rssMb = process.memoryUsage().rss / (1024 * 1024);
      if (rssMb > 420 && !ramAlertSent) {
        ramAlertSent = true;
        for (const [, guild] of ctx.client.guilds.cache) {
          await ctx.sendLog(
            guild,
            new EmbedBuilder()
              .setColor(COLORS.RED)
              .setTitle('⚠️ YASANBOT RAM Uyarısı')
              .setDescription(`Anlık bellek kullanımı **${rssMb.toFixed(1)} MB / 512 MB** sınırına yaklaştı!`)
              .setTimestamp()
          );
        }
      } else if (rssMb < 350) {
        ramAlertSent = false;
      }
      for (const [, guild] of ctx.client.guilds.cache) {
        await syncGuildInvites(guild, ctx.db);
      }
    });
  },

  async onMemberAdd(member, ctx) {
    if (member.user?.bot) return;
    const guild = member.guild;
    const prev = inviteCache.get(guild.id);
    if (!prev) {
      await syncGuildInvites(guild, ctx.db);
      return;
    }
    try {
      const current = await guild.invites.fetch();
      let usedInvite = null;
      for (const [, inv] of current) {
        const oldUses = prev.get(inv.code) || 0;
        if ((inv.uses || 0) > oldUses) {
          usedInvite = inv;
        }
        prev.set(inv.code, inv.uses || 0);
        ctx.db
          .prepare('INSERT INTO invite_stats (guild_id, code, inviter_id, uses, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(guild_id, code) DO UPDATE SET uses=excluded.uses, updated_at=excluded.updated_at')
          .run(guild.id, inv.code, inv.inviterId || '', inv.uses || 0, Date.now());
      }
      if (usedInvite) {
        await ctx.sendLog(
          guild,
          new EmbedBuilder()
            .setColor(COLORS.ICE)
            .setTitle('🔗 Yeni Üye Davet Takibi')
            .setDescription(
              `**Katılan:** <@${member.id}>\n` +
                `**Davet Kodu:** \`discord.gg/${usedInvite.code}\` *(Toplam kullanım: **${usedInvite.uses}**)*` +
                (usedInvite.inviterId ? `\n**Davet Eden:** <@${usedInvite.inviterId}>` : '')
            )
            .setTimestamp()
        );
      }
    } catch {
      // Sessiz geç
    }
  },

  async onCommand(interaction, ctx) {
    const cmd = interaction.commandName;
    const guild = interaction.guild;

    if (cmd === 'istatistik') {
      const memberRole = guild.roles.cache.find((r) => r.name === MEMBER_ROLE_NAME);
      const unregRole = guild.roles.cache.find((r) => r.name === UNREGISTERED_ROLE_NAME);
      const regCount = memberRole ? memberRole.members.size : 0;
      const unregCount = unregRole ? unregRole.members.size : 0;
      const voiceOnline = guild.voiceStates.cache.filter((vs) => vs.channelId && !vs.member?.user?.bot).size;

      const topInvites = ctx.db
        .prepare('SELECT code, inviter_id, uses FROM invite_stats WHERE guild_id = ? AND uses > 0 ORDER BY uses DESC LIMIT 5')
        .all(guild.id);
      const inviteLines =
        topInvites.length > 0
          ? topInvites.map((i) => `• \`${i.code}\` — **${i.uses}** kişi ${i.inviter_id ? `(<@${i.inviter_id}>)` : ''}`).join('\n')
          : '*Henüz davet verisi toplanmadı*';

      const ecoStats = ctx.db
        .prepare('SELECT COUNT(*) AS users, COALESCE(SUM(messages),0) AS msgs, COALESCE(SUM(won),0) AS won, COALESCE(MAX(best_plus),0) AS maxp FROM user_profiles WHERE guild_id = ?')
        .get(guild.id);

      const embed = new EmbedBuilder()
        .setColor(COLORS.GOLD)
        .setAuthor({ name: `${guild.name} • SUNUCU İSTATİSTİKLERİ` })
        .setTitle('📊 Canlı Topluluk & Büyüme Raporu')
        .addFields(
          {
            name: '👥 Üyeler',
            value:
              `• **Toplam:** ${guild.memberCount}\n` +
              `• **Kayıtlı:** ${regCount}\n` +
              `• **Kayıt Bekleyen:** ${unregCount}\n` +
              `• **Seste Aktif:** ${voiceOnline}`,
            inline: true,
          },
          {
            name: '⚔️ Topluluk Aktivitesi',
            value:
              `• **Aktif Profil:** ${ecoStats?.users || 0}\n` +
              `• **Takip Edilen Mesaj:** ${ecoStats?.msgs || 0}\n` +
              `• **Toplam Won:** ${ecoStats?.won || 0}\n` +
              `• **Rekor Demirci:** +${ecoStats?.maxp || 0}`,
            inline: true,
          },
          { name: '🔗 En Çok Üye Getiren Davet Linkleri', value: inviteLines }
        )
        .setFooter({ text: 'YASAN MT2 • Canlı Analitik' })
        .setTimestamp();

      return interaction.reply({ embeds: [embed] });
    }

    if (cmd === 'bot-saglik') {
      const mem = process.memoryUsage();
      const rssMb = (mem.rss / 1024 / 1024).toFixed(1);
      const heapMb = (mem.heapUsed / 1024 / 1024).toFixed(1);
      const dbKb = (getDbFileSizeBytes() / 1024).toFixed(1);
      const upSec = Math.floor(process.uptime());
      const upH = Math.floor(upSec / 3600);
      const upM = Math.floor((upSec % 3600) / 60);
      const activeGw = loadGiveaways().filter((g) => !g.ended).length;

      const embed = new EmbedBuilder()
        .setColor(Number(rssMb) > 400 ? COLORS.RED : COLORS.GREEN)
        .setTitle('🩺 YASANBOT Canlı Sistem Sağlık Raporu')
        .setDescription(
          `• **Durum:** 🟢 Çevrimiçi (Render • Node \`${process.version}\`)\n` +
            `• **Discord Ping:** \`${ctx.client.ws.ping} ms\`\n` +
            `• **Çalışma Süresi:** **${upH} sa ${upM} dk**\n` +
            `• **Bellek (RAM):** **${rssMb} MB** / 512 MB *(Heap: ${heapMb} MB)*\n` +
            `• **SQLite Veritabanı:** **${dbKb} KB** (\`data/yasan.db\` • Bulut Yedekli)\n` +
            `• **Aktif Sistemler:** ${ctx.router.modules.length} modül • ${activeGw} çekiliş • ${getActiveRadioCount()} radyo`
        )
        .setTimestamp();
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }
  },
};
