import { downloadContentFromMessage, downloadMediaMessage, getContentType } from '@qadeer-xtech/stablebail'
import { unwrapMessage } from '../index.js'

// Status ko double save hone se rokne ke liye
const processedStatus = new Set()

export default {
  onStatus: async (sock, msg, utils) => {
    // Basic checks
    if (!msg.message || msg.key?.fromMe || !msg.key?.id) return

    const participant = msg.key?.participantAlt || msg.key?.participant || ''
    const statusId = `${participant}:${msg.key.id}`

    // Double message rokne ka fix
    if (processedStatus.has(statusId)) return
    processedStatus.add(statusId)
    if (processedStatus.size > 500) processedStatus.delete(processedStatus.values().next().value)

    // 1. LIKE STATUS
    if (utils.settings.autoStatusView && utils.settings.autoStatusLike) {
      try {
        await sock.sendMessage('status@broadcast', {
          react: { text: '🤍', key: msg.key }
        }, { statusJidList: [participant] })
        console.log('🤍 Status Liked')
      } catch (err) {
        console.log('❌ Status Like Failed:', err.message)
      }
    }

    // 2. MARK AS SEEN
    if (utils.settings.autoStatusView) {
      try {
        await sock.readMessages([msg.key])
        console.log('👁️ Status Seen')
      } catch (err) {
        console.log('❌ Status Read Failed:', err.message)
      }
    }

    // 3. SAVE STATUS TO SELF (Tumhare purane solid logic ke sath)
    if (utils.settings.saveViewedStatusToSelf) {
      try {
        const body = unwrapMessage(msg.message)
        const type = getContentType(body)
        
        let senderJid = msg.key?.participantAlt || msg.key?.participant || ''
        let senderNumber = ''

        // LID se Normal Number nikalne ka sahi tarika
        if (senderJid.endsWith('@s.whatsapp.net')) {
          senderNumber = senderJid.split('@')[0].split(':')[0]
        } else if (senderJid.endsWith('@lid')) {
          try {
            const pnJid = await sock.signalRepository?.lidMapping?.getPNForLID(senderJid)
            if (pnJid?.endsWith('@s.whatsapp.net')) {
              senderNumber = pnJid.split('@')[0].split(':')[0]
            }
          } catch (error) {
            console.log('LID LOOKUP FAILED:', error.message)
          }
        }

        const phoneJid = senderNumber ? `${senderNumber}@s.whatsapp.net` : ''
        
        // Contact Names se asli naam nikalna
        let senderName = 'Unknown Contact'
        if (utils.contactNames && typeof utils.contactNames.get === 'function') {
           senderName = utils.contactNames.get(senderJid) || (phoneJid ? utils.contactNames.get(phoneJid) : '') || msg.pushName || 'Unknown Contact'
        } else {
           senderName = msg.pushName || senderNumber || 'Unknown Contact'
        }

        const caption = senderNumber
          ? `📲 Status from ${senderName} (+${senderNumber})`
          : `📲 Status from ${senderName} (Number unavailable)`

        // --- THUMBNAIL FIX ---
        const opts = {
          caption,
          jpegThumbnail: Buffer.from([]) // Isse download button ki jagah photo dikhegi
        }

        if (type === 'imageMessage') {
          const buffer = await downloadMediaMessage(msg, 'buffer', {}, { reuploadRequest: sock.updateMediaMessage })
          await utils.sendToSelf(sock, { image: buffer, ...opts })
          console.log('✅ Status Image Saved')
        } else if (type === 'videoMessage') {
          const buffer = await downloadMediaMessage(msg, 'buffer', {}, { reuploadRequest: sock.updateMediaMessage })
          await utils.sendToSelf(sock, { video: buffer, ...opts })
          console.log('✅ Status Video Saved')
        } else if (type === 'extendedTextMessage' || type === 'conversation') {
          const text = body.conversation || body.extendedTextMessage?.text || ''
          await utils.sendToSelf(sock, { text: `${caption}\n\n${text}` })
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
