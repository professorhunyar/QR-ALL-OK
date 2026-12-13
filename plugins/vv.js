import { downloadMediaMessage, downloadContentFromMessage } from '@qadeer-xtech/stablebail'
import { unwrapMessage } from '../index.js'

function getViewOnceMedia(node) {
  if (!node || typeof node !== 'object') return null

  const wrappers = ['viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension']
  for (const wrapper of wrappers) {
    if (node[wrapper]?.message) {
      const inner = unwrapMessage(node[wrapper].message)
      for (const t of ['imageMessage', 'videoMessage', 'audioMessage']) {
        if (inner[t]) return { type: t, media: inner[t] }
      }
    }
  }

  const msg = unwrapMessage(node)
  for (const t of ['imageMessage', 'videoMessage', 'audioMessage']) {
    if (msg[t] && msg[t].viewOnce === true) {
      return { type: t, media: msg[t] }
    }
  }
  return null
}

export default {
  onMedia: async (sock, msg, utils) => {
    if (!utils.settings.autoViewOnce) return
    
    const found = getViewOnceMedia(msg.message)
    if (!found) return 
    
    try {
      // StableBail ka 'downloadMediaMessage' bypass use karta hai
      const buffer = await downloadMediaMessage(
        msg,
        'buffer',
        {},
        { reuploadRequest: sock.updateMediaMessage }
      )
      
      if (!buffer || !buffer.length) throw new Error("Empty buffer")
      
      const sender = msg.key?.participant?.split('@')[0] || msg.key?.remoteJid?.split('@')[0]
      
      if (found.type === 'imageMessage') {
        await utils.sendToSelf(sock, { image: buffer, caption: `🔐 Auto VV from ${sender}` })
      } else if (found.type === 'videoMessage') {
        await utils.sendToSelf(sock, { video: buffer, caption: `🔐 Auto VV from ${sender}` })
      } else if (found.type === 'audioMessage') {
        await utils.sendToSelf(sock, { audio: buffer, ptt: !!found.media.ptt })
      }
      console.log('✅ Auto VV Sent to Yourself')
    } catch (e) { 
      console.log('❌ Auto VV Failed:', e.message) 
    }
  },

  commands: {
    vv: async (sock, msg, args, utils) => {
      const body = unwrapMessage(msg.message)
      const quoted = body.extendedTextMessage?.contextInfo?.quotedMessage
      
      if (!quoted) return sock.sendMessage(utils.chat, { text: 'Kisi VV message par reply karke .vv bhejein.' })
      
      const found = getViewOnceMedia(quoted)
      if (!found) return sock.sendMessage(utils.chat, { text: '❌ Ye View Once message nahi hai, ya media nahi mila.' })
      
      try {
        // Quoted message ke liye dummy key banani padti hai
        const dummyMsg = { key: msg.key, message: quoted }
        const buffer = await downloadMediaMessage(dummyMsg, 'buffer', {}, { reuploadRequest: sock.updateMediaMessage })
        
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
