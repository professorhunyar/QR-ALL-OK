  onDelete: async (sock, protocolMsg, utils) => {
    if (!utils.settings.antiDelete) return
    
    const key = protocolMsg.key
    if (!key?.id || !key.remoteJid) return

    // Check karo ke kya ye koi Status delete hua hai?
    if (global.statusKeyCache && global.statusKeyCache.has(key.id)) {
      const deletedStatusKey = global.statusKeyCache.get(key.id)
      
      let participant = deletedStatusKey.participant || deletedStatusKey.remoteJid
      let senderName = participant.split('@')[0]
      
      // Contact list se naam dhundo
      if (utils.contactNames && typeof utils.contactNames.get === 'function') {
        const savedName = utils.contactNames.get(participant) || utils.contactNames.get(`${participant.split('@')[0]}@s.whatsapp.net`)
        if (savedName) senderName = savedName
      }

      const label = `🚨 *STATUS DELETED*\nIsne lagaya tha: ${senderName}`
      
      // Status ko quoted reply ki tarah bhejo taaki click karne par status khule
      await utils.sendToSelf(sock, { text: `${label}\n\n_Yeh status abhi delete kar diya gaya hai. Neeche quoted message par click karke dekhein._` }, { quoted: { key: deletedStatusKey, message: { conversation: 'Deleted Status' } } })
      
      console.log('✅ Deleted Status Recovered')
      global.statusKeyCache.delete(key.id)
      return
    }

    // ... (Baaki normal delete ka code waisa hi rahega)
