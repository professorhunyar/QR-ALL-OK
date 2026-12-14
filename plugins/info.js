export default {
  commands: {
    info: async (sock, msg, args, utils) => {
      let targetJid = ''

      const body = msg.message || {}
      const context = body.extendedTextMessage?.contextInfo || body.imageMessage?.contextInfo || body.videoMessage?.contextInfo

      // 1. Number ya reply se JID nikalna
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
      
      // 2. LID (@lid) ko Normal Number mein badalna
      if (targetJid.includes('@lid') && sock.signalRepository?.lidMapping) {
        try {
          const pnJid = await sock.signalRepository.lidMapping.getPNForLID(targetJid)
          if (pnJid) {
            normalJid = pnJid
            numberOnly = pnJid.split('@')[0].split(':')[0]
          }
        } catch (e) {}
      }

      // 3. Contact Name Nikalna (LID aur Normal dono se check)
      let contactName = utils.contactNames.get(targetJid) || utils.contactNames.get(normalJid) || 'Unknown'

      // 4. Profile Picture (DP) Nikalna
      let ppUrl = null
      try {
        ppUrl = await sock.profilePictureUrl(normalJid, 'image')
      } catch (e) {
        try { 
          ppUrl = await sock.profilePictureUrl(targetJid, 'image') 
        } catch (err) {}
      }

      // 5. Bio (Status Text) Nikalna
      let statusText = 'No Bio'
      let statusSetAt = null
      
      // Pehle bot ki memory (History Sync) se check karo
      const cachedBio = utils.contactNames.get(`status_${normalJid}`) || utils.contactNames.get(`status_${targetJid}`)
      
      if (cachedBio) {
        statusText = cachedBio
      } else {
        // Agar memory mein nahi hai toh live try karo
        try {
          const statusData = await sock.fetchStatus(normalJid)
          if (statusData && statusData.status) {
            statusText = statusData.status
            statusSetAt = statusData.setAt
          }
        } catch (e) {
          try {
            const statusData = await sock.fetchStatus(targetJid)
            if (statusData && statusData.status) {
              statusText = statusData.status
              statusSetAt = statusData.setAt
            }
          } catch (err) {}
        }
      }

      // 6. Caption banani hai
      let caption = `👤 *USER INFO*\n\n`
      caption += `*Name:* ${contactName}\n`
      caption += `*Number:* +${numberOnly}\n`
      caption += `*Bio:* \n${statusText}`
      
      if (statusSetAt) {
        caption += `\n_(Updated: ${new Date(statusSetAt).toLocaleDateString()})_`
      }

      // 7. Send Message (DP ke saath ya bina DP ke)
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
