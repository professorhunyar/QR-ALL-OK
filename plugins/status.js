import { downloadContentFromMessage } from '@qadeer-xtech/stablebail'
import { unwrapMessage } from '../index.js'

export default {
  onStatus: async (sock, msg, utils) => {
    const participant = msg.key?.participantAlt || msg.key?.participant
    if (!participant) return

    // 1. LIKE STATUS
    if (utils.settings.autoStatusView && utils.settings.autoStatusLike) {
      try {
        await sock.sendMessage('status@broadcast', { 
          react: { text: '🤍', key: msg.key } 
        }, { statusJidList: [participant] })
        console.log('🤍 Status Liked')
      } catch (e) { console.log('❌ Status Like Failed:', e.message) }
    }

    // 2. MARK AS SEEN
    if (utils.settings.autoStatusView) {
      try { 
        await sock.readMessages([msg.key]) 
        console.log('👁️ Status Seen')
      } catch (e) { console.log('❌ Status Read Failed:', e.message) }
    }

    // 3. SAVE STATUS TO SELF
    if (utils.settings.saveViewedStatusToSelf) {
      try {
        const body = unwrapMessage(msg.message)
        const type = Object.keys(body)[0]
        const media = body[type]
        
        let senderNumber = participant.split('@')[0].split(':')[0]
        let senderName = senderNumber
        
        if (utils.contactNames && typeof utils.contactNames.get === 'function') {
          const savedName = utils.contactNames.get(participant) || utils.contactNames.get(`${senderNumber}@s.whatsapp.net`)
          if (savedName) senderName = savedName
        }

        const caption = `📲 *Status saved*\nIska status: ${senderName} (@${senderNumber})`

        if (type === 'imageMessage') {
          const stream = await downloadContentFromMessage(media, 'image')
          const chunks = []
          for await (const c of stream) chunks.push(c)
          await utils.sendToSelf(sock, { image: Buffer.concat(chunks), caption })
          console.log('✅ Image Status Saved')
        } 
        else if (type === 'videoMessage') {
          const stream = await downloadContentFromMessage(media, 'video')
          const chunks = []
          for await (const c of stream) chunks.push(c)
          await utils.sendToSelf(sock, { video: Buffer.concat(chunks), caption })
          console.log('✅ Video Status Saved')
        } 
        else if (type === 'conversation' || type === 'extendedTextMessage') {
          const text = body.conversation || body.extendedTextMessage?.text || ''
          await utils.sendToSelf(sock, { text: `${caption}\n\n${text}` })
          console.log('✅ Text Status Saved')
        }
      } catch (e) {
        console.log('❌ Status Save Failed:', e.message)
      }
    }
  },
  
  // Command to manually turn on/off status features
  commands: {
    status: async (sock, msg, args, utils) => {
      const val = args[0]?.toLowerCase()
      if (val === 'on') {
        utils.settings.autoStatusView = true
        utils.settings.saveViewedStatusToSelf = true
        utils.settings.autoStatusLike = true
      } else if (val === 'off') {
        utils.settings.autoStatusView = false
        utils.settings.saveViewedStatusToSelf = false
        utils.settings.autoStatusLike = false
      } else {
        return sock.sendMessage(utils.chat, { 
          text: `Status Auto View: ${utils.settings.autoStatusView ? 'ON' : 'OFF'}\nStatus Auto Like: ${utils.settings.autoStatusLike ? 'ON' : 'OFF'}\nSave to Self: ${utils.settings.saveViewedStatusToSelf ? 'ON' : 'OFF'}\n\nUse .status on/off` 
        })
      }
      utils.saveSettings()
      await sock.sendMessage(utils.chat, { 
        text: `✅ Status Auto View: ${utils.settings.autoStatusView ? 'ON' : 'OFF'}\n✅ Save to Self: ${utils.settings.saveViewedStatusToSelf ? 'ON' : 'OFF'}` 
      }, { quoted: msg })
    }
  }
}
