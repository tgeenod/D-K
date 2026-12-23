const config = require('../config');
const settings = require('./settingsmanager');

const isButtonOn = () => {
    const saved = settings.getSetting('BUTTON');
    return typeof saved === 'boolean' ? saved : config.BUTTON === 'true';
};
const setButton = (on) => settings.setSetting('BUTTON', on);

const DINGBATS = '➊➋➌➍➎➏➐➑➒➓';
const KEYCAPS = ['0️⃣', '1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟'];
const REPLY_HINT = /🔢|➊|》◦|(reply|ʀᴇᴘʟʏ)[^\n]{0,40}(number|below|episode|ɴᴜᴍʙᴇʀ|ʙᴇʟᴏᴡ)|(number|episode)[^\n]{0,30}reply|reply with \d|reply\s*['"]?\d+['"]?\s*(to|for)/i;

function parseKeycapNumber(str) {
    let out = '';
    const tokens = str.match(/(?:10️⃣|[0-9]️⃣)/gu) || [];
    for (const t of tokens) {
        const idx = KEYCAPS.indexOf(t);
        if (idx !== -1) out += String(idx);
    }
    return out;
}

function parseOptions(text) {
    const plain = String(text).normalize('NFKD');
    if (!REPLY_HINT.test(plain)) return [];
    const options = new Map();
    for (const raw of plain.split('\n')) {
        const keycapMatch = raw.match(/^\s*((?:10️⃣|[0-9]️⃣)+)/u);
        let line;
        if (keycapMatch) {
            const num = parseKeycapNumber(keycapMatch[1]);
            const rest = raw.slice(keycapMatch[0].length).replace(/^[^\p{L}\p{N}]+/u, '');
            line = `${num}. ${rest}`;
        } else {
            line = raw
                .replace(/[➊-➓]/g, (c) => `${DINGBATS.indexOf(c) + 1}. `)
                .replace(/🔟/g, '10. ')
                .replace(/^[^\p{L}\p{N}]+/u, '');
        }
        const hit = line.match(/^(\d{1,3}\.\d{1,2}(?!\d)|\d{1,3})(\uFE0F?\u20E3|[.)\]`*:|]|(?<=\.\d{1,2})\s)/u);
        if (!hit || options.has(hit[1])) continue;
        const label = line.slice(hit[0].length).replace(/[*_~`|]/g, '').replace(/^[\s.)\]》◦:—-]+/u, '').replace(/\s+/g, ' ').trim();
        options.set(hit[1], label.normalize('NFC') || `Option ${hit[1]}`);
    }
    if (!options.size) {
        const single = plain.match(/reply\s*['"]?(\d{1,3})['"]?\s*(?:to|for)\s+([^\n.]+)/i);
        if (single) {
            const label = single[2].replace(/[*_~`|]/g, '').trim().slice(0, 40) || `Option ${single[1]}`;
            options.set(single[1], label);
        }
    }
    return [...options].map(([number, label]) => ({ number, label }));
}

function addButtons(content) {
    if (!content || typeof content !== 'object' || content.edit || content.buttons || content.nativeFlow) return null;
    const key = content.text ? 'text' : content.caption && (content.image || content.video) ? 'caption' : null;
    if (!key) return null;
    const options = parseOptions(content[key]);
    if (!options.length) return null;
    const id = (o) => `num:${o.number}`;
    const buttons = options.length <= 3
        ? options.map((o) => ({ text: `${o.number}. ${o.label}`.slice(0, 20), id: id(o) }))
        : [{
            text: '📋 Select',
            sections: [{
                title: 'Options',
                rows: options.map((o) => ({ header: '', title: `${o.number}. ${o.label}`.slice(0, 60), description: o.label.length > 55 ? o.label.slice(0, 70) : '', id: id(o) }))
            }]
        }];
    return { ...content, footer: content.footer || config.BOT_NAME, buttons };
}

function normalizeReply(msg) {
    let message = msg?.message;
    if (!message) return;
    for (const wrap of ['ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2']) {
        if (message[wrap]?.message) message = message[wrap].message;
    }
    let id, source;
    if ((source = message.buttonsResponseMessage)) id = source.selectedButtonId;
    else if ((source = message.templateButtonReplyMessage)) id = source.selectedId;
    else if ((source = message.listResponseMessage)) id = source.singleSelectReply?.selectedRowId;
    else if ((source = message.interactiveResponseMessage)) {
        try {
            const params = JSON.parse(source.nativeFlowResponseMessage.paramsJson);
            id = params.id || params.selected_row_id || params.selectedId;
        } catch { return; }
    }
    if (!id) return;
    const prevCtx = message.extendedTextMessage?.contextInfo || msg.contextInfo || {};
    const ctx = source?.contextInfo && Object.keys(source.contextInfo).length ? source.contextInfo : prevCtx;
    msg.message = {
        extendedTextMessage: { text: String(id).replace(/^num:/, ''), contextInfo: ctx }
    };
}

function setupButtonMode(conn) {
    conn.ev.on('messages.upsert', ({ messages }) => messages.forEach(normalizeReply));

    const send = conn.sendMessage.bind(conn);
    conn.sendMessage = async (jid, content, options) => {
        if (isButtonOn() && !/@(newsletter|broadcast)$/.test(jid)) {
            const withButtons = addButtons(content);
            if (withButtons) {
                try { return await send(jid, withButtons, options); }
                catch (e) { console.error('[BUTTON] send failed, using number reply:', e.message); }
            }
        }
        return send(jid, content, options);
    };
}

module.exports = { setupButtonMode, isButtonOn, setButton, parseOptions, addButtons, normalizeReply };
