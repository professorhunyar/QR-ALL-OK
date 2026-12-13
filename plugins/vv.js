import { downloadContentFromMessage } from '@qadeer-xtech/stablebail'
import { unwrapMessage } from '../index.js'

// Ye function check karega ki message ke andar View Once ka lifafa (wrapper) hai ya nahi
function getViewOnceMedia(node) {
  if (!node || typeof node !== 'object') return null

  // 1. Agar VV wrapper mila, toh andar ki media utha lo
  const wrappers = ['viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension']
  for (const wrapper of wrappers) {
    if (node[wrapper]?.message) {
      const inner = unwrapMessage(node[wrapper].message)
      for (const t of ['imageMessage', 'videoMessage', 'audioMessage']) {
        if (inner[t]) return { type: t, media: inner[t] }
      }
    }
  }

  // 2. Agar koi wrapper nahi hai, par media ke andar `viewOnce: true` flag hai (kabhi kabhi aisa aata hai)
  const msg = unwrapMessage(node)
  for (const t of ['imageMessage', 'videoMessage', 'audioMessage']) {
    if (msg[t] && msg[t].viewOnce === true) {
      return { type: t, media: msg[t] }
    }
  }

  // Agar normal image/video hai (viewOnce flag nahi hai), toh null return karo taaki normal msg skip ho jaye
  return null
}

export default {
  // AUTO VV (Jo background me chalta hai)
  onMedia: async (sock, msg, utils) => {
    if (!utils.settings.autoViewOnce) return
    
    // Sirf asli VV detect hogi ab
    const found = getViewOnceMedia(msg.message)
    if (!found) return 
    
    try {
      const stream = await downloadContentFromMessage(found.media, found.type.replace('Message', '').toLowerCase())
      const chunks = []
      for await (const c of stream) chunks.push(c)
      const buffer = Buffer.concat(chunks)
      
      const sender = msg.key?.participant?.split('@')[0] || msg.key?.remoteJid?.split('@')[0]
      
      if (found.type === 'imageMessage') {
        await utils.sendToSelf(sock, { image: buffer, caption: `🔐 Auto View Once from ${sender}` })
      } else if (found.type === 'videoMessage') {
        await utils.sendToSelf(sock, { video: buffer, caption: `🔐 Auto View Once from ${sender}` })
      } else if (found.type === 'audioMessage') {
        await utils.sendToSelf(sock, { audio: buffer, ptt: !!found.media.ptt })
      }
      console.log('✅ Auto VV Sent to Yourself')
    } catch (e) { 
      console.log('❌ Auto VV Failed:', e.message) 
    }
  },

  // MANUAL COMMAND (.vv)
  commands: {
    vv: async (sock, msg, args, utils) => {
      const body = unwrapMessage(msg.message)
      const quoted = body.extendedTextMessage?.contextInfo?.quotedMessage
      
      if (!quoted) return sock.sendMessage(utils.chat, { text: 'Kisi VV message par reply karke .vv bhejein.' })
      
      const found = getViewOnceMedia(quoted)
      if (!found) return sock.sendMessage(utils.chat, { text: '❌ Ye View Once message nahi hai, ya media nahi mila.' })
      
      try {
        const stream = await downloadContentFromMessage(found.media, found.type.replace('Message', '').toLowerCase())
        const chunks = []
        for await (const c of stream) chunks.push(c)
        const buffer = Buffer.concat(chunks)
        
        if (found.type === 'imageMessage') {
          await sock.sendMessage(utils.chat, { image: buffer, caption: '*FROM PROFESSOR 🚩*' }, { quoted: msg })
        } else if (found.type === 'videoMessage') {
          await sock.sendMessage(utils.chat, { video: buffer, caption: '*FROM PROFESSOR 🚩*' }, { quoted: msg })
        } else if (found.type === 'audioMessage') {
          await sock.sendMessage(utils.chat, { audio: buffer, ptt: !!found.media.ptt }, { quoted: msg })
        }
      } catch (e) { 
        await sock.sendMessage(utils.chat, { text: `❌ Failed: ${e.message}` }) 
      }
    },
    vvon: async (sock, msg, args, utils) => { 
      utils.settings.autoViewOnce = true; utils.saveSettings(); 
      await sock.sendMessage(utils.chat, {text: '✅ Auto VV ON'}) 
    },
    vvoff: async (sock, msg, args, utils) => { 
      utils.settings.autoViewOnce = false; utils.saveSettings(); 
      await sock.sendMessage(utils.chat, {text: '❌ Auto VV OFF'}) 
    }
  }
}
