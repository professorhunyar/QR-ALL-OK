import { downloadMediaMessage, downloadContentFromMessage, getContentType } from '@qadeer-xtech/stablebail'
import { unwrapMessage } from '../index.js'

const processedStatus = new Set()

export default {
  onStatus: async (sock, msg, utils) => {
    if (!msg.message || msg.key?.fromMe || !msg.key?.id) return

    let participant = msg.key?.participantAlt || msg.key?.participant || ''
    if (!participant || participant === 'status@broadcast') return

    const statusId = `${participant}:${msg.key.id}`
    if (processedStatus.has(statusId)) return
    processedStatus.add(statusId)
    if (processedStatus.size > 500) processedStatus.delete(processedStatus.values().next().value)

    // LID fix
    if (participant.includes('@lid') && sock.signalRepository?.lidMapping) {
      try {
        const pnJid = await sock.signalRepository.lidMapping.getPNForLID(participant)
        if (pnJid) participant = pnJid
      } catch (error) {}
    }

    const senderNumber = participant.split('@')[0].split(':')[0]
    const phoneJid = senderNumber ? `${senderNumber}@s.whatsapp.net` : ''

    // 1. LIKE & SEEN
    if (utils.settings.autoStatusView) {
      if (utils.settings.autoStatusLike) {
        try {
          await sock.sendMessage('status@broadcast', {
            react: { text: '🤍', key: msg.key }
          }, { statusJidList: [msg.key.participantAlt || msg.key.participant || participant] })
        } catch (err) {}
      }
      try { await sock.readMessages([msg.key]) } catch (err) {}
    }

    // 2. SAVE STATUS (cache set pehle)
    if (utils.settings.saveViewedStatusToSelf) {
      // Cache set karo pehle (try ke bahar)
      if (!global.statusKeyCache) global.statusKeyCache = new Map()
      if (!global.statusDiskCache) global.statusDiskCache = new Map()

      global.statusKeyCache.set(msg.key.id, {
        id: msg.key.id,
        remoteJid: 'status@broadcast',
        participant: msg.key.participant || participant,
        fromMe: false
      })

      try {
        const body = unwrapMessage(msg.message)
        const type = getContentType(body)

        let senderName = msg.pushName || senderNumber || 'Unknown Contact'
        if (utils.contactNames && typeof utils.contactNames.get === 'function') {
          senderName = utils.contactNames.get(participant) || (phoneJid ? utils.contactNames.get(phoneJid) : '') || senderName
        }

        const originalCaption = String(body[type]?.caption || '').trim()
        let caption = `📲 *Status from* @${senderNumber} (${senderName})`
        if (originalCaption) {
          caption += `\n\n${originalCaption}`
        }

        if (type === 'imageMessage' || type === 'videoMessage') {
          const mediaType = type === 'imageMessage' ? 'image' : 'video'
          let buffer = null

          // Try downloadContentFromMessage first
          try {
            const stream = await downloadContentFromMessage(body[type], mediaType)
            const chunks = []
            for await (const chunk of stream) chunks.push(chunk)
            buffer = Buffer.concat(chunks)
          } catch (e) {
            console.log('⚠️ downloadContentFromMessage failed:', e.message)
          }

          // Fallback: downloadMediaMessage with dummyMsg
          if (!buffer || !buffer.length) {
            try {
              const dummyMsg = {
                key: {
                  id: msg.key.id,
                  remoteJid: 'status@broadcast',
                  participant: participant,
                  fromMe: false
                },
                message: msg.message
              }
              buffer = await downloadMediaMessage(
                dummyMsg,
                'buffer',
                {},
                { reuploadRequest: sock.updateMediaMessage }
              )
            } catch (e) {
              console.log('❌ downloadMediaMessage fallback failed:', e.message)
            }
          }

          if (buffer && buffer.length) {
            // Disk cache me save karo
            global.statusDiskCache.set(msg.key.id, {
              type,
              buffer,
              mimetype: body[type].mimetype,
              caption: originalCaption
            })

            if (type === 'imageMessage') {
              await utils.sendToSelf(sock, { image: buffer, caption }, null, participant)
            } else {
              await utils.sendToSelf(sock, { video: buffer, caption }, null, participant)
            }
            console.log(`✅ Status Saved from ${senderNumber}`)
          }
        } else if (type === 'conversation' || type === 'extendedTextMessage') {
          const text = body.conversation || body.extendedTextMessage?.text || ''
          const finalCaption = text ? `${caption}\n\n${text}` : caption
          await utils.sendToSelf(sock, { text: finalCaption }, null, participant)
          console.log(`✅ Status Text Saved from ${senderNumber}`)
        }
      } catch (error) {
        console.log('❌ Status Save Failed:', error.message)
      }
    }
  }
}
