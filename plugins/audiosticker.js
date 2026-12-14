const { downloadMediaMessage, prepareWAMessageMedia, normalizeMessageContent } = require('@whiskeysockets/baileys');
const { proto } = require('@whiskeysockets/baileys/WAProto');
const ffmpegInstaller = require('@ffmpeg-installer/ffmpeg');
const { execFile } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const os = require('node:os');
const fs = require('node:fs/promises');
const path = require('node:path');
const { cmd } = require('../command');
const config = require('../config');

const FFMPEG_BIN = (ffmpegInstaller && ffmpegInstaller.path) || 'ffmpeg';

if (!globalThis.asSessions) globalThis.asSessions = new Map();
const asSessions = globalThis.asSessions;
const AS_MAX = 25, AS_SESS = 60, AS_VID_SEC = 25, AS_MAX_BYTES = 110 * 1024;

function asRun(args) {
  return new Promise((res, rej) => {
    execFile(FFMPEG_BIN, args, (err, stdout, stderr) => {
      if (err) { err.stderr = stderr; return rej(err); }
      res({ stdout, stderr });
    });
  });
}

async function asRunFallback(primaryArgs, fallbackArgs) {
  try { return await asRun(primaryArgs); }
  catch (e) { if (!fallbackArgs) throw e; return await asRun(fallbackArgs); }
}

function asPatch(p) {
  const M = p && p.Message;
  if (!M || M.asPatched) return;
  const Writer = p && p.Writer;

  if (M.StickerMessage && typeof M.StickerMessage.encode === 'function') {
    const enc = M.StickerMessage.encode;
    M.StickerMessage.encode = function (msg, w) {
      const audio = msg && msg.audioMessage;
      if (audio && Object.prototype.hasOwnProperty.call(msg, 'audioMessage')) delete msg.audioMessage;
      const writer = (w && typeof w.uint32 === 'function') ? w : (Writer && typeof Writer.create === 'function' ? Writer.create() : null);
      if (!writer) {
        if (audio) msg.audioMessage = audio;
        return enc.call(this, msg, w);
      }
      const out = enc.call(this, msg, writer);
      if (audio && M.AudioMessage && typeof M.AudioMessage.encode === 'function') {
        msg.audioMessage = audio;
        M.AudioMessage.encode(audio, writer.uint32(210).fork()).ldelim();
      }
      return w && typeof w.uint32 === 'function' ? out : writer.finish();
    };
    if (typeof M.StickerMessage.fromObject === 'function') {
      const fromObj = M.StickerMessage.fromObject;
      M.StickerMessage.fromObject = function (o) {
        const msg = fromObj.call(this, o);
        if (o && o.audioMessage) msg.audioMessage = M.AudioMessage && M.AudioMessage.fromObject ? M.AudioMessage.fromObject(o.audioMessage) : o.audioMessage;
        return msg;
      };
    }
  }

  if (typeof M.encode === 'function') {
    const encMsg = M.encode;
    M.encode = function (msg, w) {
      const asm = msg && msg.audioStickerMessage;
      if (asm) {
        if (Object.prototype.hasOwnProperty.call(msg, 'stickerMessage')) delete msg.stickerMessage;
        if (Object.prototype.hasOwnProperty.call(msg, 'audioStickerMessage')) delete msg.audioStickerMessage;
      }
      const writer = (w && typeof w.uint32 === 'function') ? w : (Writer && typeof Writer.create === 'function' ? Writer.create() : null);
      if (!writer) {
        if (asm) {
          msg.audioStickerMessage = asm;
          if (asm.message && asm.message.stickerMessage) msg.stickerMessage = asm.message.stickerMessage;
        }
        return encMsg.call(this, msg, w);
      }
      const out = encMsg.call(this, msg, writer);
      if (asm && M.FutureProofMessage && typeof M.FutureProofMessage.encode === 'function') {
        msg.audioStickerMessage = asm;
        M.FutureProofMessage.encode(asm, writer.uint32(1074).fork()).ldelim();
      }
      return w && typeof w.uint32 === 'function' ? out : writer.finish();
    };
  }

  if (typeof M.fromObject === 'function') {
    const fromObj = M.fromObject;
    M.fromObject = function (o) {
      const msg = fromObj.call(this, o);
      if (o && o.audioStickerMessage) {
        const inner = o.audioStickerMessage.message || o.audioStickerMessage;
        if (inner && inner.stickerMessage && o.audioStickerMessage.message && o.audioStickerMessage.message.stickerMessage && o.audioStickerMessage.message.stickerMessage.audioMessage) {
          inner.stickerMessage.audioMessage = o.audioStickerMessage.message.stickerMessage.audioMessage;
        }
        msg.audioStickerMessage = { message: inner };
        delete msg.stickerMessage;
        if (inner) Object.setPrototypeOf(msg, inner);
      }
      return msg;
    };
  }
  M.asPatched = true;
}

