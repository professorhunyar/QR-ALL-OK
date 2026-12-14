export default {
  commands: {
    info: async (sock, msg, args, utils) => {
      let targetJid = ''

      const body = msg.message || {}
      const context = body.extendedTextMessage?.contextInfo || body.imageMessage?.contextInfo || body.videoMessage?.contextInfo

      // 1. Agar reply kiya hai toh quoted message wale ka number uthao
      if (context?.participant) {
        targetJid = context.participant
      } 
      // 2. Agar number diya hai toh usko JID banao
      else if (args.length > 0) {
        let number = args[0].replace(/[^0-9]/g, '') // sirf numbers rakho
        if (number.length > 5) targetJid = `${number}@s.whatsapp.net`
      } 
      // 3. Agar kuch nahi toh khud ka number uthao
      else {
        targetJid = msg.key.participant || msg.key.remoteJid
      }

      if (!targetJid) {
        return sock.sendMessage(utils.chat, { text: '❌ Kisi message par reply karke `.info` likhein ya `.info 92300...` likhein.' }, { quoted: msg })
      }

      try {
        // DP nikalo (High res try karega)
        let ppUrl = null
        try {
          ppUrl = await sock.profilePictureUrl(targetJid, 'image')
        } catch (e) {
          // DP nahi hai
        }

        // Bio aur Status text nikalo
        let statusText = 'No Bio'
        let statusEmoji = ''
        try {
          const statusData = await sock.fetchStatus(targetJid)
          if (statusData && statusData.status) statusText = statusData.status
          if (statusData && statusData.setAt) {
            statusText += `\n_(Updated: ${new Date(statusData.setAt).toLocaleDateString()})_`
          }
        } catch (e) {}

        // Number aur Naam format karo
        let numberOnly = targetJid.split('@')[0].split(':')[0]
        let contactName = utils.contactNames.get(targetJid) || utils.contactNames.get(`${numberOnly}@s.whatsapp.net`) || 'Unknown'

        let caption = `👤 *USER INFO*\n\n`
        caption += `*Name:* ${contactName}\n`
        caption += `*Number:* +${numberOnly}\n`
        caption += `*Bio:* \n${statusText}`

        // Agar DP mili toh image ke saath bhejo, warna text
        if (ppUrl) {
          await sock.sendMessage(utils.chat, { 
            image: { url: ppUrl }, 
            caption: caption 
          }, { quoted: msg })
        } else {
          await sock.sendMessage(utils.chat, { text: `${caption}\n\n_(No Profile Picture)_` }, { quoted: msg })
        }

      } catch (error) {
        console.log('❌ Info Command Failed:', error.message)
        await sock.sendMessage(utils.chat, { text: `❌ Info nahi nikal paya. (${error.message})` }, { quoted: msg })
      }
    }
  }
}
