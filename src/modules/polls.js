const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  PollLayoutType,
  MessageFlags,
} = require('discord.js');

module.exports = {
  id: 'native-polls',
  commands: [
    new SlashCommandBuilder()
      .setName('anket')
      .setDescription('📊 Discord’un kendi yerel oy çubuklu anketini aç (Yetkili)')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
      .addStringOption((opt) => opt.setName('soru').setDescription('Anket sorusu').setRequired(true))
      .addStringOption((opt) => opt.setName('secenek1').setDescription('1. Seçenek').setRequired(true))
      .addStringOption((opt) => opt.setName('secenek2').setDescription('2. Seçenek').setRequired(true))
      .addStringOption((opt) => opt.setName('secenek3').setDescription('3. Seçenek (opsiyonel)'))
      .addStringOption((opt) => opt.setName('secenek4').setDescription('4. Seçenek (opsiyonel)'))
      .addStringOption((opt) => opt.setName('secenek5').setDescription('5. Seçenek (opsiyonel)'))
      .addIntegerOption((opt) =>
        opt.setName('sure_saat').setDescription('Kaç saat açık kalsın? (1 - 168 saat, varsayılan: 24)').setMinValue(1).setMaxValue(168)
      )
      .addBooleanOption((opt) => opt.setName('coklu_secim').setDescription('Birden fazla seçenek seçilebilsin mi?')),
  ],

  async onCommand(interaction) {
    const question = interaction.options.getString('soru', true).slice(0, 300);
    const emojis = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣'];
    const answers = [];
    for (let i = 1; i <= 5; i++) {
      const txt = interaction.options.getString(`secenek${i}`);
      if (txt && txt.trim()) {
        answers.push({ text: txt.trim().slice(0, 55), emoji: emojis[answers.length] });
      }
    }
    const duration = interaction.options.getInteger('sure_saat') || 24;
    const allowMultiselect = interaction.options.getBoolean('coklu_secim') || false;

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await interaction.channel.send({
      poll: {
        question: { text: question },
        answers,
        duration,
        allowMultiselect,
        layoutType: PollLayoutType.Default,
      },
    });
    return interaction.editReply(`✅ Native Discord anketi **${duration} saat** süreliğine bu kanala açıldı!`);
  },
};
