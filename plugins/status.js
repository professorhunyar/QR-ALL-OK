import { downloadMediaMessage, downloadContentFromMessage, getContentType } from '@qadeer-xtech/stablebail'
import { unwrapMessage } from '../index.js'

const processedStatus = new Set()

export default {
  onStatus: async (sock, msg, utils) => {
    if (!msg.message || msg.key?.fromMe || !msg.key?.id) return

    let participant = msg.key?.participantAlt || msg.key?.participant || ''
    const statusId = `${participant}:${msg.key.id}`

    if (processedStatus.has(statusId)) return
    processedStatus.add(statusId)
    if (processedStatus.size > 500) processedStatus.delete(processedStatus.values().next().value)

    // 1. LIKE & SEEN
    if (utils.settings.autoStatusView) {
      if (utils.settings.autoStatusLike) {
        try {
          await sock.sendMessage('status@broadcast', {
            react: { text: '🤍', key: msg.key }
          }, { statusJidList: [participant] })
        } catch (err) {}
      }
      try {
        await sock.readMessages([msg.key])
      } catch (err) {}
    }

    // 2. SAVE STATUS
    if (utils.settings.saveViewedStatusToSelf) {
      try {
        const body = unwrapMessage(msg.message)
        const type = getContentType(body)

        let senderNumber = ''
        if (participant.endsWith('@s.whatsapp.net')) {
          senderNumber = participant.split('@')[0].split(':')[0]
        } else if (participant.endsWith('@lid')) {
          try {
            const pnJid = await sock.signalRepository?.lidMapping?.getPNForLID(participant)
            if (pnJid?.endsWith('@s.whatsapp.net')) {
              senderNumber = pnJid.split('@')[0].split(':')[0]
              participant = pnJid
            }
          } catch (error) {}
        }

        const phoneJid = senderNumber ? `${senderNumber}@s.whatsapp.net` : ''
        let senderName = msg.pushName || senderNumber || 'Unknown Contact'
        if (utils.contactNames && typeof utils.contactNames.get === 'function') {
          senderName = utils.contactNames.get(participant) || (phoneJid ? utils.contactNames.get(phoneJid) : '') || senderName
        }

        const caption = `📲 Status from ${senderName}`

        // Status key cache (delete recovery ke liye)
        if (!global.statusKeyCache) global.statusKeyCache = new Map()
        global.statusKeyCache.set(msg.key.id, msg.key)

        // Dummy message banani padegi taaki downloadMediaMessage na crash kare
        const dummyMsg = {
          key: {
            ...msg.key,
            fromMe: false,
            remoteJid: 'status@broadcast'
          },
          message: msg.message
        }

        if (type === 'imageMessage' || type === 'videoMessage') {
          let buffer = null

          // Pehle downloadMediaMessage try karo
          try {
            buffer = await downloadMediaMessage(
              dummyMsg,
              'buffer',
              {},
              { reuploadRequest: sock.updateMediaMessage }
            )
          } catch (e) {
            console.log('⚠️ downloadMediaMessage failed, trying fallback:', e.message)
          }

          // Agar fail hua toh downloadContentFromMessage try karo
          if (!buffer || !buffer.length) {
            try {
              const mediaType = type === 'imageMessage' ? 'image' : 'video'
              const stream = await downloadContentFromMessage(body[type], mediaType)
              const chunks = []
              for await (const chunk of stream) chunks.push(chunk)
              buffer = Buffer.concat(chunks)
            } catch (e) {
              console.log('❌ Both download methods failed:', e.message)
            }
          }

          if (buffer && buffer.length) {
            const quotedObj = { key: msg.key, message: msg.message }
            if (type === 'imageMessage') {
              await utils.sendToSelf(sock, { image: buffer, caption }, { quoted: quotedObj }, participant)
            } else {
              await utils.sendToSelf(sock, { video: buffer, caption }, { quoted: quotedObj }, participant)
            }
            console.log('✅ Status Saved')
          }
        } else if (type === 'conversation' || type === 'extendedTextMessage') {
          const text = body.conversation || body.extendedTextMessage?.text || ''
          if (text) {
            await utils.sendToSelf(
              sock,
              { text: `${caption}\n\n${text}` },
              { quoted: { key: msg.key, message: msg.message } },
              participant
            )
            console.log('✅ Status Text Saved')
          }
        }
      } catch (error) {
        console.log('❌ Status Save Failed:', error.message)
      }
    }
  }
}
