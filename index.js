import qrcode from 'qrcode-terminal'
import makeWASocket, {
  DisconnectReason,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  Browsers
} from '@qadeer-xtech/stablebail'
import pino from 'pino'
import fs from 'node:fs'
import path from 'node:path'

const PREFIX = process.env.PREFIX || '.'
const AUTH_DIR = process.env.AUTH_DIR || './auth_info'
const DATA_DIR = './data'
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json')

const messageCache = new Map()
const savedStatusKeys = new Set()
const activePresenceChats = new Set()
const contactNames = new Map()
fs.mkdirSync(DATA_DIR, { recursive: true })

// ==========================================
// HARD LOCK SETTINGS (ALWAYS ON)
// ==========================================
export let settings = {
  autoStatusView: true,
  saveViewedStatusToSelf: true,
  autoStatusLike: true,
  antiDelete: true,
  antiDeleteMode: 'all',
  alwaysOnline: true,
  autoViewOnce: true
}

try {
  if (fs.existsSync(SETTINGS_FILE)) {
    const saved = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'))
    settings = { ...settings, ...saved }
  }
} catch (error) { console.error('Settings error:', error.message) }

// OVERRIDE EVERYTHING (Force ON)
settings.autoStatusView = true
settings.saveViewedStatusToSelf = true
settings.autoStatusLike = true
settings.antiDelete = true
settings.antiDeleteMode = 'all'
settings.alwaysOnline = true
settings.autoViewOnce = true

export const saveSettings = () => fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2))
saveSettings()

const logger = pino({ level: process.env.LOG_LEVEL || 'silent' })
let onlineHeartbeat = null

// ==========================================
// UTILITIES
// ==========================================
export function unwrapMessage(message) {
  let current = message
  while (current) {
    if (current.ephemeralMessage?.message) current = current.ephemeralMessage.message
    else if (current.viewOnceMessage?.message) current = current.viewOnceMessage.message
    else if (current.viewOnceMessageV2?.message) current = current.viewOnceMessageV2.message
    else if (current.viewOnceMessageV2Extension?.message) current = current.viewOnceMessageV2Extension.message
    else break
  }
  return current
}

export function getText(message) {
  const m = unwrapMessage(message.message || {})
  return (m.conversation || m.extendedTextMessage?.text || m.imageMessage?.caption || m.videoMessage?.caption || '').trim()
}

export function cacheMessage(message) {
  if (!message?.key?.id || !message.message) return
  messageCache.set(`${message.key.remoteJid}:${message.key.id}`, message)
  if (messageCache.size > 1000) messageCache.delete(messageCache.keys().next().value)
}

export function getCachedMessage(key) {
  return messageCache.get(`${key.remoteJid}:${key.id}`) || [...messageCache.values()].find(c => c?.key?.id === key.id)
}

export function getSelfJid(sock) {
  const raw = sock.user?.id || ''
  return raw ? `${raw.split(':')[0]}@s.whatsapp.net` : null
}

export async function sendToSelf(sock, content, quotedMessage = null, senderJid = null) {
  const jid = getSelfJid(sock)
  if (jid) {
    const defaultThumb = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64')
    if (content.image && !content.jpegThumbnail) content.jpegThumbnail = defaultThumb
    if (content.video && !content.jpegThumbnail) content.jpegThumbnail = defaultThumb

    if (senderJid) {
      content.mentions = [senderJid]
      if (!content.contextInfo) {
        content.contextInfo = { participant: senderJid, mentionedJid: [senderJid] }
      }
    }
    
    await sock.sendMessage(jid, content, quotedMessage ? { quoted: quotedMessage } : {})
  }
}

// ==========================================
// PLUGIN LOADER
// ==========================================
const plugins = []
async function loadPlugins() {
  const pluginDir = path.join(process.cwd(), 'plugins')
  if (!fs.existsSync(pluginDir)) fs.mkdirSync(pluginDir)
  
  const files = fs.readdirSync(pluginDir).filter(f => f.endsWith('.js'))
  for (const file of files) {
    try {
      const module = await import(`./plugins/${file}`)
      if (module.default) {
        plugins.push(module.default)
        console.log(`🔌 Plugin loaded: ${file}`)
      }
    } catch (e) {
      console.error(`❌ Failed to load plugin ${file}:`, e.message)
    }
  }
}

