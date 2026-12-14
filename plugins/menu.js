export default {
  onConnect: async (sock, utils) => {
    // Thoda wait karo taaki bot properly connect ho jaye
    setTimeout(async () => {
      const text = `
🚩 *PROFESSOR BOT CONNECTED* 🚩
_All systems are active & running smoothly._

*🔧 ACTIVE FEATURES:*
✅ Auto Status View & Save
✅ Auto View Once (VV)
✅ Anti-Delete (All Chats)
✅ Always Online
✅ Status Saver & Auto-Delete Status Recover

_No commands needed. Everything is permanently ON._
      `.trim()

      await utils.sendToSelf(sock, { text })
      console.log('✅ Startup Menu Sent')
    }, 3000) // 3 second baad bhejega
  }
}
