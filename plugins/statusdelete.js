export default {
  onDelete: async (sock, protocolMsg, utils) => {
    const key = protocolMsg?.key
    if (!key?.id) return

    // Sirf status delete event pakdo
    if (key.remoteJid !== 'status@broadcast') return

    // Status cache check karo
    if (!global.statusKeyCache || !global.statusKeyCache.has(key.id)) return

    const deletedStatusKey = global.statusKeyCache.get(key.id)
    let participant = deletedStatusKey.participant || deletedStatusKey.remoteJid || ''

    // LID to normal number
    if (participant.includes('@lid') && sock.signalRepository?.lidMapping) {
      try {
        const pnJid = await sock.signalRepository.lidMapping.getPNForLID(participant)
        if (pnJid) participant = pnJid
      } catch (e) {}
    }

    const senderNumber = participant.split('@')[0].split(':')[0]
    let senderName = senderNumber

    if (utils.contactNames && typeof utils.contactNames.get === 'function') {
      const savedName = utils.contactNames.get(participant) || utils.contactNames.get(`${senderNumber}@s.whatsapp.net`)
      if (savedName) senderName = savedName
    }

    const label = `🚨 *STATUS DELETED*\nIsne lagaya tha: @${senderNumber} (${senderName})`

    // Disk cache se media nikalo
    if (global.statusDiskCache && global.statusDiskCache.has(key.id)) {
      const cached = global.statusDiskCache.get(key.id)
      try {
        if (cached.type === 'imageMessage') {
          await utils.sendToSelf(
            sock,
            { image: cached.buffer, caption: `${label}${cached.caption ? `\n\n${cached.caption}` : ''}` },
            null,
            participant
          )
        } else if (cached.type === 'videoMessage') {
          await utils.sendToSelf(
            sock,
            { video: cached.buffer, caption: `${label}${cached.caption ? `\n\n${cached.caption}` : ''}` },
            null,
            participant
          )
        } else if (cached.type === 'audioMessage') {
          await utils.sendToSelf(
            sock,
            { audio: cached.buffer, mimetype: cached.mimetype || 'audio/mpeg', ptt: !!cached.ptt },
            null,
            participant
          )
        } else if (cached.type === 'documentMessage') {
          await utils.sendToSelf(
            sock,
            { document: cached.buffer, mimetype: cached.mimetype || 'application/octet-stream', fileName: cached.fileName || 'status-doc', caption: `${label}${cached.caption ? `\n\n${cached.caption}` : ''}` },
            null,
            participant
          )
        }
        console.log(`✅ Deleted Status Recovered (media) from ${senderNumber}`)
        global.statusDiskCache.delete(key.id)
      } catch (e) {
        console.log('❌ Status Delete Media Recovery Failed:', e.message)
        // Fallback: text only
        await utils.sendToSelf(
          sock,
          { text: `${label}\n\n_Yeh status delete kar diya gaya hai, lekin media recover nahi ho saka._` },
          null,
          participant
        )
      }
    } else {
      // Media nahi hai, sirf text
      try {
        await utils.sendToSelf(
          sock,
          { text: `${label}\n\n_Yeh status abhi delete kar diya gaya hai._` },
          null,
          participant
        )
        console.log(`✅ Deleted Status Recovered (text only) from ${senderNumber}`)
      } catch (e) {
        console.log('❌ Status Delete Recovery Failed:', e.message)
      }
    }

    // Cache se delete
    global.statusKeyCache.delete(key.id)
  }
}
