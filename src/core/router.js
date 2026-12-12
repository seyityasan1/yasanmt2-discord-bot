const { MessageFlags } = require('discord.js');
const { safeReply } = require('./guards');

class ModuleRouter {
  constructor() {
    this.modules = [];
    this.commandMap = new Map();
    this.autocompleteMap = new Map();
    this.buttonHandlers = [];
    this.selectHandlers = [];
    this.modalHandlers = [];
  }

  register(mod) {
    this.modules.push(mod);

    if (Array.isArray(mod.commands)) {
      for (const builder of mod.commands) {
        const json = typeof builder.toJSON === 'function' ? builder.toJSON() : builder;
        this.commandMap.set(json.name, mod);
        if (typeof mod.onAutocomplete === 'function') {
          this.autocompleteMap.set(json.name, mod);
        }
      }
    }
    if (Array.isArray(mod.buttonPrefixes) && typeof mod.onButton === 'function') {
      for (const prefix of mod.buttonPrefixes) {
        this.buttonHandlers.push({ prefix, mod });
      }
    }
    if (Array.isArray(mod.selectPrefixes) && typeof mod.onSelect === 'function') {
      for (const prefix of mod.selectPrefixes) {
        this.selectHandlers.push({ prefix, mod });
      }
    }
    if (Array.isArray(mod.modalPrefixes) && typeof mod.onModal === 'function') {
      for (const prefix of mod.modalPrefixes) {
        this.modalHandlers.push({ prefix, mod });
      }
    }
  }

  getCommandPayloads() {
    const list = [];
    for (const mod of this.modules) {
      if (Array.isArray(mod.commands)) {
        for (const builder of mod.commands) {
          list.push(typeof builder.toJSON === 'function' ? builder.toJSON() : builder);
        }
      }
    }
    return list;
  }

  async initAll(ctx) {
    for (const mod of this.modules) {
      if (typeof mod.init === 'function') {
        try {
          await mod.init(ctx);
        } catch (err) {
          console.log(`⚠️ Modül başlatma uyarısı [${mod.id}]: ${err?.message || err}`);
        }
      }
    }
  }

  async dispatchInteraction(interaction, ctx) {
    try {
      if (interaction.isAutocomplete()) {
        const mod = this.autocompleteMap.get(interaction.commandName);
        if (mod) {
          await mod.onAutocomplete(interaction, ctx);
          return true;
        }
        return false;
      }

      if (interaction.isChatInputCommand()) {
        const mod = this.commandMap.get(interaction.commandName);
        if (mod && typeof mod.onCommand === 'function') {
          await mod.onCommand(interaction, ctx);
          return true;
        }
        return false;
      }

      if (interaction.isButton()) {
        const match = this.buttonHandlers.find((h) => interaction.customId.startsWith(h.prefix));
        if (match) {
          await match.mod.onButton(interaction, ctx);
          return true;
        }
        return false;
      }

      if (interaction.isStringSelectMenu()) {
        const match = this.selectHandlers.find((h) => interaction.customId.startsWith(h.prefix));
        if (match) {
          await match.mod.onSelect(interaction, ctx);
          return true;
        }
        return false;
      }

      if (interaction.isModalSubmit()) {
        const match = this.modalHandlers.find((h) => interaction.customId.startsWith(h.prefix));
        if (match) {
          await match.mod.onModal(interaction, ctx);
          return true;
        }
        return false;
      }
    } catch (err) {
      console.error(`❌ Modül etkileşim hatası:`, err?.stack || err?.message || err);
      if (!interaction.isAutocomplete()) {
        await safeReply(interaction, {
          content: `❌ İşlem sırasında geçici bir hata oluştu: \`${String(err?.message || err).slice(0, 140)}\``,
          flags: MessageFlags.Ephemeral,
        });
      }
      return true;
    }
    return false;
  }

  async dispatchMessage(message, ctx) {
    for (const mod of this.modules) {
      if (typeof mod.onMessage === 'function') {
        try {
          await mod.onMessage(message, ctx);
        } catch (err) {
          console.log(`⚠️ Modül mesaj uyarısı [${mod.id}]: ${err?.message || err}`);
        }
      }
    }
  }

  async dispatchMemberAdd(member, ctx) {
    for (const mod of this.modules) {
      if (typeof mod.onMemberAdd === 'function') {
        try {
          await mod.onMemberAdd(member, ctx);
        } catch (err) {
          console.log(`⚠️ Modül üye giriş uyarısı [${mod.id}]: ${err?.message || err}`);
        }
      }
    }
  }

  async dispatchVoiceState(oldState, newState, ctx) {
    for (const mod of this.modules) {
      if (typeof mod.onVoiceState === 'function') {
        try {
          await mod.onVoiceState(oldState, newState, ctx);
        } catch (err) {
          console.log(`⚠️ Modül ses olayı uyarısı [${mod.id}]: ${err?.message || err}`);
        }
      }
    }
  }

  shutdownAll() {
    for (const mod of this.modules) {
      if (typeof mod.shutdown === 'function') {
        try {
          mod.shutdown();
        } catch {}
      }
    }
  }
}

module.exports = { ModuleRouter };
