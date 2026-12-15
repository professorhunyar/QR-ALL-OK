
import {
  downloadMediaMessage,
  downloadContentFromMessage,
  getContentType
} from '@qadeer-xtech/stablebail'

import { unwrapMessage } from '../index.js'

const processedStatus = new Set()

function getSelfJid(sock) {
  const id = sock.user?.id || ''
  return id.replace(/:\d+/, '')
}

async function downloadStatusMedia(sock, msg, body, type, participant) {
  const mediaType = type === 'imageMessage' ? 'image' : 'video'
  let buffer = null

  // Method 1: Direct stream download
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
    console.log('⚠️ Direct download failed:', error.message)
  }

  // Method 2: Fallback download
  if (!buffer?.length) {
    try {
      const dummyMsg = {
        key: {
          id: msg.key.id,
          remoteJid: 'status@broadcast',
          participant,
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
      console.log('❌ Fallback download failed:', error.message)
    }
  }

  return buffer
}

async function sendStatusToSelf(
  sock,
  msg,
  utils,
  participant,
  senderName,
  senderNumber
) {
  const selfJid = getSelfJid(sock)

  const caption = senderNumber
    ? `📲 Status from ${senderName} (@${senderNumber})`
    : `📲 Status from ${senderName}`

  // Try original forwarding first
  if (selfJid) {
    try {
      await sock.sendMessage(selfJid, {
        forward: msg
      })

      console.log('✅ Original Status Forwarded:', senderNumber)

      await sock.sendMessage(selfJid, {
        text: caption
      })

      return true
    } catch (error) {
      console.log('⚠️ Forward failed, using save fallback')
    }
  }

  try {
    const body = unwrapMessage(msg.message)
    const type = getContentType(body)

    // IMAGE OR VIDEO
    if (
      type === 'imageMessage' ||
      type === 'videoMessage'
    ) {
      const buffer = await downloadStatusMedia(
        sock,
        msg,
        body,
        type,
        participant
      )

      if (!buffer?.length) {
        throw new Error('Media buffer empty')
      }

      if (type === 'imageMessage') {
        await utils.sendToSelf(
          sock,
          {
            image: buffer,
            mimetype: body.imageMessage.mimetype || 'image/jpeg',
            caption
          },
          null,
          participant
        )
      } else {
        await utils.sendToSelf(
          sock,
          {
            video: buffer,
            mimetype: body.videoMessage.mimetype || 'video/mp4',
            caption
          },
          null,
          participant
        )
      }

      console.log('✅ Status Media Saved:', senderNumber)
      return true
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

      if (text) {
        await utils.sendToSelf(
          sock,
          {
            text: `${caption}\n\n${text}`
          },
          null,
          participant
        )

        console.log('✅ Text Status Saved:', senderNumber)
        return true
      }
    }

    console.log('⚠️ Unsupported status type:', type)
    return false

  } catch (error) {
    console.log('❌ Status Save Failed:', error.message)
    return false
  }
}

export default {
  onStatus: async (sock, msg, utils) => {
    try {
      if (!msg?.message || msg.key?.fromMe || !msg.key?.id) {
        return
      }

      let participant =
        msg.key.participantAlt ||
        msg.key.participant ||
        ''

      if (!participant || participant === 'status@broadcast') {
        return
      }

      const statusId = `${participant}:${msg.key.id}`

      // Duplicate protection
      if (processedStatus.has(statusId)) return

      processedStatus.add(statusId)

      if (processedStatus.size > 500) {
        processedStatus.delete(
          processedStatus.values().next().value
        )
      }

      // LID FIX
      if (
        participant.includes('@lid') &&
        sock.signalRepository?.lidMapping
      ) {
        try {
          const pnJid =
            await sock.signalRepository.lidMapping
              .getPNForLID(participant)

          if (pnJid) participant = pnJid
        } catch (error) {
          console.log('⚠️ LID mapping failed')
        }
      }

      const senderNumber = participant
        .split('@')[0]
        .split(':')[0]

      const phoneJid = senderNumber
        ? `${senderNumber}@s.whatsapp.net`
        : ''

      let senderName =
        msg.pushName ||
        senderNumber ||
        'Unknown Contact'

      if (
        utils.contactNames &&
        typeof utils.contactNames.get === 'function'
      ) {
        senderName =
          utils.contactNames.get(participant) ||
          utils.contactNames.get(phoneJid) ||
          senderName
      }

      // 1. AUTO VIEW & LIKE
      if (utils.settings.autoStatusView) {

        // AUTO LIKE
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
                statusJidList: [
                  msg.key.participantAlt ||
                  msg.key.participant ||
                  participant
                ]
              }
            )

            console.log('🤍 Status Liked:', senderNumber)

          } catch (error) {
            console.log('⚠️ Status Like Failed')
          }
        }

        // AUTO VIEW
        try {
          await sock.readMessages([msg.key])
          console.log('👁️ Status Viewed:', senderNumber)
        } catch (error) {
          console.log('⚠️ Status View Failed')
        }
      }

      // 2. SAVE STATUS
      if (utils.settings.saveViewedStatusToSelf) {

        // Cache original status key
        if (!global.statusKeyCache) {
          global.statusKeyCache = new Map()
        }

        global.statusKeyCache.set(msg.key.id, {
          id: msg.key.id,
          remoteJid: 'status@broadcast',
          participant: msg.key.participant || participant,
          fromMe: false
        })

        // Keep cache limited
        if (global.statusKeyCache.size > 500) {
          global.statusKeyCache.delete(
            global.statusKeyCache.keys().next().value
          )
        }

        await sendStatusToSelf(
          sock,
          msg,
          utils,
          participant,
          senderName,
          senderNumber
        )
      }

    } catch (error) {
      console.log('❌ onStatus Error:', error.message)
    }
  }
}
