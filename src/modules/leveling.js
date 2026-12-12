const crypto = require('crypto');
const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const { COLORS } = require('../../config');
const { ensureProfile, addXp, calcLevel, xpForLevel, getRankTitle, getCurrentSeasonKey } = require('../core/profiles');
const { formatProgressBar } = require('../core/guards');

// Mesaj XP soğuma süresi (60 sn — spam koruması)
const msgXpCooldown = new Map();
// Aktif ses oturumları (guildId:userId -> startedAt)
const voiceSessions = new Map();

module.exports = {
  id: 'leveling',
  commands: [
    new SlashCommandBuilder()
      .setName('profil')
      .setDescription('🐍 Metin2 seviye, rütbe, Won, en iyi +basma ve aktiflik profilini gör')
      .addUserOption((opt) => opt.setName('uye').setDescription('Kimin profiline bakılsın? (Boşsa kendin)')),

    new SlashCommandBuilder()
      .setName('siralama')
      .setDescription('🏆 Sunucu liderlik tablosu (Aylık Sezon, Genel XP, Won Zenginleri, +Basma)')
      .addStringOption((opt) =>
        opt
          .setName('tur')
          .setDescription('Hangi sıralama?')
          .setRequired(false)
          .addChoices(
            { name: '🔥 Aylık Sezon XP', value: 'season' },
            { name: '🏆 Genel XP & Seviye', value: 'xp' },
            { name: '💰 En Zenginler (Won)', value: 'won' },
            { name: '⚒️ En Yüksek +Basma', value: 'plus' },
            { name: '🔊 En Aktif Ses', value: 'voice' }
          )
      ),
  ],

  async init(ctx) {
    // Mevcut ses odalarındaki üyeleri kaydet ve her 60sn'de aktif ses XP'si dağıt
    for (const [, guild] of ctx.client.guilds.cache) {
      for (const [, vs] of guild.voiceStates.cache) {
        if (vs.channelId && vs.member && !vs.member.user.bot && vs.channelId !== guild.afkChannelId) {
          voiceSessions.set(`${guild.id}:${vs.id}`, Date.now());
        }
      }
    }

    ctx.scheduler.register('voice-xp-tick', 60_000, () => {
      for (const [key] of voiceSessions) {
        const [guildId, userId] = key.split(':');
        const guild = ctx.client.guilds.cache.get(guildId);
        const vs = guild?.voiceStates?.cache?.get(userId);
        if (!vs || !vs.channelId || vs.channelId === guild.afkChannelId) {
          voiceSessions.delete(key);
          continue;
        }
        // Self-deaf iken XP kasma engeli (müzik odası hariç)
        const isMusic = /müzik|muzik/i.test(vs.channel?.name || '');
        if (vs.selfDeaf && !isMusic) continue;
        addXp(guildId, userId, isMusic ? 5 : 10, { voiceMins: 1 });
      }
    });
  },

  async onMessage(message) {
    if (!message.guild || !message.author || message.author.bot) return;
    const key = `${message.guild.id}:${message.author.id}`;
    const now = Date.now();
    if ((msgXpCooldown.get(key) || 0) > now) return;
    msgXpCooldown.set(key, now + 60_000);
    if (msgXpCooldown.size > 5000) {
      for (const [k, exp] of msgXpCooldown) {
        if (exp <= now) msgXpCooldown.delete(k);
      }
    }

    const gain = crypto.randomInt(15, 26);
    const { newLevel, leveledUp } = addXp(message.guild.id, message.author.id, gain, { isMessage: true });
    if (leveledUp && [5, 10, 15, 20, 30, 50, 75, 100].includes(newLevel)) {
      await message.channel
        .send({
          embeds: [
            new EmbedBuilder()
              .setColor(COLORS.GOLD)
              .setDescription(
                `🎉 Tebrikler <@${message.author.id}>! **Seviye ${newLevel}** oldun! Yeni unvanın: **${getRankTitle(newLevel)}** ⚔️`
              ),
          ],
        })
        .catch(() => {});
    }
  },

  async onVoiceState(oldState, newState) {
    const guild = newState.guild || oldState.guild;
    const member = newState.member || oldState.member;
    if (!guild || !member || member.user.bot) return;
    const key = `${guild.id}:${member.id}`;

    if (newState.channelId && newState.channelId !== guild.afkChannelId) {
      if (!voiceSessions.has(key)) voiceSessions.set(key, Date.now());
    } else {
      voiceSessions.delete(key);
    }
  },

  async onCommand(interaction, ctx) {
    const cmd = interaction.commandName;
    const guildId = interaction.guild.id;

    if (cmd === 'profil') {
      const targetUser = interaction.options.getUser('uye') || interaction.user;
      if (targetUser.bot) {
        return interaction.reply({ content: '🤖 Botların seviye profili tutulmaz.', flags: MessageFlags.Ephemeral });
      }
      const p = ensureProfile(guildId, targetUser.id);
      const level = calcLevel(p.xp);
      const curFloor = xpForLevel(level);
      const nextFloor = xpForLevel(level + 1);
      const bar = formatProgressBar(p.xp - curFloor, nextFloor - curFloor, 12);

      const rankRow = ctx.db
        .prepare('SELECT COUNT(*) + 1 AS rnk FROM user_profiles WHERE guild_id = ? AND xp > ?')
        .get(guildId, p.xp);

      const hours = Math.floor((p.voice_minutes || 0) / 60);
      const mins = (p.voice_minutes || 0) % 60;

      const embed = new EmbedBuilder()
        .setColor(COLORS.GOLD)
        .setAuthor({ name: `YASAN MT2 • OYUNCU PROFİLİ`, iconURL: targetUser.displayAvatarURL({ size: 128 }) })
        .setTitle(`${targetUser.username} — ${getRankTitle(level)}`)
        .setThumbnail(targetUser.displayAvatarURL({ size: 256 }))
        .setDescription(
          `🏅 **Seviye:** **Lv.${level}** *(Sıra #${rankRow?.rnk || 1})*\n` +
            `📊 **İlerleme:** \`${bar}\` (${p.xp - curFloor} / ${nextFloor - curFloor} XP)\n` +
            `🔥 **Bu Ay (${getCurrentSeasonKey()}):** **${p.season_xp} XP**`
        )
        .addFields(
          {
            name: '💰 Ekonomi & Demirci',
            value:
              `• **Bakiye:** ${p.won} Won\n` +
              `• **Günlük Seri:** ${p.daily_streak} gün\n` +
              `• **En İyi +Basma:** ${p.best_plus > 0 ? `${p.best_item} **+${p.best_plus}**` : 'Henüz yok'}`,
            inline: true,
          },
          {
            name: '📈 Aktiflik & Çanta',
            value:
              `• **Mesaj:** ${p.messages}\n` +
              `• **Ses Süresi:** ${hours} sa ${mins} dk\n` +
              `• **Taşlar:** 📜${p.blessings} 📘${p.manuals} ✨${p.magic_metals} 🎟️${p.giveaway_tickets}`,
            inline: true,
          }
        )
        .setFooter({ text: 'YASAN MT2 • Sohbet et, ses odalarına katıl, /bas ve /avlan ile zirveye çık!' })
        .setTimestamp();

      return interaction.reply({ embeds: [embed] });
    }

    if (cmd === 'siralama') {
      const type = interaction.options.getString('tur') || 'season';
      const season = getCurrentSeasonKey();
      let rows = [];
      let title = '';
      let fmt = () => '';

      if (type === 'season') {
        title = `🔥 Aylık Sezon Liderlik Tablosu (${season})`;
        rows = ctx.db
          .prepare('SELECT user_id, season_xp AS val, xp FROM user_profiles WHERE guild_id = ? AND season_key = ? AND season_xp > 0 ORDER BY season_xp DESC LIMIT 10')
          .all(guildId, season);
        fmt = (r) => `**${r.val} XP** *(Lv.${calcLevel(r.xp)})*`;
      } else if (type === 'xp') {
        title = '🏆 Genel XP & Seviye Sıralaması';
        rows = ctx.db
          .prepare('SELECT user_id, xp AS val FROM user_profiles WHERE guild_id = ? AND xp > 0 ORDER BY xp DESC LIMIT 10')
          .all(guildId);
        fmt = (r) => `**Lv.${calcLevel(r.val)}** — ${r.val} XP (${getRankTitle(calcLevel(r.val))})`;
      } else if (type === 'won') {
        title = '💰 YASAN MT2 Won Zenginleri';
        rows = ctx.db
          .prepare('SELECT user_id, won AS val FROM user_profiles WHERE guild_id = ? ORDER BY won DESC LIMIT 10')
          .all(guildId);
        fmt = (r) => `**${r.val} Won**`;
      } else if (type === 'plus') {
        title = '⚒️ YASAN Demircisi — En Yüksek +Basmalar';
        rows = ctx.db
          .prepare('SELECT user_id, best_plus AS val, best_item FROM user_profiles WHERE guild_id = ? AND best_plus > 0 ORDER BY best_plus DESC LIMIT 10')
          .all(guildId);
        fmt = (r) => `${r.best_item} **+${r.val}**`;
      } else {
        title = '🔊 En Aktif Ses Odası Üyeleri';
        rows = ctx.db
          .prepare('SELECT user_id, voice_minutes AS val FROM user_profiles WHERE guild_id = ? AND voice_minutes > 0 ORDER BY voice_minutes DESC LIMIT 10')
          .all(guildId);
        fmt = (r) => `**${Math.floor(r.val / 60)} sa ${r.val % 60} dk**`;
      }

      const medals = ['🥇', '🥈', '🥉'];
      const desc =
        rows.length > 0
          ? rows.map((r, i) => `${medals[i] || `**${i + 1}.**`} <@${r.user_id}> — ${fmt(r)}`).join('\n')
          : '*Henüz sıralama verisi yok — ilk sırayı kapmak için `/gunluk`, `/avlan` veya `/bas` kullan!*';

      return interaction.reply({
        embeds: [
          new EmbedBuilder()
            .setColor(COLORS.GOLD)
            .setAuthor({ name: 'YASAN MT2 • LİDERLİK TABLOSU' })
            .setTitle(title)
            .setDescription(desc)
            .setTimestamp(),
        ],
      });
    }
  },
};
