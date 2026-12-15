
import {
  downloadContentFromMessage,
  getContentType
} from '@qadeer-xtech/stablebail'

import { unwrapMessage } from '../index.js'

async function downloadStatusMedia(message, type) {
  const stream = await downloadContentFromMessage(message, type)
  const chunks = []

  for await (const chunk of stream) {
    chunks.push(chunk)
  }

  return Buffer.concat(chunks)
}

function getSenderInfo(msg, contactNames = new Map()) {
  const jid =
    msg.key?.participantAlt ||
    msg.key?.participant ||
    ''

  const number = jid.split('@')[0].split(':')[0]

  const name =
    contactNames.get(jid) ||
    contactNames.get(`${number}@s.whatsapp.net`) ||
    number ||
    'Unknown'

  return { jid, number, name }
}

export default {
  name: 'status',

  async onStatus(sock, msg, utils) {
    const { settings, sendToSelf, contactNames } = utils

    try {
      if (!msg?.key?.id || !msg.message) return
      if (msg.key.fromMe) return

      const { jid, number, name } =
        getSenderInfo(msg, contactNames)

      if (!jid) return

      // 1. AUTO STATUS SEEN
      if (settings.autoStatusView) {
        try {
          await sock.readMessages([msg.key])
          console.log('✅ Status Seen:', number)
        } catch (e) {
          console.log('❌ Status Seen Failed:', e.message)
        }
      }

      // 2. AUTO STATUS LIKE
      if (settings.autoStatusLike) {
        try {
          await sock.sendMessage('status@broadcast', {
            react: {
              text: '❤️',
              key: msg.key
            }
          })
          console.log('❤️ Status Liked:', number)
        } catch (e) {
          console.log('❌ Status Like Failed:', e.message)
        }
      }

      // 3. SAVE STATUS TO YOUR OWN CHAT
      if (!settings.saveViewedStatusToSelf) return

      const body = unwrapMessage(msg.message)
      const type = getContentType(body)

      const header =
        `📲 Status From:\n${number}\n` +
        `📞 Number: @${number}`

      // IMAGE STATUS
      if (type === 'imageMessage') {
        const media = await downloadStatusMedia(
          body.imageMessage,
          'image'
        )

        const caption =
          `${header}\n\n` +
          (body.imageMessage.caption || '')

        await sendToSelf(
          sock,
          {
            image: media,
            mimetype: body.imageMessage.mimetype || 'image/jpeg',
            caption,
            mentions: [jid],
            jpegThumbnail: body.imageMessage.jpegThumbnail
          },
          null,
          jid
        )

        console.log('📸 Status Image Saved:', number)
        return
      }

      // VIDEO STATUS
      if (type === 'videoMessage') {
        const media = await downloadStatusMedia(
          body.videoMessage,
          'video'
        )

        const caption =
          `${header}\n\n` +
          (body.videoMessage.caption || '')

        await sendToSelf(
          sock,
          {
            video: media,
            mimetype: body.videoMessage.mimetype || 'video/mp4',
            caption,
            mentions: [jid],
            jpegThumbnail: body.videoMessage.jpegThumbnail
          },
          null,
          jid
        )

        console.log('🎥 Status Video Saved:', number)
        return
      }

      // TEXT STATUS
      if (
        type === 'conversation' ||
        type === 'extendedTextMessage'
      ) {
        const text =
          body.conversation ||
          body.extendedTextMessage?.text ||
          ''

        await sendToSelf(
          sock,
          {
            text: `${header}\n\n${text}`,
            mentions: [jid]
          },
          null,
          jid
        )

        console.log('📝 Text Status Saved:', number)
      }

    } catch (error) {
      console.error('❌ Status Plugin Error:', error)
    }
  }
}
