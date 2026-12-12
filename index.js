import makeWASocket, {
  DisconnectReason,
  useMultiFileAuthState,
  downloadContentFromMessage,
  downloadMediaMessage,
  getContentType,
  fetchLatestBaileysVersion
} from '@whiskeysockets/baileys'
import pino from 'pino'
import QRCode from 'qrcode'
import fs from 'node:fs'
import path from 'node:path'

const PREFIX = process.env.PREFIX || '.'
const AUTH_DIR = process.env.AUTH_DIR || './auth_info'
const DATA_DIR = './data'
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json')
const STICKER_COMMANDS_FILE = path.join(DATA_DIR, 'sticker_commands.json')
const MAX_CACHE = 1000

const messageCache = new Map()
const messageCacheById = new Map() // id-only index (helps LID / JID mismatches)
const savedStatusKeys = new Set()
const activePresenceChats = new Set()
const contactNames = new Map()
fs.mkdirSync(DATA_DIR, { recursive: true })

let settings = {
  autoStatusView: true,
  saveViewedStatusToSelf: true,
  autoStatusLike: true,
  antiDelete: true,
  antiDeleteMode: 'p',
  alwaysOnline: true,
  autoTyping: false,
  autoRecording: false,
  autoViewOnce: true
}

try {
  if (fs.existsSync(SETTINGS_FILE)) {
    settings = {
      ...settings,
      ...JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'))
    }
  }
} catch (error) {
  console.error('Settings error:', error.message)
}

// FORCE-ON: auto View Once → Message Yourself without any command.
// Operator ne explicitly yahi maanga hai. Manual .autovv off abhi bhi kaam karega,
// lekin next restart pe phir se ON ho jayega jab tak is block ko hata na dein.
if (settings.autoViewOnce !== true) {
  settings.autoViewOnce = true
}

const saveSettings = () =>
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2))

// STICKER COMMANDS (persist across bot restarts)
let stickerCommands = {}
try {
  if (fs.existsSync(STICKER_COMMANDS_FILE)) {
    const stored = JSON.parse(fs.readFileSync(STICKER_COMMANDS_FILE, 'utf8'))
    if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
      stickerCommands = stored
    }
  }
} catch (error) {
  console.error('Sticker commands load error:', error.message)
}

function saveStickerCommands() {
  fs.writeFileSync(STICKER_COMMANDS_FILE, JSON.stringify(stickerCommands, null, 2))
}

function getQuotedSticker(message) {
  const outer = unwrapMessage(message.message || {})

  const context =
    outer.extendedTextMessage?.contextInfo ||
    outer.imageMessage?.contextInfo ||
    outer.videoMessage?.contextInfo ||
    outer.audioMessage?.contextInfo ||
    outer.stickerMessage?.contextInfo

  const quoted = unwrapMessage(context?.quotedMessage || {})
  return quoted.stickerMessage || null
}

function getStickerHash(sticker) {
  if (!sticker?.fileSha256) return null
  return Buffer.from(sticker.fileSha256).toString('base64')
}

saveSettings()

const logger = pino({ level: process.env.LOG_LEVEL || 'silent' })

let onlineHeartbeat = null
let presenceHeartbeat = null

function unwrapMessage(message) {
  let current = message

  while (current) {
    if (current.ephemeralMessage?.message) {
      current = current.ephemeralMessage.message
    } else if (current.viewOnceMessage?.message) {
      current = current.viewOnceMessage.message
    } else if (current.viewOnceMessageV2?.message) {
      current = current.viewOnceMessageV2.message
    } else if (current.viewOnceMessageV2Extension?.message) {
      current = current.viewOnceMessageV2Extension.message
    } else {
      break
    }
  }

  return current
}

function getText(message) {
  const m = unwrapMessage(message.message || {})

  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    ''
  ).trim()
}

