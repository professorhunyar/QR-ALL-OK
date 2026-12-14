export default {
  commands: {
    online: async (sock, msg, args, utils) => {
      utils.settings.alwaysOnline = args[0]?.toLowerCase() !== 'off'
      utils.saveSettings()
      await sock.sendPresenceUpdate(utils.settings.alwaysOnline ? 'available' : 'unavailable').catch(()=>{})
      await sock.sendMessage(utils.chat, { text: `Always Online ${utils.settings.alwaysOnline ? 'ON' : 'OFF'}` }, { quoted: msg })
    },
    
    dlt: async (sock, msg, args, utils) => {
      const val = args[0]?.toLowerCase()
      if (val === 'on' || val === 'all' || val === 'p' || val === 'g') { 
        utils.settings.antiDelete = true; 
        utils.settings.antiDeleteMode = 'all' // Force all mode
      }
      else if (val === 'off') { 
        utils.settings.antiDelete = false 
      }
      else {
        return sock.sendMessage(utils.chat, { text: 'Anti-Delete sab jagah ON hai.\nUse: .dlt off (band karne ke liye)' })
      }
      utils.saveSettings()
      await sock.sendMessage(utils.chat, { text: `✅ Anti Delete ${utils.settings.antiDelete ? 'ON (Sab jagah)' : 'OFF'}` }, { quoted: msg })
    }
  }
}
