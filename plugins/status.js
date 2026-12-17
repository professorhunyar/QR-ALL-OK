// STATUS FEATURE - EXTRACTED

// Add inside settings:
autoStatusView: true,
saveViewedStatusToSelf: true,
autoStatusLike: true,

// Required declarations:
const savedStatusKeys = new Set()
const contactNames = new Map()

// Save viewed status to your own chat
async function saveStatusToSelf(sock, message) {
  try {
    const body = unwrapMessage(message.message || {})
    const type = getContentType(body)
    const senderJid = message.key?.participantAlt || message.key?.participant || ''
    let senderNumber = ''

    if (senderJid.endsWith('@s.whatsapp.net')) {
      senderNumber = senderJid.split('@')[0].split(':')[0]
    } else if (senderJid.endsWith('@lid')) {
      try {
        const pnJid = await sock.signalRepository?.lidMapping?.getPNForLID(senderJid)
        if (pnJid?.endsWith('@s.whatsapp.net')) {
          senderNumber = pnJid.split('@')[0].split(':')[0]
        }
      } catch (error) {
        console.log('LID LOOKUP FAILED:', error.message)
      }
    }

    const phoneJid = senderNumber ? `${senderNumber}@s.whatsapp.net` : ''
    const senderName =
      contactNames.get(senderJid) ||
      (phoneJid ? contactNames.get(phoneJid) : '') ||
      message.pushName ||
      'Unknown Contact'

    const caption = senderNumber
      ? `📲 Status from ${senderName} (+${senderNumber})`
      : `📲 Status from ${senderName} (Number unavailable)`

    if (type === 'imageMessage') {
      const stream = await downloadContentFromMessage(body.imageMessage, 'image')
      const chunks = []
      for await (const chunk of stream) chunks.push(chunk)
      await sendToSelf(sock, { image: Buffer.concat(chunks), caption }, message)
    } else if (type === 'videoMessage') {
      const stream = await downloadContentFromMessage(body.videoMessage, 'video')
      const chunks = []
      for await (const chunk of stream) chunks.push(chunk)
      await sendToSelf(sock, { video: Buffer.concat(chunks), caption }, message)
    } else if (type === 'extendedTextMessage' || type === 'conversation') {
      const text = body.conversation || body.extendedTextMessage?.text || ''
      await sendToSelf(sock, { text: `${caption}\n${text}` }, message)
    }
    console.log('✅ STATUS COPIED TO SELF WITH ORIGINAL REFERENCE')
  } catch (error) {
    console.error('STATUS SAVE FAILED:', error)
  }
}

// Auto-like status
async function likeStatus(sock, message) {
  try {
    const participant = message.key?.participantAlt || message.key?.participant
    if (!participant) {
      console.log('⚠️ Status participant missing, like skipped')
      return
    }

    const result = await sock.sendMessage(
      'status@broadcast',
      { react: { text: '🤍', key: message.key } },
      { statusJidList: [participant] }
    )
    console.log('🤍 STATUS REACTION SUBMITTED:', participant)
    console.log('Reaction result:', result?.key?.id || 'Submitted')
  } catch (error) {
    console.error('❌ STATUS LIKE FAILED:', error)
  }
}

// Contact name cache - put inside connect(), after sock is created
sock.ev.on('contacts.upsert', contacts => {
  for (const contact of contacts) {
    if (contact.id && (contact.name || contact.notify)) {
      contactNames.set(contact.id, contact.name || contact.notify)
    }
  }
})
sock.ev.on('contacts.update', contacts => {
  for (const contact of contacts) {
    if (contact.id && (contact.name || contact.notify)) {
      contactNames.set(contact.id, contact.name || contact.notify)
    }
  }
})

// Status event handler - inside messages.upsert loop, before normal message checks
if (chat === 'status@broadcast') {
  const participant = message.key?.participantAlt || message.key?.participant || ''
  const statusId = `${participant}:${message.key?.id || ''}`

  console.log('📲 STATUS EVENT RECEIVED:', {
    id: message.key?.id,
    participant,
    hasMessage: !!message.message,
    autoStatusView: settings.autoStatusView,
    autoStatusLike: settings.autoStatusLike,
    saveViewedStatusToSelf: settings.saveViewedStatusToSelf
  })

  if (!message.message || message.key?.fromMe || !message.key?.id) continue
  if (savedStatusKeys.has(statusId)) continue

  savedStatusKeys.add(statusId)
  if (savedStatusKeys.size > 500) {
    savedStatusKeys.delete(savedStatusKeys.values().next().value)
  }

  if (settings.autoStatusView) {
    if (settings.autoStatusLike) await likeStatus(sock, message)
    try {
      await sock.readMessages([message.key])
      console.log('👁️ STATUS READ RECEIPT SUBMITTED:', message.key.id)
    } catch (error) {
      console.error('❌ STATUS READ FAILED:', error?.message || error)
    }
  }

  if (settings.saveViewedStatusToSelf) {
    await saveStatusToSelf(sock, message)
  }
  continue
}

// .status on/off command - inside your command handler
} else if (cmd === 'status') {
  if (value === 'on') {
    settings.autoStatusView = true
    settings.saveViewedStatusToSelf = true
    settings.autoStatusLike = true
  } else if (value === 'off') {
    settings.autoStatusView = false
    settings.saveViewedStatusToSelf = false
    settings.autoStatusLike = false
  } else {
    await sock.sendMessage(chat, {
      text: `Status Auto View: ${settings.autoStatusView ? 'ON' : 'OFF'}\nStatus Auto Like: ${settings.autoStatusLike ? 'ON' : 'OFF'}\nSave Status to Self: ${settings.saveViewedStatusToSelf ? 'ON' : 'OFF'}\nUse .status on/off`
    }, { quoted: message })
    continue
  }

  saveSettings()
  await sock.sendMessage(chat, {
    text: `✅ Status Auto View: ${settings.autoStatusView ? 'ON' : 'OFF'}\n✅ Status Auto Like: ${settings.autoStatusLike ? 'ON' : 'OFF'}\n✅ Save Status to Self: ${settings.saveViewedStatusToSelf ? 'ON' : 'OFF'}`
  }, { quoted: message })
}
