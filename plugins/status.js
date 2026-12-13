import { downloadContentFromMessage } from '@qadeer-xtech/stablebail'
import { unwrapMessage } from '../index.js'

export default {
  onStatus: async (sock, msg, utils) => {
    const participant = msg.key?.participantAlt || msg.key?.participant
    if (!participant) return

    // Like Status
    if (utils.settings.autoStatusView && utils.settings.autoStatusLike) {
      try {
        await sock.sendMessage('status@broadcast', { react: { text: '🤍', key: msg.key } }, { statusJidList: [participant] })
      } catch (e) { console.log('❌ Status Like Failed:', e.message) }
    }

    // Read Receipt
    if (utils.settings.autoStatusView) {
      try { await sock.readMessages([msg.key]) } catch (e) {}
    }

    // Save Status
    if (utils.settings.saveViewedStatusToSelf) {
      const body = unwrapMessage(msg.message)
      const type = Object.keys(body)[0]
      const media = body[type]
      const senderName = utils.contactNames.get(participant) || msg.pushName || 'Unknown'
      const caption = `📲 Status from ${senderName}`
      
      try {
        if (type === 'imageMessage') {
          const stream = await downloadContentFromMessage(media, 'image')
          const chunks = []; for await (const c of stream) chunks.push(c)
          await utils.sendToSelf(sock, { image: Buffer.concat(chunks), caption }, msg)
        } else if (type === 'videoMessage') {
          const stream = await downloadContentFromMessage(media, 'video')
          const chunks = []; for await (const c of stream) chunks.push(c)
          await utils.sendToSelf(sock, { video: Buffer.concat(chunks), caption }, msg)
        } else if (['conversation', 'extendedTextMessage'].includes(type)) {
          await utils.sendToSelf(sock, { text: `${caption}\n${body.conversation || body.extendedTextMessage?.text || ''}` }, msg)
        }
      } catch (e) { console.log('❌ Status Save Failed:', e.message) }
    }
  },
  commands: {
    status: async (sock, msg, args, utils) => {
      const val = args[0]?.toLowerCase()
      if (val === 'on') {
        utils.settings.autoStatusView = true; utils.settings.saveViewedStatusToSelf = true; utils.settings.autoStatusLike = true
      } else if (val === 'off') {
        utils.settings.autoStatusView = false; utils.settings.saveViewedStatusToSelf = false; utils.settings.autoStatusLike = false
      } else {
        return sock.sendMessage(utils.chat, { text: `Status Auto View: ${utils.settings.autoStatusView ? 'ON' : 'OFF'}\nUse .status on/off` })
      }
      utils.saveSettings()
      await sock.sendMessage(utils.chat, { text: `✅ Status Auto View: ${utils.settings.autoStatusView ? 'ON' : 'OFF'}` })
    }
  }
}