// ==========================================
// CONNECT BOT
// ==========================================
async function connect() {
  await loadPlugins()
  
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR)
  const { version, isLatest } = await fetchLatestBaileysVersion()
  console.log('🌐 WhatsApp Web version:', version.join('.'), '| Latest:', isLatest)

  const getBrowser = (registered) =>
    registered ? Browsers.androidPhone('Chrome') : Browsers.macOS('Safari')

  const store = {
    bind: (ev) => {
      ev.on('messages.upsert', ({ messages }) => {
        for (const msg of messages) {
          if (msg.key?.id && msg.message) {
            messageCache.set(`${msg.key.remoteJid}:${msg.key.id}`, msg)
          }
        }
      })
    }
  }

  const sock = makeWASocket({
    auth: state,
    version,
    logger,
    printQRInTerminal: false,
    markOnlineOnConnect: false,
    syncFullHistory: true, // <-- Bio ke liye TRUE kiya
    generateHighQualityLinkPreview: false,
    browser: getBrowser(state.creds.registered),
       getMessage: async (key) => {
      // Pehle local cache mein dhoondo
      const cached = messageCache.get(`${key.remoteJid}:${key.id}`) || [...messageCache.values()].find(c => c?.key?.id === key?.id)
      if (cached?.message) return cached.message
      
      // Agar status hai aur cache mein nahi mila, toh undefined return karo
      // taaki WhatsApp se retry ho
      if (key.remoteJid === 'status@broadcast') {
        return undefined
      }
      
      return null
    }

  sock.ev.on('creds.update', saveCreds)
  
  // Contacts aur Bio sync karne ke liye
  sock.ev.on('contacts.upsert', contacts => {
    contacts.forEach(c => {
      if (c.id && c.name) contactNames.set(c.id, c.name)
      if (c.id && c.status) contactNames.set(`status_${c.id}`, c.status)
    })
  })
  sock.ev.on('contacts.update', contacts => {
    contacts.forEach(c => {
      if (c.id && c.name) contactNames.set(c.id, c.name)
      if (c.id && c.status) contactNames.set(`status_${c.id}`, c.status)
    })
  })
  
  // Messaging History se Bio nikalne ke liye
  sock.ev.on('messaging-history.set', ({ contacts }) => {
    if (contacts) {
      contacts.forEach(c => {
        if (c.id && c.name) contactNames.set(c.id, c.name)
        if (c.id && c.status) contactNames.set(`status_${c.id}`, c.status)
      })
    }
  })

  sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
    if (qr && !state.creds.registered) {
      console.log('\n📱 SCAN THIS QR WITH WHATSAPP BUSINESS:\n')
      qrcode.generate(qr, { small: true })
      console.log('\nWhatsApp Business → Linked Devices → Link a Device\n')
    }

    if (connection === 'open') {
      console.log('✅ PROFESSOR BOT CONNECTED')
      
      for (const plugin of plugins) {
        if (plugin.onConnect) {
          await plugin.onConnect(sock, { settings, sendToSelf, contactNames }).catch(e => console.log('Menu error:', e.message))
        }
      }

      if (onlineHeartbeat) clearInterval(onlineHeartbeat)
      onlineHeartbeat = setInterval(() => {
        if (settings.alwaysOnline) sock.sendPresenceUpdate('available').catch(() => {})
      }, 25000)
      
      if (settings.alwaysOnline) sock.sendPresenceUpdate('available').catch(() => {})
    }

    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode
      if (code === DisconnectReason.loggedOut) return console.log('❌ Logged out.')
      setTimeout(() => connect().catch(e => console.error(e)), 5000)
    }
  })

  sock.ev.on('messages.upsert', async ({ messages = [], type }) => {
    for (const message of messages) {
      if (!message || !message.message) continue
      const chat = message.key?.remoteJid

      // STATUS BROADCAST
      if (chat === 'status@broadcast') {
        const participant = message.key?.participantAlt || message.key?.participant || ''
        const statusId = `${participant}:${message.key?.id || ''}`
        if (message.key?.fromMe || !message.key?.id || savedStatusKeys.has(statusId)) continue
        savedStatusKeys.add(statusId)
        if (savedStatusKeys.size > 500) savedStatusKeys.delete(savedStatusKeys.values().next().value)
        
        for (const plugin of plugins) {
          if (plugin.onStatus) await plugin.onStatus(sock, message, { settings, sendToSelf, contactNames })
        }
        continue
      }

      // DELETE EVENT
      const unwrapped = unwrapMessage(message.message)
      if (unwrapped?.protocolMessage?.type === 0) {
        for (const plugin of plugins) {
          if (plugin.onDelete) await plugin.onDelete(sock, unwrapped.protocolMessage, { settings, sendToSelf, getCachedMessage, contactNames })
        }
        continue
      }

      cacheMessage(message)

      // INCOMING MEDIA (Auto VV)
      if (!message.key?.fromMe) {
        for (const plugin of plugins) {
          if (plugin.onMedia) await plugin.onMedia(sock, message, { settings, sendToSelf, contactNames })
        }
      }

      // COMMANDS (Sirf apne bheje messages par)
      if (!['notify', 'append'].includes(type) || !message.key.fromMe) continue
      
      let text = getText(message)
      if (!text.startsWith(PREFIX)) continue

      const [command, ...args] = text.slice(PREFIX.length).trim().split(/\s+/)
      const cmd = (command || '').toLowerCase()

      for (const plugin of plugins) {
        if (plugin.commands && plugin.commands[cmd]) {
          await plugin.commands[cmd](sock, message, args, { settings, saveSettings, sendToSelf, contactNames, chat })
          break
        }
      }
    }
  })
}

connect().catch(error => {
  console.error('Fatal startup error:', error)
  process.exitCode = 1
})