function asPatched() { try { if (proto) asPatch(proto); } catch {} }
function asClear(key) { const ex = asSessions.get(key); if (ex && ex.timer) clearTimeout(ex.timer); asSessions.delete(key); }

function asExifData(pack, author) {
  const json = { 'sticker-pack-id': 'com.silenttech.audiosticker', 'sticker-pack-name': String(pack || ''), 'sticker-pack-publisher': String(author || ''), emojis: ['🔊'] };
  const head = Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]);
  const jb = Buffer.from(JSON.stringify(json), 'utf-8');
  const exif = Buffer.concat([head, jb]);
  if (exif.length >= 18) exif.writeUIntLE(jb.length, 14, 4);
  return exif;
}

function asBuildVp8x(anim) {
  const v = Buffer.alloc(18);
  v.write('VP8X', 0, 4, 'ascii');
  v.writeUInt32LE(10, 4);
  v[8] = anim ? 0x1a : 0x18;
  v.writeUIntLE(511, 12, 3);
  v.writeUIntLE(511, 15, 3);
  return v;
}

function asAddExif(webp, exif) {
  if (!Buffer.isBuffer(webp) || webp.length < 16 || webp.toString('ascii', 0, 4) !== 'RIFF' || webp.toString('ascii', 8, 12) !== 'WEBP') return webp;
  if (!Buffer.isBuffer(exif) || !exif.length) return webp;

  const chunks = [];
  let off = 12, hasVp8x = false, anim = false;
  while (off + 8 <= webp.length) {
    const id = webp.toString('ascii', off, off + 4);
    const size = webp.readUInt32LE(off + 4);
    const end = Math.min(webp.length, off + 8 + size + (size % 2));
    if (end <= off + 8) break;
    if (id === 'VP8X') hasVp8x = true;
    if (id === 'ANIM' || id === 'ANMF') anim = true;
    if (id !== 'EXIF') chunks.push(webp.subarray(off, end));
    off = end;
  }

  if (!hasVp8x) {
    chunks.unshift(asBuildVp8x(anim));
  } else {
    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i];
      if (Buffer.isBuffer(c) && c.length >= 8 && c.toString('ascii', 0, 4) === 'VP8X') {
        const fixed = asBuildVp8x(anim);
        if (c.length >= 9) fixed[8] = c[8] | 0x08 | (anim ? 0x02 : 0x00);
        if (c.length >= 15) fixed.writeUIntLE(c.readUIntLE(12, 3), 12, 3);
        if (c.length >= 18) fixed.writeUIntLE(c.readUIntLE(15, 3), 15, 3);
        chunks[i] = fixed;
        break;
      }
    }
  }

  const pad = exif.length % 2 === 1 ? Buffer.from([0x00]) : Buffer.alloc(0);
  const h = Buffer.alloc(8);
  h.write('EXIF', 0, 4, 'ascii');
  h.writeUInt32LE(exif.length, 4);
  const body = Buffer.concat([...chunks, h, exif, pad]);
  const out = Buffer.alloc(12);
  out.write('RIFF', 0, 4, 'ascii');
  out.writeUInt32LE(body.length + 4, 4);
  out.write('WEBP', 8, 4, 'ascii');
  return Buffer.concat([out, body]);
}

