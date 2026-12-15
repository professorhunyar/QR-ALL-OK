
async function sendStatusToSelf(
  sock,
  msg,
  utils,
  participant,
  senderName,
  senderNumber
) {
  try {
    const selfJid = sock.user.id.replace(/:\d+/, '');

    const body = unwrapMessage(msg.message);
    const type = getContentType(body);

    const original =
      body.imageMessage ||
      body.videoMessage ||
      {};

    const statusCaption = original.caption || '';

    const header =
      `📲 Status from ${senderName} (@${senderNumber})`;

    const caption = statusCaption
      ? `${header}\n\n${statusCaption}`
      : header;

    // Download media
    if (type === 'imageMessage' || type === 'videoMessage') {
      const mediaType =
        type === 'imageMessage' ? 'image' : 'video';

      let buffer;

      try {
        const stream = await downloadContentFromMessage(
          body[type],
          mediaType
        );

        const chunks = [];
        for await (const chunk of stream) {
          chunks.push(chunk);
        }

        buffer = Buffer.concat(chunks);
      } catch (e) {
        console.log('Media download failed:', e.message);
      }

      if (!buffer?.length) {
        buffer = await downloadMediaMessage(
          {
            key: {
              ...msg.key,
              remoteJid: 'status@broadcast',
              participant,
              fromMe: false
            },
            message: msg.message
          },
          'buffer',
          {},
          { reuploadRequest: sock.updateMediaMessage }
        );
      }

      const content = type === 'imageMessage'
        ? {
            image: buffer,
            mimetype: original.mimetype || 'image/jpeg',
            caption
          }
        : {
            video: buffer,
            mimetype: original.mimetype || 'video/mp4',
            caption
          };

      // Send as one quoted message to Yourself
      await sock.sendMessage(
        selfJid,
        content,
        { quoted: msg }
      );

      console.log('✅ Status sent with caption:', senderNumber);
      return;
    }

    // Text status
    if (
      type === 'conversation' ||
      type === 'extendedTextMessage'
    ) {
      const text =
        body.conversation ||
        body.extendedTextMessage?.text ||
        '';

      await sock.sendMessage(
        selfJid,
        {
          text: `${header}\n\n${text}`
        },
        { quoted: msg }
      );
    }

  } catch (error) {
    console.log('❌ Status Save Error:', error.message);
  }
}