function cacheMessage(message) {
  if (!message?.key?.id || !message.message) return

  const id = String(message.key.id)
  const key = `${message.key.remoteJid}:${id}`
  messageCache.set(key, message)
  messageCacheById.set(id, message)

  const isViewOnce = !!(
    findViewOnceMedia(message.message) || hasViewOnceWrapper(message.message)
  )
  console.log('📥 MESSAGE CACHED:', key, isViewOnce ? '[VIEW-ONCE]' : '')

  // Prefer keeping view-once messages: if over limit, drop non-view-once first
  if (messageCache.size > MAX_CACHE) {
    let removed = false
    for (const [k, v] of messageCache) {
      if (k === key) continue
      const vo = !!(findViewOnceMedia(v?.message) || hasViewOnceWrapper(v?.message))
      if (!vo) {
        messageCache.delete(k)
        if (v?.key?.id) messageCacheById.delete(String(v.key.id))
        removed = true
        break
      }
    }
    if (!removed) {
      const oldestKey = messageCache.keys().next().value
      const oldest = messageCache.get(oldestKey)
      messageCache.delete(oldestKey)
      if (oldest?.key?.id) messageCacheById.delete(String(oldest.key.id))
    }
  }
}

function getCachedMessage(key) {
  if (!key?.id) return null

  const id = String(key.id)
  const exactKey = `${key.remoteJid}:${id}`
  const exact = messageCache.get(exactKey)
  if (exact?.message) return exact

  const byId = messageCacheById.get(id)
  if (byId?.message) {
    console.log('✅ CACHE FOUND BY MESSAGE ID:', id)
    return byId
  }

  for (const cached of messageCache.values()) {
    if (cached?.key?.id === id && cached?.message) {
      console.log('✅ CACHE FOUND BY MESSAGE ID (scan):', id)
      return cached
    }
  }

  return null
}

function getSelfJid(sock) {
  const raw = sock.user?.id || ''
  const number = raw.split(':')[0]

  return number ? `${number}@s.whatsapp.net` : null
}

async function sendToSelf(sock, content, quotedMessage = null) {
  const jid = getSelfJid(sock)

  if (!jid) {
    console.log('❌ Self JID not available')
    return
  }

  await sock.sendMessage(
    jid,
    content,
    quotedMessage ? { quoted: quotedMessage } : {}
  )
}
// ANTI DELETE
async function sendAntiDelete(sock, protocolMessage) {
  const key = protocolMessage?.key

  if (!key?.id || !key.remoteJid || !settings.antiDelete) return

  const isGroup = key.remoteJid.endsWith('@g.us')

  if (settings.antiDeleteMode === 'p' && isGroup) return
  if (settings.antiDeleteMode === 'g' && !isGroup) return

  console.log('🗑️ DELETE EVENT:', key.remoteJid, key.id)

  const cached = getCachedMessage(key)

  if (!cached?.message) {
    console.log('❌ MESSAGE NOT FOUND IN CACHE:', key.id)
    return
  }

  const body = unwrapMessage(cached.message)
  const type = getContentType(body)

  const sender =
    key.participant ||
    cached.key?.participant ||
    cached.key?.remoteJid ||
    key.remoteJid

  const label = `🗑️ Deleted message\nFrom: @${sender.split('@')[0]}`

  try {
    if (type === 'conversation' || type === 'extendedTextMessage') {
      const text =
        body.conversation ||
        body.extendedTextMessage?.text ||
        ''

      await sendToSelf(sock, {
        text: `${label}\n\n${text}`,
        mentions: [sender]
      })
    } else if (type && body[type]) {
      const media = body[type]

      const stream = await downloadContentFromMessage(
        media,
        type.replace('Message', '').toLowerCase()
      )

      const chunks = []
      for await (const chunk of stream) chunks.push(chunk)

      const buffer = Buffer.concat(chunks)
      const caption =
        `${label}${media.caption ? `\n\n${media.caption}` : ''}`

      if (type === 'imageMessage') {
        await sendToSelf(sock, {
          image: buffer,
          caption,
          mentions: [sender]
        })
      } else if (type === 'videoMessage') {
        await sendToSelf(sock, {
          video: buffer,
          caption,
          mentions: [sender]
        })
      } else if (type === 'audioMessage') {
        await sendToSelf(sock, {
          audio: buffer,
          mimetype: media.mimetype || 'audio/mpeg',
          ptt: !!media.ptt
        })
      } else if (type === 'stickerMessage') {
        await sendToSelf(sock, { sticker: buffer })
      } else {
        await sendToSelf(sock, {
          text: `${label}\nMedia type: ${type}`
        })
      }
    }

    console.log('✅ DELETED MESSAGE SENT TO MESSAGE YOURSELF')
  } catch (error) {
    console.error('❌ ANTI DELETE RESTORE ERROR:', error)
  }
}