function asIsAnim(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) return false;
  if (buf.toString('ascii', 12, 16) === 'VP8X' && (buf[20] & 0x02) !== 0) return true;
  return buf.includes(Buffer.from('ANIM')) || buf.includes(Buffer.from('ANMF'));
}

async function asVideoWebp(buf) {
  const id = randomBytes(6).toString('hex'), inp = path.join(os.tmpdir(), 'as_vid_' + id + '.mp4'), outp = path.join(os.tmpdir(), 'as_out_' + id + '.webp');
  const tryOnce = async (fps, qv) => {
    const vf = 'fps=' + fps + ',scale=512:512:force_original_aspect_ratio=increase,crop=512:512,format=rgba,setsar=1';
    await asRunFallback(
      ['-y', '-i', inp, '-t', String(AS_VID_SEC), '-vf', vf, '-c:v', 'libwebp', '-lossless', '0', '-compression_level', '1', '-q:v', String(qv), '-loop', '0', '-preset', 'default', '-an', '-vsync', '0', outp],
      ['-y', '-i', inp, '-t', String(AS_VID_SEC), '-vf', vf, '-c:v', 'webp', '-q:v', String(qv), '-loop', '0', '-an', outp]
    );
    return await fs.readFile(outp);
  };
  try {
    await fs.writeFile(inp, buf);
    let webp = null;
    for (const [fps, qv] of [[5, 35], [5, 22], [4, 15]]) {
      webp = await tryOnce(fps, qv);
      if (webp && webp.length > 0 && webp.length <= AS_MAX_BYTES && asIsAnim(webp)) break;
    }
    if (!webp || !webp.length) throw new Error('video conversion failed');
    return webp;
  } finally { await fs.unlink(inp).catch(() => {}); await fs.unlink(outp).catch(() => {}); }
}

async function asImageWebp(buf) {
  const id = randomBytes(6).toString('hex'), inp = path.join(os.tmpdir(), 'as_img_' + id + '.jpg'), outp = path.join(os.tmpdir(), 'as_img_out_' + id + '.webp');
  const vf = 'scale=512:512:force_original_aspect_ratio=increase,crop=512:512,format=rgba,setsar=1';
  try {
    await fs.writeFile(inp, buf);
    await asRunFallback(
      ['-y', '-i', inp, '-vf', vf, '-c:v', 'libwebp', '-lossless', '0', '-q:v', '50', '-compression_level', '2', '-an', outp],
      ['-y', '-i', inp, '-vf', vf, '-c:v', 'webp', '-q:v', '50', '-an', outp]
    );
    const out = await fs.readFile(outp);
    if (!out || !out.length) throw new Error('image conversion failed');
    return out;
  } finally { await fs.unlink(inp).catch(() => {}); await fs.unlink(outp).catch(() => {}); }
}

async function asSticker(buf, kind, pack, author) {
  let webp = buf;
  if (kind === 'video') webp = await asVideoWebp(buf);
  else if (kind === 'image') webp = await asImageWebp(buf);
  return asAddExif(webp, asExifData(pack, author));
}

function asWave(seed, len) {
  const n = len || 64, wf = Buffer.alloc(n);
  for (let i = 0; i < n; i++) { const b = seed && seed.length ? seed[(i * 19 + 7) % seed.length] : i * 11; wf[i] = 18 + (b % 76); }
  return wf;
}

function asDur(stderr) {
  const ms = [...String(stderr || '').matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)];
  if (!ms.length) return 0;
  const l = ms[ms.length - 1], s = Number(l[1]) * 3600 + Number(l[2]) * 60 + Number(l[3]);
  return Number.isFinite(s) ? s : 0;
}

