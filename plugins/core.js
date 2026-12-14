export default {
  commands: {
    // Koi off command nahi, bas help dikhayega agar koi purani command dale
    online: async (sock, msg, args, utils) => {
      await sock.sendMessage(utils.chat, { text: 'Always Online is permanently ON.' }, { quoted: msg })
    },
    dlt: async (sock, msg, args, utils) => {
      await sock.sendMessage(utils.chat, { text: 'Anti-Delete is permanently ON for all chats.' }, { quoted: msg })
    }
  }
}