// ===================== VIEW ONCE (improved) =====================
const MAX_RECOVERED_MEDIA_ENTRIES = 50
const MAX_RECOVERED_MEDIA_BYTES = 64 * 1024 * 1024
const recoveredMediaCache = new Map()
let recoveredMediaBytes = 0

function recoveredMediaKey(key) {
  return key?.remoteJid && key?.id ? `${key.remoteJid}:${key.id}` : ''
}

function getCachedRecoveredMedia(key) {
  const cacheKey = recoveredMediaKey(key)
  const entry = cacheKey && recoveredMediaCache.get(cacheKey)
  if (!entry) return null
  // LRU refresh
  recoveredMediaCache.delete(cacheKey)
  recoveredMediaCache.set(cacheKey, entry)
  return entry.result
}

function rememberRecoveredMedia(key, result) {
  const cacheKey = recoveredMediaKey(key)
  const buffer = result?.buffer
  if (
    !cacheKey ||
    !Buffer.isBuffer(buffer) ||
    !buffer.length ||
    buffer.length > MAX_RECOVERED_MEDIA_BYTES
  ) {
    return
  }

  const previous = recoveredMediaCache.get(cacheKey)
  if (previous) {
    recoveredMediaBytes -= previous.size
    recoveredMediaCache.delete(cacheKey)
  }

  recoveredMediaCache.set(cacheKey, { result, size: buffer.length })
  recoveredMediaBytes += buffer.length

  while (
    recoveredMediaCache.size > MAX_RECOVERED_MEDIA_ENTRIES ||
    recoveredMediaBytes > MAX_RECOVERED_MEDIA_BYTES
  ) {
    const oldestKey = recoveredMediaCache.keys().next().value
    const oldest = recoveredMediaCache.get(oldestKey)
    if (!oldest) break
    recoveredMediaBytes -= oldest.size
    recoveredMediaCache.delete(oldestKey)
  }
}

function hasViewOnceWrapper(message) {
  let current = message
  for (let depth = 0; current && depth < 12; depth += 1) {
    if (
      current.viewOnceMessage ||
      current.viewOnceMessageV2 ||
      current.viewOnceMessageV2Extension ||
      Object.keys(current).some(k => /viewOnceMessage/i.test(k))
    ) {
      return true
    }
    current =
      current.ephemeralMessage?.message ||
      current.documentWithCaptionMessage?.message ||
      current.deviceSentMessage?.message ||
      null
  }
  return false
}

function findViewOnceMedia(content) {
  const visited = new Set()

  function search(node, insideViewOnce = false, depth = 0) {
    if (!node || typeof node !== 'object' || depth > 15) return null
    if (visited.has(node)) return null
    visited.add(node)

    const wrappers = [
      'viewOnceMessage',
      'viewOnceMessageV2',
      'viewOnceMessageV2Extension'
    ]

    for (const wrapper of wrappers) {
      if (node[wrapper]?.message) {
        const result = search(node[wrapper].message, true, depth + 1)
        if (result) return result
      }
    }

    if (node.ephemeralMessage?.message) {
      const result = search(node.ephemeralMessage.message, insideViewOnce, depth + 1)
      if (result) return result
    }

    if (node.documentWithCaptionMessage?.message) {
      const result = search(
        node.documentWithCaptionMessage.message,
        insideViewOnce,
        depth + 1
      )
      if (result) return result
    }

    for (const type of [
      'imageMessage',
      'videoMessage',
      'audioMessage',
      'documentMessage'
    ]) {
      const media = node[type]
      if (
        media &&
        typeof media === 'object' &&
        (insideViewOnce || media.viewOnce === true)
      ) {
        console.log('🔐 VIEW ONCE MEDIA DETECTED:', type)
        return { type, media }
      }
    }

    for (const [key, value] of Object.entries(node)) {
      if (key === 'message' && value && typeof value === 'object') {
        const result = search(value, insideViewOnce, depth + 1)
        if (result) return result
      }
    }

    return null
  }

  return search(content)
}

