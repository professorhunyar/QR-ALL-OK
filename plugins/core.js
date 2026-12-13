export default {
  commands: {
    online: async (sock, msg, args, utils) => {
      utils.settings.alwaysOnline = args[0]?.toLowerCase() !== 'off'
      utils.saveSettings()
      await sock.sendPresenceUpdate(utils.settings.alwaysOnline ? 'available' : 'unavailable').catch(()=>{})
      await sock.sendMessage(utils.chat, { text: `Always Online ${utils.settings.alwaysOnline ? 'ON' : 'OFF'}` }, { quoted: msg })
    },
    typing: async (sock, msg, args, utils) => {
      utils.settings.autoTyping = args[0]?.toLowerCase() !== 'off'
      utils.saveSettings()
      await sock.sendMessage(utils.chat, { text: `Auto Typing ${utils.settings.autoTyping ? 'ON' : 'OFF'}` }, { quoted: msg })
    },
    recording: async (sock, msg, args, utils) => {
      utils.settings.autoRecording = args[0]?.toLowerCase() !== 'off'
      utils.saveSettings()
      await sock.sendMessage(utils.chat, { text: `Auto Recording ${utils.settings.autoRecording ? 'ON' : 'OFF'}` }, { quoted: msg })
    },
    dlt: async (sock, msg, args, utils) => {
      const val = args[0]?.toLowerCase()
      if (val === 'p' || val === 'g') { utils.settings.antiDelete = true; utils.settings.antiDeleteMode = val }
      else if (val === 'off') { utils.settings.antiDelete = false }
      else return sock.sendMessage(utils.chat, { text: 'Use: .dlt p / .dlt g / .dlt off' })
      utils.saveSettings()
      await sock.sendMessage(utils.chat, { text: `✅ Anti Delete ${utils.settings.antiDelete ? 'ON (' + utils.settings.antiDeleteMode + ')' : 'OFF'}` }, { quoted: msg })
    }
  }
}
