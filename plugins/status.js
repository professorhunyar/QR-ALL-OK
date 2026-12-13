import { downloadMediaMessage } from '@qadeer-xtech/stablebail'
import { unwrapMessage } from '../index.js'

// Status ko double save hone se rokne ke liye
const processedStatus = new Set() 

export default {
  onStatus: async (sock, msg, utils) => {
    if (!msg.key?.id) return

    // Double status rokne ka fix
    if (processedStatus.has(msg.key.id)) return
    processedStatus.add(msg.key.id)
    if (processedStatus.size > 100) processedStatus.delete(processedStatus.values().next().value)

    let participant = msg.key?.participantAlt || msg.key?.participant || ''
    if (!participant) return

    // LID fix
    if (participant.includes('@lid') && sock.signalRepository?.lidMapping) {
      try {
        const pnJid = await sock.signalRepository.lidMapping.getPNForLID(participant)
        if (pnJid) participant = pnJid
      } catch (e) {}
    }

    const senderNumber = participant.split('@')[0].split(':')[0]
    let senderName = senderNumber
    
    if (utils.contactNames && typeof utils.contactNames.get === 'function') {
      const savedName = utils.contactNames.get(participant) || utils.contactNames.get(`${senderNumber}@s.whatsapp.net`)
      if (savedName) senderName = savedName
    }

    // 1. LIKE
    if (utils.settings.autoStatusView && utils.settings.autoStatusLike) {
      try {
        await sock.sendMessage('status@broadcast', { 
          react: { text: '🤍', key: msg.key } 
        }, { statusJidList: [msg.key.participantAlt || msg.key.participant] })
        console.log(`🤍 Status Liked of ${senderNumber}`)
      } catch (e) {}
    }

    // 2. SEEN
    if (utils.settings.autoStatusView) {
      try { 
        await sock.readMessages([msg.key]) 
        console.log(`👁️ Status Seen of ${senderNumber}`)
      } catch (e) {}
    }

    // 3. SAVE
    if (utils.settings.saveViewedStatusToSelf) {
      try {
        const body = unwrapMessage(msg.message)
        const type = Object.keys(body)[0]
        if (!type) return

        const caption = `📲 *Status Saved*\nIska status: ${senderName} (@${senderNumber})`

        // Thumbnail fix: jpegThumbnail bhejne se foran photo dikhegi
        const options = {
          caption,
          jpegThumbnail: Buffer.from([]) 
        }

        if (type === 'imageMessage' || type === 'videoMessage') {
          const buffer = await downloadMediaMessage(msg, 'buffer', {}, { reuploadRequest: sock.updateMediaMessage })
          
          if (type === 'imageMessage') {
            await utils.sendToSelf(sock, { image: buffer, ...options })
            console.log(`✅ Image Status of ${senderNumber} Saved`)
          } else if (type === 'videoMessage') {
            await utils.sendToSelf(sock, { video: buffer, ...options })
            console.log(`✅ Video Status of ${senderNumber} Saved`)
          }
        } else if (type === 'conversation' || type === 'extendedTextMessage') {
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
        return sock.sendMessage(utils.chat, { text: `Use .status on/off` })
      }
      utils.saveSettings()
      await sock.sendMessage(utils.chat, { text: `✅ Status Settings Updated` }, { quoted: msg })
    }
  }
}
