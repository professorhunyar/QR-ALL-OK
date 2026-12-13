import { downloadContentFromMessage } from '@whiskeysockets/bail'
import { unwrapMessage, sendToSelf } from '../index.js'

function findViewOnceMedia(node, insideVV = false, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 10) return null
  if (node.viewOnceMessage?.message) return findViewOnceMedia(node.viewOnceMessage.message, true, depth + 1)
  if (node.viewOnceMessageV2?.message) return findViewOnceMedia(node.viewOnceMessageV2.message, true, depth + 1)
  
  for (const t of ['imageMessage', 'videoMessage', 'audioMessage']) {
    if (node[t] && (insideVV || node[t].viewOnce)) return { type: t, media: node[t] }
  }
  return null
}

export default {
  onMedia: async (sock, msg, utils) => {
    if (!utils.settings.autoViewOnce) return
    const found = findViewOnceMedia(msg.message)
    if (!found) return
    try {
      const stream = await downloadContentFromMessage(found.media, found.type.replace('Message', '').toLowerCase())
      const chunks = []
      for await (const c of stream) chunks.push(c)
      const buffer = Buffer.concat(chunks)
      const sender = msg.key?.participant?.split('@')[0] || msg.key?.remoteJid?.split('@')[0]
      
      if (found.type === 'imageMessage') await utils.sendToSelf(sock, { image: buffer, caption: `🔐 Auto VV from ${sender}` })
      else if (found.type === 'videoMessage') await utils.sendToSelf(sock, { video: buffer, caption: `🔐 Auto VV from ${sender}` })
      else if (found.type === 'audioMessage') await utils.sendToSelf(sock, { audio: buffer, ptt: !!found.media.ptt })
      
      console.log('✅ Auto VV Sent')
    } catch (e) { console.log('❌ Auto VV Failed:', e.message) }
  },
  commands: {
    vv: async (sock, msg, args, utils) => {
      const quoted = unwrapMessage(msg.message).extendedTextMessage?.contextInfo?.quotedMessage || msg.message?.extendedTextMessage?.contextInfo?.quotedMessage
      if (!quoted) return sock.sendMessage(utils.chat, { text: 'View Once par reply karke .vv bhejein.' })
      
      const found = findViewOnceMedia(quoted)
      if (!found) return sock.sendMessage(utils.chat, { text: '❌ View Once media nahi mila.' })
      
      try {
        const stream = await downloadContentFromMessage(found.media, found.type.replace('Message', '').toLowerCase())
        const chunks = []
        for await (const c of stream) chunks.push(c)
        const buffer = Buffer.concat(chunks)
        if (found.type === 'imageMessage') await sock.sendMessage(utils.chat, { image: buffer, caption: '*FROM PROFESSOR 🚩*' }, { quoted: msg })
        else if (found.type === 'videoMessage') await sock.sendMessage(utils.chat, { video: buffer, caption: '*FROM PROFESSOR 🚩*' }, { quoted: msg })
        else if (found.type === 'audioMessage') await sock.sendMessage(utils.chat, { audio: buffer, ptt: !!found.media.ptt }, { quoted: msg })
      } catch (e) { await sock.sendMessage(utils.chat, { text: `❌ Failed: ${e.message}` }) }
    },
    vvon: async (sock, msg, args, utils) => { utils.settings.autoViewOnce = true; utils.saveSettings(); await sock.sendMessage(utils.chat, {text: 'Auto VV ON'}) },
    vvoff: async (sock, msg, args, utils) => { utils.settings.autoViewOnce = false; utils.saveSettings(); await sock.sendMessage(utils.chat, {text: 'Auto VV OFF'}) }
  }
}