function getQuotedContext(message) {
  // Search both wrapped and unwrapped message layers. Baileys can place
  // contextInfo on an outer wrapper depending on the message type/version.
  const queue = [message?.message || {}]
  const seen = new Set()
  const contextTypes = [
    'extendedTextMessage', 'imageMessage', 'videoMessage',
    'audioMessage', 'documentMessage', 'stickerMessage'
  ]

  while (queue.length) {
    const node = queue.shift()
    if (!node || typeof node !== 'object' || seen.has(node)) continue
    seen.add(node)

    for (const type of contextTypes) {
      const context = node[type]?.contextInfo
      if (context?.stanzaId || context?.quotedMessage) return context
    }

    for (const value of Object.values(node)) {
      if (value && typeof value === 'object') {
        if (value.message && typeof value.message === 'object') queue.push(value.message)
        else queue.push(value)
      }
    }
  }
  return null
}

function buildVvDebugReport(sock, message) {
  const context = getQuotedContext(message)
  const quoted = context?.quotedMessage || null
  const quotedKey = getQuotedKey(sock, message, context)
  const cached = quotedKey ? getCachedMessage(quotedKey) : null
  const found = quoted ? findViewOnceMedia(quoted) : null
  const lines = [
    '🔎 VV DEBUG REPORT',
    `Reply context: ${context ? 'FOUND' : 'NOT FOUND'}`,
    `Quoted stanza ID: ${context?.stanzaId || 'missing'}`,
    `Quoted payload: ${quoted ? 'present' : 'missing'}`,
    `Message cache: ${cached ? 'FOUND' : 'NOT FOUND'}`,
    `Quoted wrapper detected: ${quoted ? (hasViewOnceWrapper(quoted) ? 'yes' : 'no') : 'n/a'}`,
    `Quoted media structure: ${found?.type || 'not identified'}`,
    '',
    'This report checks message structure only; it does not extract restricted View Once media.'
  ]
  return lines.join('\n')
}

function normalizeJidLocal(jid) {
  if (!jid) return ''
  return String(jid).replace(/:\d+@/, '@').split('@')[0] + '@' + String(jid).split('@')[1]
}

function getQuotedKey(sock, message, context) {
  if (!context?.stanzaId || !context?.quotedMessage) return null

  const participant = context.participant || ''
  const selfIds = [sock?.user?.id, sock?.user?.lid]
    .filter(Boolean)
    .map(id => normalizeJidLocal(id))

  const participantNorm = participant ? normalizeJidLocal(participant) : ''

  const key = {
    remoteJid: String(message.key?.remoteJid || ''),
    id: String(context.stanzaId),
    fromMe: Boolean(participantNorm && selfIds.includes(participantNorm))
  }
  if (participant) key.participant = participant
  return key
}

async function downloadViewOnceBuffer(sock, key, quoted, media, type) {
  // Try to refresh media keys via updateMediaMessage when possible
  let messageForDownload = quoted
  if (key && typeof sock.updateMediaMessage === 'function') {
    try {
      const refreshed = await sock.updateMediaMessage({
        key,
        message: quoted,
        messageTimestamp: Date.now()
      })
      if (refreshed?.message) {
        messageForDownload = refreshed.message
        console.log('🔄 Media message refreshed via updateMediaMessage')
      }
    } catch (err) {
      console.log('⚠️ updateMediaMessage skipped:', err?.message || err)
    }
  }

  // Prefer full downloadMediaMessage when key is available
  if (key && typeof downloadMediaMessage === 'function') {
    try {
      const buffer = await downloadMediaMessage(
        {
          key,
          message: messageForDownload,
          messageTimestamp: Date.now()
        },
        'buffer',
        {},
        { reuploadRequest: sock.updateMediaMessage }
      )
      if (Buffer.isBuffer(buffer) && buffer.length) return buffer
    } catch (err) {
      console.log('⚠️ downloadMediaMessage failed, falling back:', err?.message || err)
    }
  }

  // Resolve media object again from (possibly refreshed) message
  const foundAgain = findViewOnceMedia(messageForDownload)
  const mediaToUse = foundAgain?.media || media
  const typeToUse = foundAgain?.type || type

  if (!mediaHasDownloadKeys(mediaToUse)) {
    throw new Error('No valid media URL or directPath present in message')
  }

  // Fallback: stream download from media object
  const mediaType = typeToUse.replace('Message', '').toLowerCase()
  const stream = await downloadContentFromMessage(mediaToUse, mediaType)
  const chunks = []
  for await (const chunk of stream) chunks.push(chunk)
  return Buffer.concat(chunks)
}

