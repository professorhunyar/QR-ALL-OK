export default {
  // Jab bot connect ho jaye, toh khud se Welcome Message bhej de
  onConnect: async (sock, utils) => {
    const time = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
    const s = utils.settings;
    
    const text = `
🚩 *PROFESSOR BOT* 🚩
_Status: Connected & Active ✅_
_Time: ${time}_

*🛠️ ACTIVE PLUGINS & FEATURES:*

*1. View Once (Auto)*
➜ Status: ${s.autoViewOnce ? '✅ ON' : '❌ OFF'}
➜ _Auto-downloads VV to yourself_

*2. Anti-Delete*
➜ Status: ${s.antiDelete ? '✅ ON (' + s.antiDeleteMode.toUpperCase() + ')' : '❌ OFF'}
➜ _Recovers deleted msgs_

*3. Status Saver*
➜ Auto View: ${s.autoStatusView ? '✅ ON' : '❌ OFF'}
➜ Auto Like: ${s.autoStatusLike ? '✅ ON' : '❌ OFF'}
➜ Save to Self: ${s.saveViewedStatusToSelf ? '✅ ON' : '❌ OFF'}

*4. Always Online*
➜ Status: ${s.alwaysOnline ? '✅ ON' : '❌ OFF'}
➜ Auto Typing: ${s.autoTyping ? '✅ ON' : '❌ OFF'}
➜ Auto Recording: ${s.autoRecording ? '✅ ON' : '❌ OFF'}

*⚙️ COMMANDS:*
▫️ .menu - Show this menu
▫️ .vv - Get quoted VV
▫️ .sticker - Make sticker
▫️ .status on/off
▫️ .dlt p/g/off
▫️ .online on/off
▫️ .typing on/off
▫️ .recording on/off

_Enjoy the Bot!_
    `.trim();

    try {
      // Ye message seedha tumhare "Message Yourself" me aayega
      await utils.sendToSelf(sock, { text });
      console.log('✅ Welcome Menu Sent to Yourself');
    } catch (e) {
      console.log('❌ Failed to send menu:', e.message);
    }
  },

  commands: {
    menu: async (sock, msg, args, utils) => {
      // Agar user khud .menu likhe toh
      await sock.sendMessage(utils.chat, { text: '🤖 *PROFESSOR BOT IS ACTIVE* 🚩\nUse your "Message Yourself" to see the full details.' }, { quoted: msg });
      
      // Aur sath hi dubara menu send kar de
      const s = utils.settings;
      const text = `
🚩 *PROFESSOR BOT* 🚩
_Status: Connected & Active ✅_

*🛠️ ACTIVE PLUGINS:*
• Auto VV: ${s.autoViewOnce ? 'ON' : 'OFF'}
• Anti-Delete: ${s.antiDelete ? 'ON' : 'OFF'}
• Status Saver: ${s.saveViewedStatusToSelf ? 'ON' : 'OFF'}
• Always Online: ${s.alwaysOnline ? 'ON' : 'OFF'}
      `.trim();
      
      await utils.sendToSelf(sock, { text });
    }
  }
}
