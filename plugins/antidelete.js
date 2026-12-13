import { downloadContentFromMessage, getContentType } from '@qadeer-xtech/stablebail'
import { unwrapMessage } from '../index.js'

// Media Buffer Memory Cache (Taaki delete hote hi turant mile)
const mediaCache = new Map()

export default {
  // 1. Jab bhi koi naya message aaye, usko chup-chaap download karke cache karo
  onMedia: async (sock, msg, utils) => {
    if (msg.key?.fromMe) return // Khud ke bheje hue ignore karo
    if (msg.key?.remoteJid === 'status@broadcast') return

    const body = unwrapMessage(msg.message || {})
    const type = getContentType(body)
    
    if (!type) return

    // Text messages ko direct cache karo
    if (type === 'conversation' || type === 'extendedTextMessage') {
      const text = body.conversation || body.extendedTextMessage?.text || ''
      if (text) mediaCache.set(msg.key.id, { type: 'text', text })
      return
    }

    // Media (image/video/audio/doc) ko download karke cache karo
    if (body[type] && ['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage', 'stickerMessage'].includes(type)) {
      try {
        const stream = await downloadContentFromMessage(body[type], type.replace('Message', '').toLowerCase())
        const chunks = []
        for await (const chunk of stream) chunks.push(chunk)
        const buffer = Buffer.concat(chunks)
        
        if (buffer.length > 0) {
          mediaCache.set(msg.key.id, { 
            type, 
            buffer, 
            mimetype: body[type].mimetype,
            ptt: body[type].ptt,
            fileName: body[type].fileName,
            caption: body[type].caption || ''
          })
          // Cache size limit (500 messages tak)
          if (mediaCache.size > 500) mediaCache.delete(mediaCache.keys().next().value)
        }
      } catch (e) {
        // Ignore download errors in background
      }
    }
  },

  // 2. Jab koi message delete kare, toh cache se turant nikalo aur bhejo
  onDelete: async (sock, protocolMsg, utils) => {
    if (!utils.settings.antiDelete) return
    
    const key = protocolMsg.key
    if (!key?.id || !key.remoteJid) return

    const isGroup = key.remoteJid.endsWith('@g.us')
    
    // Settings check (p = private/normal, g = group)
    if (utils.settings.antiDeleteMode === 'p' && isGroup) return
    if (utils.settings.antiDeleteMode === 'g' && !isGroup) return

    // Pehle downloaded cache se dhoondo
    const cachedData = mediaCache.get(key.id)
    
    // Agar downloaded cache mein nahi hai, toh purane text cache se dhoondo
    const cachedMsg = utils.getCachedMessage(key)
    
    if (!cachedData && !cachedMsg) {
      console.log('❌ Delete Event: Message not found in cache')
      return
    }

    const sender = key.participant || key.remoteJid
    const senderName = sender.split('@')[0]
    const label = `🗑️ *Deleted Message*\nFrom: @${senderName}`

    try {
      // Agar media cache mein mila (fastest)
      if (cachedData) {
        if (cachedData.type === 'text') {
          await utils.sendToSelf(sock, { text: `${label}\n\n${cachedData.text}`, mentions: [sender] })
        } else if (cachedData.type === 'imageMessage') {
          await utils.sendToSelf(sock, { image: cachedData.buffer, caption: `${label}\n\n${cachedData.caption}`, mentions: [sender] })
        } else if (cachedData.type === 'videoMessage') {
          await utils.sendToSelf(sock, { video: cachedData.buffer, caption: `${label}\n\n${cachedData.caption}`, mentions: [sender] })
        } else if (cachedData.type === 'audioMessage') {
          await utils.sendToSelf(sock, { audio: cachedData.buffer, mimetype: cachedData.mimetype || 'audio/mpeg', ptt: !!cachedData.ptt, mentions: [sender] })
        } else if (cachedData.type === 'stickerMessage') {
          await utils.sendToSelf(sock, { sticker: cachedData.buffer, mentions: [sender] })
        } else if (cachedData.type === 'documentMessage') {
          await utils.sendToSelf(sock, { document: cachedData.buffer, mimetype: cachedData.mimetype, fileName: cachedData.fileName, caption: `${label}\n\n${cachedData.caption}`, mentions: [sender] })
        }
      } 
      // Agar media cache miss ho gaya, par text message cache mein hai
      else if (cachedMsg?.message) {
        const body = unwrapMessage(cachedMsg.message)
        const type = getContentType(body)
        
        if (type === 'conversation' || type === 'extendedTextMessage') {
          const text = body.conversation || body.extendedTextMessage?.text || ''
          await utils.sendToSelf(sock, { text: `${label}\n\n${text}`, mentions: [sender] })
        } else if (body[type]) {
          // Try live download (might fail if deleted from server)
          const stream = await downloadContentFromMessage(body[type], type.replace('Message', '').toLowerCase())
          const chunks = []
          for await (const c of stream) chunks.push(c)
          const buffer = Buffer.concat(chunks)
          
          const caption = `${label}${body[type].caption ? `\n\n${body[type].caption}` : ''}`
          if (type === 'imageMessage') await utils.sendToSelf(sock, { image: buffer, caption, mentions: [sender] })
          else if (type === 'videoMessage') await utils.sendToSelf(sock, { video: buffer, caption, mentions: [sender] })
          else if (type === 'audioMessage') await utils.sendToSelf(sock, { audio: buffer, mimetype: body[type].mimetype || 'audio/mpeg', ptt: !!body[type].ptt })
          else if (type === 'stickerMessage') await utils.sendToSelf(sock, { sticker: buffer })
        }
      }

      console.log(`✅ Anti-Delete Recovered (${isGroup ? 'Group' : 'Private'})`)
      
      // Cache se delete kar do taaki memory full na ho
      mediaCache.delete(key.id)
      
    } catch (error) {
      console.error('❌ Anti-Delete Error:', error.message)
    }
  }
}
