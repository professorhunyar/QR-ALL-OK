import { downloadContentFromMessage } from '@qadeer-xtech/stablebail'
import { unwrapMessage } from '../index.js'

export default {
  commands: {
    sticker: async (sock, msg, args, utils) => {
      const body = unwrapMessage(msg.message)
      const quoted = unwrapMessage(body.extendedTextMessage?.contextInfo?.quotedMessage || {})
      const source = quoted.imageMessage || body.imageMessage
      
      if (!source) return sock.sendMessage(utils.chat, { text: 'Photo par reply karke .sticker likhein.' })
      
      try {
        const stream = await downloadContentFromMessage(source, 'image')
        const chunks = []; for await (const c of stream) chunks.push(c)
        const buffer = Buffer.concat(chunks)
        
        let sharp; try { sharp = (await import('sharp')).default } catch { return sock.sendMessage(utils.chat, { text: '❌ sharp missing.' }) }
        
        const stickerBuffer = await sharp(buffer).rotate().resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).webp({ quality: 82 }).toBuffer()
        await sock.sendMessage(utils.chat, { sticker: stickerBuffer }, { quoted: msg })
      } catch (e) { await sock.sendMessage(utils.chat, { text: `❌ Sticker nahi ban saka.` }) }
    }
  }
}
