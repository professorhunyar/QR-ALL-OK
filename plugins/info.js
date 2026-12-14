export default {
  commands: {
    info: async (sock, msg, args, utils) => {
      let targetJid = ''

      const body = msg.message || {}
      const context = body.extendedTextMessage?.contextInfo || body.imageMessage?.contextInfo || body.videoMessage?.contextInfo

      if (context?.participant) {
        targetJid = context.participant
      } else if (args.length > 0) {
        let number = args[0].replace(/[^0-9]/g, '')
        if (number.length > 5) targetJid = `${number}@s.whatsapp.net`
      } else {
        targetJid = msg.key.participant || msg.key.remoteJid
      }

      if (!targetJid) {
        return sock.sendMessage(utils.chat, { text: '❌ Kisi message par reply karke `.info` likhein ya `.info 92300...` likhein.' }, { quoted: msg })
      }

      let numberOnly = targetJid.split('@')[0].split(':')[0]
      let normalJid = `${numberOnly}@s.whatsapp.net`
      
      // LID Handle karo
      if (targetJid.includes('@lid') && sock.signalRepository?.lidMapping) {
        try {
          const pnJid = await sock.signalRepository.lidMapping.getPNForLID(targetJid)
          if (pnJid) {
            normalJid = pnJid
            numberOnly = pnJid.split('@')[0].split(':')[0]
          }
        } catch (e) {}
      }

      let contactName = utils.contactNames.get(targetJid) || utils.contactNames.get(normalJid) || 'Unknown'

      // --- DP NIKALO ---
      let ppUrl = null
      try {
        ppUrl = await sock.profilePictureUrl(normalJid, 'image')
      } catch (e) {
        try { ppUrl = await sock.profilePictureUrl(targetJid, 'image') } catch (err) {}
      }

      // --- BIO NIKALO ---
      let statusText = 'No Bio'
      let statusSetAt = null
      
      try {
        // Check karo pehle normal JID se
        const statusData = await sock.fetchStatus(normalJid)
        if (statusData && statusData.status) {
          statusText = statusData.status
          statusSetAt = statusData.setAt
        }
      } catch (e) {
        try {
          // Agar fail ho toh LID se try karo
          const statusData = await sock.fetchStatus(targetJid)
          if (statusData && statusData.status) {
            statusText = statusData.status
            statusSetAt = statusData.setAt
          }
        } catch (err) {}
      }

      // Agar status mila hai toh date bhi dikhao
      if (statusSetAt) {
        statusText += `\n_(Updated: ${new Date(statusSetAt).toLocaleDateString()})_`
      }

      let caption = `👤 *USER INFO*\n\n`
      caption += `*Name:* ${contactName}\n`
      caption += `*Number:* +${numberOnly}\n`
      caption += `*Bio:* \n${statusText}`

      if (ppUrl) {
        await sock.sendMessage(utils.chat, { 
          image: { url: ppUrl }, 
          caption: caption 
        }, { quoted: msg })
      } else {
        await sock.sendMessage(utils.chat, { text: `${caption}\n\n_(No Profile Picture or Hidden)_` }, { quoted: msg })
      }
    }
  }
}
