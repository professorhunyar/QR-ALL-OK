import { downloadMediaMessage, getContentType } from '@qadeer-xtech/stablebail'
import { unwrapMessage } from '../index.js'

const processedStatus = new Set()

export default {
  onStatus: async (sock, msg, utils) => {
    if (!msg.message || msg.key?.fromMe || !msg.key?.id) return

    // Status lagane wale ka JID nikalna (LID ya Normal)
    let participant = msg.key?.participantAlt || msg.key?.participant || ''
    const statusId = `${participant}:${msg.key.id}`

    if (processedStatus.has(statusId)) return
    processedStatus.add(statusId)
    if (processedStatus.size > 500) processedStatus.delete(processedStatus.values().next().value)

    // 1. LIKE
    if (utils.settings.autoStatusView && utils.settings.autoStatusLike) {
      try {
        await sock.sendMessage('status@broadcast', {
          react: { text: '🤍', key: msg.key }
        }, { statusJidList: [participant] })
        console.log('🤍 Status Liked')
      } catch (err) {}
    }

    // 2. SEEN
    if (utils.settings.autoStatusView) {
      try {
        await sock.readMessages([msg.key])
        console.log('👁️ Status Seen')
      } catch (err) {}
    }

    // 3. SAVE
    if (utils.settings.saveViewedStatusToSelf) {
      try {
        const body = unwrapMessage(msg.message)
        const type = getContentType(body)
        
        let senderNumber = ''

        // LID ko normal number mein badalna
        if (participant.endsWith('@s.whatsapp.net')) {
          senderNumber = participant.split('@')[0].split(':')[0]
        } else if (participant.endsWith('@lid')) {
          try {
            const pnJid = await sock.signalRepository?.lidMapping?.getPNForLID(participant)
            if (pnJid?.endsWith('@s.whatsapp.net')) {
              senderNumber = pnJid.split('@')[0].split(':')[0]
              participant = pnJid // mention ke liye normal number use karenge
            }
          } catch (error) {}
        }

        const phoneJid = senderNumber ? `${senderNumber}@s.whatsapp.net` : ''
        
        let senderName = msg.pushName || senderNumber || 'Unknown Contact'
        if (utils.contactNames && typeof utils.contactNames.get === 'function') {
           senderName = utils.contactNames.get(participant) || (phoneJid ? utils.contactNames.get(phoneJid) : '') || senderName
        }

        const caption = senderNumber
          ? `📲 Status from ${senderName} (+${senderNumber})`
          : `📲 Status from ${senderName}`
          
        // Mention ke liye 'participant' pass kar rahe hain
        if (type === 'imageMessage') {
          const buffer = await downloadMediaMessage(msg, 'buffer', {}, { reuploadRequest: sock.updateMediaMessage })
          await utils.sendToSelf(sock, { image: buffer, caption }, null, participant) 
          console.log('✅ Status Image Saved')
        } else if (type === 'videoMessage') {
          const buffer = await downloadMediaMessage(msg, 'buffer', {}, { reuploadRequest: sock.updateMediaMessage })
          await utils.sendToSelf(sock, { video: buffer, caption }, null, participant) 
          console.log('✅ Status Video Saved')
        } else if (type === 'extendedTextMessage' || type === 'conversation') {
          const text = body.conversation || body.extendedTextMessage?.text || ''
          await utils.sendToSelf(sock, { text: `${caption}\n\n${text}` }, null, participant) 
          console.log('✅ Status Text Saved')
        }

      } catch (error) {
        console.log('❌ Status Save Failed:', error.message)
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