async function asOgg(buf, ext) {
  const id = randomBytes(6).toString('hex'), inp = path.join(os.tmpdir(), 'as_au_' + id + '.' + (ext || 'mp3')), outp = path.join(os.tmpdir(), 'as_au_out_' + id + '.ogg');
  try {
    await fs.writeFile(inp, buf);
    const { stderr } = await asRunFallback(
      ['-y', '-i', inp, '-vn', '-map', '0:a:0', '-t', String(AS_MAX), '-af', 'aresample=48000:async=1:first_pts=0', '-c:a', 'libopus', '-b:a', '24k', '-vbr', 'on', '-compression_level', '2', '-ac', '1', '-ar', '48000', '-application', 'audio', '-avoid_negative_ts', 'make_zero', '-f', 'ogg', outp],
      ['-y', '-i', inp, '-vn', '-map', '0:a:0', '-t', String(AS_MAX), '-ac', '1', '-ar', '48000', '-c:a', 'opus', '-b:a', '24k', '-f', 'ogg', outp]
    );
    const ogg = await fs.readFile(outp);
    if (!ogg || ogg.length < 200) throw new Error('Audio output too short.');
    return { ogg, secs: asDur(stderr) };
  } finally { await fs.unlink(inp).catch(() => {}); await fs.unlink(outp).catch(() => {}); }
}

async function asAudio(sock, buf, ext, fallbackSecs) {
  const { ogg, secs } = await asOgg(buf, ext);
  const { audioMessage } = await prepareWAMessageMedia({ audio: ogg, mimetype: 'audio/ogg; codecs=opus', ptt: true }, { upload: sock.waUploadToServer });
  const picked = secs > 0 ? secs : (fallbackSecs > 0 ? fallbackSecs : 5);
  audioMessage.seconds = Math.max(1, Math.min(AS_MAX, Math.round(picked)));
  audioMessage.ptt = true; audioMessage.mimetype = 'audio/ogg; codecs=opus';
  if (!audioMessage.waveform || !audioMessage.waveform.length) audioMessage.waveform = asWave(ogg);
  return audioMessage;
}

async function asSend(sock, chat, stickerBuf, animated, audioMsg) {
  asPatched();
  const isAnim = Boolean(animated || asIsAnim(stickerBuf));
  const prep = await prepareWAMessageMedia({ sticker: stickerBuf, isAnimated: isAnim }, { upload: sock.waUploadToServer });
  prep.stickerMessage.isAnimated = isAnim;
  if (audioMsg) prep.stickerMessage.audioMessage = audioMsg;
  const payload = { __proto__: prep, audioStickerMessage: { message: prep }, messageContextInfo: { messageSecret: randomBytes(32) } };
  try {
    await sock.relayMessage(chat, payload, {});
  } catch {
    await sock.sendMessage(chat, { sticker: stickerBuf, isAnimated: isAnim });
  }
}

function asDetect(msgObj) {
  if (!msgObj) return { kind: null, mime: '', seconds: 0 };
  let cur = normalizeMessageContent(msgObj) || msgObj;
  for (let i = 0; i < 6 && cur; i++) {
    const next = cur.ephemeralMessage?.message || cur.viewOnceMessageV2?.message || cur.viewOnceMessageV2Extension?.message || cur.viewOnceMessage?.message || cur.documentWithCaptionMessage?.message || cur.editedMessage?.message;
    if (!next) break;
    cur = next;
  }
  const type = Object.keys(cur).find((k) => /imageMessage|videoMessage|stickerMessage|audioMessage|documentMessage/i.test(k)) || '';
  const obj = cur[type] || cur.videoMessage || cur.imageMessage || cur.stickerMessage || cur.audioMessage || cur.documentMessage || null;
  const mime = String(obj?.mimetype || '').toLowerCase(), seconds = Number(obj?.seconds || 0);
  if (/video/i.test(mime) || /videoMessage/i.test(type)) return { kind: 'video', mime: mime || 'video/mp4', seconds };
  if (/webp/i.test(mime) || /stickerMessage/i.test(type)) return { kind: 'webp', mime: 'image/webp', seconds };
  if (/image/i.test(mime) || /imageMessage/i.test(type)) return { kind: 'image', mime: mime || 'image/jpeg', seconds: 0 };
  if (/audio|ogg|opus|mpeg|mp3|wav|m4a|aac/i.test(mime) || /audioMessage/i.test(type)) return { kind: 'audio', mime: mime || 'audio/mpeg', seconds };
  return { kind: null, mime: '', seconds: 0 };
}

