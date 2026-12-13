import http from 'node:http'
import qrcode from 'qrcode-terminal'
import makeWASocket, {
  DisconnectReason,
  useMultiFileAuthState,
  downloadContentFromMessage,
  getContentType,
  fetchLatestBaileysVersion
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
// CORE UTILITIES (Plugins inko use karenge)
// ==========================================
export let settings = {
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
    settings = { ...settings, ...JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) }
  }
} catch (error) { console.error('Settings error:', error.message) }

export const saveSettings = () => fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2))
saveSettings()

const logger = pino({ level: process.env.LOG_LEVEL || 'silent' })
let onlineHeartbeat = null
let presenceHeartbeat = null

// Ye variable server crash hone se bachayega
let qrServerStarted = false 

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

export async function sendToSelf(sock, content, quotedMessage = null) {
  const jid = getSelfJid(sock)
  if (jid) await sock.sendMessage(jid, content, quotedMessage ? { quoted: quotedMessage } : {})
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
  await loadPlugins() // Load all plugins first
  
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR)
  const { version, isLatest } = await fetchLatestBaileysVersion()
  console.log('🌐 WhatsApp Web version:', version.join('.'), '| Latest:', isLatest)

  const sock = makeWASocket({
    auth: state,
    version,
    logger,
    printQRInTerminal: false,
    markOnlineOnConnect: false,
    syncFullHistory: false,
    generateHighQualityLinkPreview: false
  })

  sock.ev.on('creds.update', saveCreds)
  sock.ev.on('contacts.upsert', contacts => contacts.forEach(c => c.name && contactNames.set(c.id, c.name)))
  sock.ev.on('contacts.update', contacts => contacts.forEach(c => c.name && contactNames.set(c.id, c.name)))

  sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
    if (qr && !state.creds.registered) {
      // --- BROWSER KE LIYE SAFAI SE QR CODE ---
      const server = http.createServer((req, res) => {
        res.writeHead(200, { 'Content-Type': 'text/html' })
        res.end(`
          <!DOCTYPE html>
          <html>
          <head>
            <title>WhatsApp Bot QR</title>
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
          </head>
          <body style="display:flex; flex-direction:column; justify-content:center; align-items:center; height:100vh; background:#111; color:white; font-family:sans-serif; margin:0;">
            <h2>Scan QR Code</h2>
            <div id="qr" style="background:white; padding:15px; border-radius:10px;"></div>
            <p style="color:#aaa; font-size:14px;">WhatsApp → Linked Devices → Link a Device</p>
            <script src="https://cdn.jsdelivr.net/npm/qrcodejs@1.0.0/qrcode.min.js"></script>
            <script>
              new QRCode(document.getElementById("qr"), {
                text: "${qr}",
                width: 256,
                height: 256
              });
            </script>
          </body>
          </html>
        `)
      })
      
      if (!qrServerStarted) {
        qrServerStarted = true
        server.listen(3000, () => {
          console.log('\n======================================')
          console.log('📱 QR CODE READY!')
          console.log('Browser mein is link ko kholo (ya IP:3000):')
          console.log('👉 http://localhost:3000')
          console.log('======================================\n')
        })
      }
      // --- END ---
    }

    if (connection === 'open') {
      console.log('✅ PROFESSOR BOT CONNECTED')
      if (onlineHeartbeat) clearInterval(onlineHeartbeat)
      onlineHeartbeat = setInterval(() => settings.alwaysOnline && sock.sendPresenceUpdate('available').catch(() => {}), 25000)
      if (presenceHeartbeat) clearInterval(presenceHeartbeat)
      presenceHeartbeat = setInterval(() => {
        const presence = settings.autoTyping ? 'composing' : settings.autoRecording ? 'recording' : null
        if (presence) for (const jid of activePresenceChats) sock.sendPresenceUpdate(presence, jid).catch(() => {})
      }, 20000)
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

      // Status Broadcast
      if (chat === 'status@broadcast') {
        const participant = message.key?.participantAlt || message.key?.participant || ''
        const statusId = `${participant}:${message.key?.id || ''}`
        if (message.key?.fromMe || !message.key?.id || savedStatusKeys.has(statusId)) continue
        savedStatusKeys.add(statusId)
        if (savedStatusKeys.size > 500) savedStatusKeys.delete(savedStatusKeys.values().next().value)
        
        // Notify Plugins about status
        for (const plugin of plugins) {
          if (plugin.onStatus) await plugin.onStatus(sock, message, { settings, sendToSelf, contactNames })
        }
        continue
      }

      // Revoke / Delete Event
      const unwrapped = unwrapMessage(message.message)
      if (unwrapped?.protocolMessage?.type === 0) {
        for (const plugin of plugins) {
          if (plugin.onDelete) await plugin.onDelete(sock, unwrapped.protocolMessage, { settings, sendToSelf, getCachedMessage })
        }
        continue
      }

      cacheMessage(message)

      // Notify Plugins about incoming media (Auto VV)
      if (!message.key?.fromMe) {
        for (const plugin of plugins) {
          if (plugin.onMedia) await plugin.onMedia(sock, message, { settings, sendToSelf })
        }
      }

      // Presence
      if (type === 'notify' && !message.key.fromMe && chat) {
        activePresenceChats.add(chat)
        const presence = settings.autoTyping ? 'composing' : settings.autoRecording ? 'recording' : null
        if (presence) sock.sendPresenceUpdate(presence, chat).catch(() => {})
      }

      // Command Handling
      if (!['notify', 'append'].includes(type) || !message.key.fromMe) continue
      
      let text = getText(message)
      if (!text.startsWith(PREFIX)) {
        const stickerHash = message.message?.stickerMessage?.fileSha256 ? Buffer.from(message.message.stickerMessage.fileSha256).toString('base64') : null
        // Sticker commands can be handled via plugin if needed, skipping for now
        if (!text) continue
      }

      if (text.startsWith(PREFIX)) {
        const [command, ...args] = text.slice(PREFIX.length).trim().split(/\s+/)
        const cmd = (command || '').toLowerCase()

        // Find command in plugins
        for (const plugin of plugins) {
          if (plugin.commands && plugin.commands[cmd]) {
            await plugin.commands[cmd](sock, message, args, { settings, saveSettings, sendToSelf, contactNames, chat })
            break
          }
        }
      }
    }
  })
}

connect().catch(error => {
  console.error('Fatal startup error:', error)
  process.exitCode = 1
})
