import { downloadContentFromMessage } from '@whiskeysockets/baileys'
import { unwrapMessage } from '../index.js'

export default {
  onDelete: async (sock, protocolMsg, utils) => {
    if (!utils.settings.antiDelete) return
    const key = protocolMsg.key
    if (!key?.id || !key.remoteJid) return
    if (utils.settings.antiDeleteMode === 'p' && key.remoteJid.endsWith('@g.us')) return
    if (utils.settings.antiDeleteMode === 'g' && !key.remoteJid.endsWith('@g.us')) return

    const cached = utils.getCachedMessage(key)
    if (!cached?.message) return console.log('❌ Anti-Delete: Not in cache')
    
    const body = unwrapMessage(cached.message)
    const type = Object.keys(body)[0]
    const media = body[type]
    const sender = key.participant || cached.key?.participant || key.remoteJid
    const label = `🗑️ Deleted msg from @${sender.split('@')[0]}`

    try {
      if (['conversation', 'extendedTextMessage'].includes(type)) {
        await utils.sendToSelf(sock, { text: `${label}\n\n${body.conversation || body.extendedTextMessage?.text || ''}`, mentions: [sender] })
      } else {
        const stream = await downloadContentFromMessage(media, type.replace('Message', '').toLowerCase())
        const chunks = []
        for await (const c of stream) chunks.push(c)
        const buffer = Buffer.concat(chunks)
        const caption = `${label}${media.caption ? `\n\n${media.caption}` : ''}`
        
        if (type === 'imageMessage') await utils.sendToSelf(sock, { image: buffer, caption, mentions: [sender] })
        else if (type === 'videoMessage') await utils.sendToSelf(sock, { video: buffer, caption, mentions: [sender] })
        else if (type === 'audioMessage') await utils.sendToSelf(sock, { audio: buffer, mimetype: 'audio/mpeg', ptt: !!media.ptt })
        else if (type === 'stickerMessage') await utils.sendToSelf(sock, { sticker: buffer })
      }
      console.log('✅ Anti-Delete Sent to Self')
    } catch (e) { console.error('Anti-Delete Error:', e.message) }
  }
}