cmd({
  pattern: "audiosticker",
  alias: ["saudio", "audios"],
  react: "🔊",
  desc: "Create an audio sticker or voice note from photo, sticker, video, or audio.",
  category: "tools",
  filename: __filename
},
async (conn, mek, m, { from, args, q, reply, react, prefix }) => {
  try {
    const sock = conn, msg = m || mek;
    const chat = from || msg?.key?.remoteJid;
    const curPrefix = prefix || config.PREFIX || '.';
    const sendTxt = async (txt) => (typeof reply === 'function' ? reply(txt) : sock.sendMessage(chat, { text: txt }, { quoted: msg }));
    const setReact = async (e) => {
      if (typeof react === 'function') { try { await react(e); return; } catch {} }
      try { await sock.sendMessage(chat, { react: { text: e, key: msg.key } }); } catch {}
    };
    const dl = async (msgObj, keyId, part) => downloadMediaMessage({ key: { remoteJid: chat, id: keyId, participant: part }, message: msgObj }, 'buffer', {});

    const key = chat, sess = asSessions.get(key), raw = String(q || (Array.isArray(args) ? args.join(' ') : args) || '').trim();
    const ctx = msg.message?.extendedTextMessage?.contextInfo || msg.message?.imageMessage?.contextInfo || msg.message?.videoMessage?.contextInfo || msg.message?.stickerMessage?.contextInfo || msg.message?.audioMessage?.contextInfo || {};
    const qm = ctx.quotedMessage, own = asDetect(msg.message), quo = asDetect(qm);
    const ownVis = own.kind === 'video' || own.kind === 'image' || own.kind === 'webp', quoVis = quo.kind === 'video' || quo.kind === 'image' || quo.kind === 'webp';
    const ownAud = own.kind === 'audio', quoAud = quo.kind === 'audio';

    if (/^(batal|cancel|stop)$/i.test(raw)) {
      if (!sess) return sendTxt('⚠️ There is no active Audio Sticker session.');
      asClear(key); await setReact('✅');
      return sendTxt('✅ Audio Sticker session cancelled.');
    }

    if (sess && !sess.processing && (ownAud || quoAud) && !ownVis && !quoVis) {
      const audNode = ownAud ? msg.message : qm, audInfo = ownAud ? own : quo;
      const audId = ownAud ? msg.key.id : ctx.stanzaId;
      const audPart = ownAud ? msg.key.participant : ctx.participant;
      sess.processing = true; await setReact('⏳');
      try {
        const audBuf = await dl(audNode, audId, audPart);
        if (!audBuf || !audBuf.length) throw new Error('Failed to download the audio file.');
        const ext = /ogg|opus/i.test(audInfo.mime) ? 'ogg' : /mp4|m4a|aac/i.test(audInfo.mime) ? 'm4a' : 'mp3';
        const audioMsg = await asAudio(sock, audBuf, ext, audInfo.seconds);
        await asSend(sock, chat, sess.stickerBuffer, sess.isAnimated, audioMsg);
        asClear(key); await setReact('✅');
      } catch (e) {
        sess.processing = false; console.error('[AUDIOSTICKER SESSION ERROR]', e);
        await setReact('❌'); await sendTxt('❌ Failed to combine audio with the sticker: ' + String((e && e.message) || e).slice(0, 120));
      }
      return;
    }

    if (!ownVis && !quoVis && !ownAud && !quoAud) {
      if (sess) {
        const rem = Math.max(1, Math.ceil((sess.expiresAt - Date.now()) / 1000));
        return sendTxt('⏳ *SESSION ACTIVE (' + rem + ' SECONDS REMAINING)*\n\nPlease reply to an *MP3 / Voice Note* with *' + curPrefix + 'audiosticker*.\nType *' + curPrefix + 'audiosticker cancel* to cancel.');
      }
      return sendTxt('✦ *AUDIO STICKER GENERATOR* ✦\n> _Create a sticker that plays sound when tapped._\n\n*PHOTO / STICKER MODE*\n1. Reply to a *Photo* or *Sticker* with *' + curPrefix + 'audiosticker*\n2. Then reply to an *MP3 / Voice Note* (max 25s) with *' + curPrefix + 'audiosticker*\n\n*VIDEO MODE*\nReply to a *Video* with *' + curPrefix + 'audiosticker* — videos over 25s are auto-trimmed to fit.\n\nCustom pack: *' + curPrefix + 'audiosticker PackName|Author*');
    }

    if (!ownVis && !quoVis && (ownAud || quoAud)) {
      return sendTxt('⚠️ *NO PHOTO / STICKER SELECTED*\n\nReply to a *Photo / Sticker* with *' + curPrefix + 'audiosticker* first. The bot will then give you *60 seconds* to attach the audio.');
    }

    await setReact('⏳');
    asPatched();
    let pack = config.STICKER_NAME || 'SILENT TECH', author = config.OWNER_NAME || 'SILENT MD';
    if (raw.includes('|')) { const parts = raw.split('|').map((s) => s.trim()); if (parts[0]) pack = parts[0]; if (parts[1]) author = parts[1]; }
    const visNode = ownVis ? msg.message : qm, visInfo = ownVis ? own : quo;
    const visId = ownVis ? msg.key.id : ctx.stanzaId;
    const visPart = ownVis ? msg.key.participant : ctx.participant;
    const isVideo = visInfo.kind === 'video', vidSecs = Math.min(AS_MAX, visInfo.seconds || 0);
    const visData = await dl(visNode, visId, visPart);
    if (!visData || !visData.length) throw new Error('Failed to download the photo/sticker/video media.');

    if (ownVis && quoAud) {
      const audBuf = await dl(qm, ctx.stanzaId, ctx.participant);
      if (!audBuf || !audBuf.length) throw new Error('Failed to download the replied audio.');
      const ext = /ogg|opus/i.test(quo.mime) ? 'ogg' : /mp4|m4a|aac/i.test(quo.mime) ? 'm4a' : 'mp3';
      const [stickerBuf, audioMsg] = await Promise.all([asSticker(visData, visInfo.kind, pack, author), asAudio(sock, audBuf, ext, quo.seconds)]);
      await asSend(sock, chat, stickerBuf, isVideo || asIsAnim(stickerBuf), audioMsg);
      asClear(key); await setReact('✅');
      return;
    }

    if (isVideo) {
      try {
        const [stickerBuf, audioMsg] = await Promise.all([asSticker(visData, 'video', pack, author), asAudio(sock, visData, 'mp4', vidSecs)]);
        await asSend(sock, chat, stickerBuf, true, audioMsg);
        asClear(key); await setReact('✅');
        return;
      } catch {}
    }

    const stickerBuf = await asSticker(visData, visInfo.kind, pack, author), animated = isVideo || asIsAnim(stickerBuf);
    asClear(key);
    const timer = setTimeout(() => {
      if (asSessions.has(key)) {
        asSessions.delete(key);
        sock.sendMessage(chat, { text: '⏰ *AUDIO STICKER SESSION EXPIRED*\n> _The 60-second waiting period has expired. Please send the photo or sticker again._' }, { quoted: msg }).catch(() => {});
      }
    }, AS_SESS * 1000);
    asSessions.set(key, { stickerBuffer: stickerBuf, isAnimated: animated, packname: pack, author, expiresAt: Date.now() + AS_SESS * 1000, processing: false, timer });
    return sendTxt('✦ *AUDIO STICKER SESSION ACTIVATED* ✦\n> _Your sticker media has been saved in a temporary session._\n\n*SESSION DETAILS*\n◦ *Pack* : *' + pack + '*\n◦ *Author* : *' + author + '*\n◦ *Type* : `' + (animated ? 'Animated' : 'Static Image') + '`\n◦ *Max Audio* : `' + AS_MAX + ' Seconds`\n◦ *Session Timeout* : `' + AS_SESS + ' Seconds`\n\n*NEXT STEPS*\n1. Reply to an *MP3 / Voice Note* with *' + curPrefix + 'audiosticker*\n2. Or type *' + curPrefix + 'audiosticker cancel* to cancel.');
  } catch (e) {
    console.error('[AUDIOSTICKER ERROR]', e);
    try { await react('❌'); } catch {}
    await reply('❌ Failed to process media: ' + String((e && e.message) || e).slice(0, 120));
  }
});
