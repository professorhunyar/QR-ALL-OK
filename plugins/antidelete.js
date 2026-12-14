import { downloadContentFromMessage, getContentType } from '@qadeer-xtech/stablebail'
import { unwrapMessage } from '../index.js'

const mediaCache = new Map()
const processedDeletes = new Set()

export default {
  onMedia: async (sock, msg, utils) => {
    if (msg.key?.fromMe) return
    if (msg.key?.remoteJid === 'status@broadcast') return

    const body = unwrapMessage(msg.message || {})
    const type = getContentType(body)
    
    if (!type) return

    if (type === 'conversation' || type === 'extendedTextMessage') {
      const text = body.conversation || body.extendedTextMessage?.text || ''
      if (text) mediaCache.set(msg.key.id, { type: 'text', text })
      return
    }

    if (body[type] && ['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage', 'stickerMessage'].includes(type)) {
      try {
        const stream = await downloadContentFromMessage(body[type], type.replace('Message', '').toLowerCase())
        const chunks = []
        for await (const chunk of stream) chunks.push(chunk)
        const buffer = Buffer.concat(chunks)
        
        if (buffer.length > 0) {
          mediaCache.set(msg.key.id, { 
            type, buffer, mimetype: body[type].mimetype, ptt: body[type].ptt, fileName: body[type].fileName, caption: body[type].caption || ''
          })
          if (mediaCache.size > 100) mediaCache.delete(mediaCache.keys().next().value)
        }
      } catch (e) {}
    }
  },

  onDelete: async (sock, protocolMsg, utils) => {
    if (!utils.settings.antiDelete) return
    
    const key = protocolMsg.key
    if (!key?.id || !key.remoteJid) return

    if (processedDeletes.has(key.id)) return
    processedDeletes.add(key.id)
    if (processedDeletes.size > 100) processedDeletes.delete(processedDeletes.values().next().value)

    // ==========================================
    // 1. STATUS DELETE RECOVERY
    // ==========================================
    if (global.statusKeyCache && global.statusKeyCache.has(key.id)) {
      const deletedStatusKey = global.statusKeyCache.get(key.id)
      
      let participant = deletedStatusKey.participant || deletedStatusKey.remoteJid || ''
      let senderName = participant.split('@')[0]
      
      if (utils.contactNames && typeof utils.contactNames.get === 'function') {
        const savedName = utils.contactNames.get(participant) || utils.contactNames.get(`${participant.split('@')[0]}@s.whatsapp.net`)
        if (savedName) senderName = savedName
      }

      const label = `🚨 *STATUS DELETED*\nIsne lagaya tha: ${senderName}`
      
      try {
        // Status ko quote karke bhej rahe hain
        await utils.sendToSelf(sock, { text: `${label}\n\n_Yeh status abhi delete kar diya gaya hai. Neeche quoted message par click karke dekhein._` }, { quoted: { key: deletedStatusKey, message: { conversation: 'Deleted Status' } } }, participant)
        console.log('✅ Deleted Status Recovered')
      } catch (e) {
        console.log('❌ Status Delete Recovery Failed:', e.message)
      }
      
      global.statusKeyCache.delete(key.id)
      return
    }

    // ==========================================
    // 2. NORMAL MESSAGE DELETE RECOVERY
    // ==========================================
    const cachedData = mediaCache.get(key.id)
    const cachedMsg = utils.getCachedMessage(key)
    
    if (!cachedData && !cachedMsg) {
      console.log('❌ Delete Event: Message not found in cache')
      return
    }

    let sender = key.participant || cachedMsg?.key?.participant || cachedMsg?.key?.remoteJid || key.remoteJid
    
    if (sender.includes('@lid') && sock.signalRepository?.lidMapping) {
      try {
        const pnJid = await sock.signalRepository.lidMapping.getPNForLID(sender)
        if (pnJid) sender = pnJid
      } catch (e) {}
    }

    let senderNumber = sender.split('@')[0].split(':')[0]
    let senderName = senderNumber
    
    if (utils.contactNames && typeof utils.contactNames.get === 'function') {
      const savedName = utils.contactNames.get(sender) || utils.contactNames.get(`${senderNumber}@s.whatsapp.net`)
      if (savedName) senderName = savedName
    }
    
    const label = `🗑️ *Deleted Message*\nIsne bheji: ${senderName}`

    try {
      if (cachedData) {
        if (cachedData.type === 'text') {
          await utils.sendToSelf(sock, { text: `${label}\n\n${cachedData.text}` }, null, sender)
        } else if (cachedData.type === 'imageMessage') {
          await utils.sendToSelf(sock, { image: cachedData.buffer, caption: `${label}\n\n${cachedData.caption}` }, null, sender)
        } else if (cachedData.type === 'videoMessage') {
          await utils.sendToSelf(sock, { video: cachedData.buffer, caption: `${label}\n\n${cachedData.caption}` }, null, sender)
        } else if (cachedData.type === 'audioMessage') {
          await utils.sendToSelf(sock, { audio: cachedData.buffer, mimetype: cachedData.mimetype || 'audio/mpeg', ptt: !!cachedData.ptt }, null, sender)
        } else if (cachedData.type === 'stickerMessage') {
          await utils.sendToSelf(sock, { sticker: cachedData.buffer }, null, sender)
        } else if (cachedData.type === 'documentMessage') {
          await utils.sendToSelf(sock, { document: cachedData.buffer, mimetype: cachedData.mimetype, fileName: cachedData.fileName, caption: `${label}\n\n${cachedData.caption}` }, null, sender)
        }
      } 
      else if (cachedMsg?.message) {
        const body = unwrapMessage(cachedMsg.message)
        const type = getContentType(body)
        
        if (type === 'conversation' || type === 'extendedTextMessage') {
          const text = body.conversation || body.extendedTextMessage?.text || ''
          await utils.sendToSelf(sock, { text: `${label}\n\n${text}` }, null, sender)
        } else if (body[type]) {
          const stream = await downloadContentFromMessage(body[type], type.replace('Message', '').toLowerCase())
          const chunks = []
          for await (const c of stream) chunks.push(c)
          const buffer = Buffer.concat(chunks)
          
          const caption = `${label}${body[type].caption ? `\n\n${body[type].caption}` : ''}`
          if (type === 'imageMessage') await utils.sendToSelf(sock, { image: buffer, caption }, null, sender)
          else if (type === 'videoMessage') await utils.sendToSelf(sock, { video: buffer, caption }, null, sender)
          else if (type === 'audioMessage') await utils.sendToSelf(sock, { audio: buffer, mimetype: body[type].mimetype || 'audio/mpeg', ptt: !!body[type].ptt })
          else if (type === 'stickerMessage') await utils.sendToSelf(sock, { sticker: buffer })
        }
      }

      console.log(`✅ Anti-Delete Recovered`)
      mediaCache.delete(key.id)
      
    } catch (error) {
      console.error('❌ Anti-Delete Error:', error.message)
    }
  }
}
