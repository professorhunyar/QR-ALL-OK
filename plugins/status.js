import { downloadMediaMessage } from '@qadeer-xtech/stablebail'
import { unwrapMessage } from '../index.js'

export default {
  onStatus: async (sock, msg, utils) => {
    // Status bhejne wale ka ID nikalna (LID ya Normal)
    let participant = msg.key?.participantAlt || msg.key?.participant || ''
    if (!participant) return

    // LID (@lid) ko Normal Number (@s.whatsapp.net) mein badalna
    if (participant.includes('@lid') && sock.signalRepository?.lidMapping) {
      try {
        const pnJid = await sock.signalRepository.lidMapping.getPNForLID(participant)
        if (pnJid) participant = pnJid
      } catch (e) {}
    }

    // Sirf number nikalna (bina @ ke)
    const senderNumber = participant.split('@')[0].split(':')[0]
    
    // Contact list se naam dhoondhna, agar nahi mila toh number dikhana
    let senderName = senderNumber
    if (utils.contactNames && typeof utils.contactNames.get === 'function') {
      const savedName = utils.contactNames.get(participant) || utils.contactNames.get(`${senderNumber}@s.whatsapp.net`)
      if (savedName) senderName = savedName
    }

    // 1. LIKE STATUS (🤍)
    if (utils.settings.autoStatusView && utils.settings.autoStatusLike) {
      try {
        await sock.sendMessage('status@broadcast', { 
          react: { text: '🤍', key: msg.key } 
        }, { statusJidList: [msg.key.participantAlt || msg.key.participant] })
        console.log(`🤍 Status Liked of ${senderNumber}`)
      } catch (e) { console.log('❌ Status Like Failed:', e.message) }
    }

    // 2. MARK AS SEEN (👁️)
    if (utils.settings.autoStatusView) {
      try { 
        await sock.readMessages([msg.key]) 
        console.log(`👁️ Status Seen of ${senderNumber}`)
      } catch (e) { console.log('❌ Status Read Failed:', e.message) }
    }

    // 3. SAVE STATUS TO SELF (📲)
    if (utils.settings.saveViewedStatusToSelf) {
      try {
        const body = unwrapMessage(msg.message)
        const type = Object.keys(body)[0]
        
        if (!type) return

        // Caption mein saaf-saaf number aur naam likhna
        const caption = `📲 *Status Saved*\nIska status: ${senderName} (@${senderNumber})`

        if (type === 'imageMessage' || type === 'videoMessage') {
          const buffer = await downloadMediaMessage(msg, 'buffer', {}, { reuploadRequest: sock.updateMediaMessage })
          
          if (type === 'imageMessage') {
            await utils.sendToSelf(sock, { image: buffer, caption })
            console.log(`✅ Image Status of ${senderNumber} Saved`)
          } else if (type === 'videoMessage') {
            await utils.sendToSelf(sock, { video: buffer, caption })
            console.log(`✅ Video Status of ${senderNumber} Saved`)
          }
        } 
        else if (type === 'conversation' || type === 'extendedTextMessage') {
          const text = body.conversation || body.extendedTextMessage?.text || ''
          await utils.sendToSelf(sock, { text: `${caption}\n\n${text}` })
          console.log(`✅ Text Status of ${senderNumber} Saved`)
        }
      } catch (e) {
        console.log('❌ Status Save Failed:', e.message)
      }
    }
  },
  
  commands: {
    status: async (sock, msg, args, utils) => {
      const val = args[0]?.toLowerCase()
      if (val === 'on') {
        utils.settings.autoStatusView = true
        utils.settings.saveViewedStatusToSelf = true
        utils.settings.autoStatusLike = true
      } else if (val === 'off') {
        utils.settings.autoStatusView = false
        utils.settings.saveViewedStatusToSelf = false
        utils.settings.autoStatusLike = false
      } else {
        return sock.sendMessage(utils.chat, { 
          text: `Status Auto View: ${utils.settings.autoStatusView ? 'ON' : 'OFF'}\nStatus Auto Like: ${utils.settings.autoStatusLike ? 'ON' : 'OFF'}\nSave to Self: ${utils.settings.saveViewedStatusToSelf ? 'ON' : 'OFF'}\n\nUse .status on/off` 
        })
      }
      utils.saveSettings()
      await sock.sendMessage(utils.chat, { 
        text: `✅ Status Auto View: ${utils.settings.autoStatusView ? 'ON' : 'OFF'}\n✅ Save to Self: ${utils.settings.saveViewedStatusToSelf ? 'ON' : 'OFF'}` 
      }, { quoted: msg })
    }
  }
}
