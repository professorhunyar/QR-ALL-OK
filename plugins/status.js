
import {
  downloadMediaMessage,
  downloadContentFromMessage,
  getContentType
} from '@qadeer-xtech/stablebail'
import { unwrapMessage } from '../index.js'

const processedStatus = new Set()

export default {
  onStatus: async (sock, msg, utils) => {
    try {
      if (!msg?.message || msg.key?.fromMe || !msg.key?.id) return

      const originalParticipant =
        msg.key?.participantAlt ||
        msg.key?.participant ||
        ''

      if (!originalParticipant || originalParticipant === 'status@broadcast') return

      const statusId = `${originalParticipant}:${msg.key.id}`

      if (processedStatus.has(statusId)) return
      processedStatus.add(statusId)

      if (processedStatus.size > 500) {
        processedStatus.delete(processedStatus.values().next().value)
      }

      // LID to phone number
      let participant = originalParticipant

      if (participant.includes('@lid') && sock.signalRepository?.lidMapping) {
        try {
          const pnJid = await sock.signalRepository.lidMapping.getPNForLID(participant)
          if (pnJid?.endsWith('@s.whatsapp.net')) {
            participant = pnJid
          }
        } catch (error) {
          console.log('LID LOOKUP FAILED:', error.message)
        }
      }

      const senderNumber = participant.split('@')[0].split(':')[0]
      const phoneJid = senderNumber
        ? `${senderNumber}@s.whatsapp.net`
        : ''

      // AUTO LIKE + AUTO VIEW
      if (utils.settings.autoStatusView) {
        if (utils.settings.autoStatusLike) {
          try {
            await sock.sendMessage(
              'status@broadcast',
              {
                react: {
                  text: '🤍',
                  key: msg.key
                }
              },
              {
                statusJidList: [originalParticipant]
              }
            )
            console.log('STATUS LIKE SENT:', senderNumber)
          } catch (error) {
            console.log('STATUS LIKE FAILED:', error.message)
          }
        }

        try {
          await sock.readMessages([msg.key])
          console.log('STATUS VIEWED:', msg.key.id)
        } catch (error) {
          console.log('STATUS READ FAILED:', error.message)
        }
      }

      // SAVE STATUS TO SELF
      if (!utils.settings.saveViewedStatusToSelf) return

      if (!global.statusKeyCache) {
        global.statusKeyCache = new Map()
      }

      global.statusKeyCache.set(msg.key.id, {
        id: msg.key.id,
        remoteJid: 'status@broadcast',
        participant: originalParticipant,
        participantAlt: msg.key?.participantAlt,
        fromMe: false
      })

      try {
        const body = unwrapMessage(msg.message || {})
        const type = getContentType(body)

        let senderName =
          msg.pushName ||
          senderNumber ||
          'Unknown Contact'

        if (utils.contactNames?.get) {
          senderName =
            utils.contactNames.get(originalParticipant) ||
            utils.contactNames.get(participant) ||
            (phoneJid ? utils.contactNames.get(phoneJid) : '') ||
            senderName
        }

        const originalCaption = String(body?.[type]?.caption || '').trim()

        const senderLabel = senderNumber
          ? `📲 *Status from* @${senderNumber} (${senderName})`
          : `📲 *Status from* ${senderName}`

        const caption = originalCaption
          ? `${senderLabel}\n\n${originalCaption}`
          : senderLabel

        // IMAGE AND VIDEO STATUS
        if (type === 'imageMessage' || type === 'videoMessage') {
          const mediaType = type === 'imageMessage' ? 'image' : 'video'
          let buffer = null

          // Primary download
          try {
            const stream = await downloadContentFromMessage(
              body[type],
              mediaType
            )

            const chunks = []
            for await (const chunk of stream) {
              chunks.push(chunk)
            }

            buffer = Buffer.concat(chunks)
          } catch (error) {
            console.log('PRIMARY DOWNLOAD FAILED:', error.message)
          }

          // Fallback download
          if (!buffer?.length) {
            try {
              const dummyMsg = {
                key: {
                  id: msg.key.id,
                  remoteJid: 'status@broadcast',
                  participant: originalParticipant,
                  participantAlt: msg.key?.participantAlt,
                  fromMe: false
                },
                message: msg.message
              }

              buffer = await downloadMediaMessage(
                dummyMsg,
                'buffer',
                {},
                {
                  reuploadRequest: sock.updateMediaMessage
                }
              )
            } catch (error) {
              console.log('FALLBACK DOWNLOAD FAILED:', error.message)
            }
          }

          if (!buffer?.length) {
            console.log('STATUS MEDIA DOWNLOAD EMPTY')
            return
          }

          const mentions = senderNumber
            ? [`${senderNumber}@s.whatsapp.net`]
            : []

          if (type === 'imageMessage') {
            await utils.sendToSelf(
              sock,
              {
                image: buffer,
                caption,
                mentions
              },
              null,
              participant
            )
          } else {
            await utils.sendToSelf(
              sock,
              {
                video: buffer,
                caption,
                mentions
              },
              null,
              participant
            )
          }

          console.log('STATUS MEDIA SAVED:', senderNumber)
        }

        // TEXT STATUS
        else if (
          type === 'conversation' ||
          type === 'extendedTextMessage'
        ) {
          const statusText =
            body.conversation ||
            body.extendedTextMessage?.text ||
            ''

          const finalText = statusText
            ? `${senderLabel}\n\n${statusText}`
            : senderLabel

          await utils.sendToSelf(
            sock,
            {
              text: finalText,
              mentions: senderNumber
                ? [`${senderNumber}@s.whatsapp.net`]
                : []
            },
            null,
            participant
          )

          console.log('STATUS TEXT SAVED:', senderNumber)
        } else {
          console.log('UNSUPPORTED STATUS TYPE:', type)
        }

      } catch (error) {
        console.log('STATUS SAVE FAILED:', error.message)
      }

    } catch (error) {
      console.log('STATUS HANDLER ERROR:', error.message)
    }
  }
}