function mediaHasDownloadKeys(media) {
  if (!media || typeof media !== 'object') return false
  return Boolean(
    media.url ||
    media.directPath ||
    media.mediaKey ||
    media.fileEncSha256 ||
    media.fileSha256
  )
}

async function recoverQuotedViewOnce(sock, message) {
  const context = getQuotedContext(message)
  const quotedStub = context?.quotedMessage

  if (!quotedStub) {
    return {
      error: `View Once photo/video/audio/document par reply karke ${PREFIX}vv ya ${PREFIX}vv2 bhejein.`
    }
  }

  // Build key from reply context
  const key = getQuotedKey(sock, message, context)

  // Already recovered recently?
  const recoveredCached = key && getCachedRecoveredMedia(key)
  if (recoveredCached) return recoveredCached

  // CRITICAL FIX:
  // WhatsApp's quotedMessage for view-once is often a stub without url/directPath.
  // Prefer the FULL original message from our in-memory cache (saved on first arrival).
  let fullQuoted = quotedStub
  let sourceLabel = 'quoted-stub'

  if (key) {
    const cachedMsg = getCachedMessage(key)
    if (cachedMsg?.message) {
      fullQuoted = cachedMsg.message
      sourceLabel = 'message-cache'
      console.log('📦 Using FULL message from cache for view-once:', key.id)
    } else {
      // Also try lookup by stanzaId alone (LID / JID mismatch)
      const byId = [...messageCache.values()].find(
        m => m?.key?.id === key.id && m?.message
      )
      if (byId?.message) {
        fullQuoted = byId.message
        sourceLabel = 'message-cache-by-id'
        console.log('📦 Using FULL message from cache (id fallback):', key.id)
      }
    }
  }

  if (!hasViewOnceWrapper(fullQuoted) && !findViewOnceMedia(fullQuoted)) {
    // Last chance: maybe only the stub has the wrapper flag
    if (!hasViewOnceWrapper(quotedStub) && !findViewOnceMedia(quotedStub)) {
      return { error: '❌ Quoted message View Once media nahi hai.' }
    }
  }

  let found = findViewOnceMedia(fullQuoted)
  if (!found) found = findViewOnceMedia(quotedStub)

  if (!found) {
    return {
      error:
        '❌ Is View Once message mein supported media nahi mila (stickers/text support nahi).'
    }
  }

  let { type, media } = found

  // If cache media also lacks download keys, try the stub media (unlikely to help)
  if (!mediaHasDownloadKeys(media)) {
    const stubFound = findViewOnceMedia(quotedStub)
    if (stubFound && mediaHasDownloadKeys(stubFound.media)) {
      type = stubFound.type
      media = stubFound.media
      fullQuoted = quotedStub
      sourceLabel = 'quoted-stub-with-keys'
    }
  }

  if (!mediaHasDownloadKeys(media)) {
    console.error('❌ No media download keys. Source:', sourceLabel, {
      hasUrl: !!media?.url,
      hasDirectPath: !!media?.directPath,
      hasMediaKey: !!media?.mediaKey,
      keys: media ? Object.keys(media) : []
    })
    return {
      error:
        '❌ View Once media keys missing hain. Bot ko message aate hi pehle receive hona chahiye (phone pe open karne se pehle). Dobara fresh View Once bhejwa kar turant .vv try karein.'
    }
  }

  try {
    console.log('🔐 MANUAL VIEW ONCE DOWNLOAD:', type, '| source:', sourceLabel)
    const buffer = await downloadViewOnceBuffer(
      sock,
      key,
      fullQuoted,
      media,
      type
    )

    if (!Buffer.isBuffer(buffer) || !buffer.length) {
      return { error: '❌ WhatsApp ne View Once media data return nahi kiya.' }
    }

    const result = { type, media, buffer }
    if (key) rememberRecoveredMedia(key, result)
    return result
  } catch (error) {
    const detail = String(error?.message || error || 'unknown').slice(0, 160)
    console.error('❌ MANUAL VIEW ONCE FAILED:', d
