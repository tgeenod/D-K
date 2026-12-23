const axios = require('axios');
const config = require('../config');
const fetch = require('node-fetch');
const { cmd } = require('../command');
const { fetchEmix } = require('../lib/emix-utils');
const { getBuffer, sleep } = require('../lib/functions');
const { Sticker, StickerTypes } = require('wa-sticker-formatter');

const WATERMARK = '© Powered by 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳';

const EMOJI_MAP = {
    a: '🅰️', b: '🅱️', c: '🇨️', d: '🇩️', e: '🇪️', f: '🇫️', g: '🇬️', h: '🇭️',
    i: '🇮️', j: '🇯️', k: '🇰️', l: '🇱️', m: '🇲️', n: '🇳️', o: '🅾️', p: '🇵️',
    q: '🇶️', r: '🇷️', s: '🇸️', t: '🇹️', u: '🇺️', v: '🇻️', w: '🇼️', x: '🇽️',
    y: '🇾️', z: '🇿️', '0': '0️⃣', '1': '1️⃣', '2': '2️⃣', '3': '3️⃣', '4': '4️⃣',
    '5': '5️⃣', '6': '6️⃣', '7': '7️⃣', '8': '8️⃣', '9': '9️⃣', ' ': '␣'
};

const CHARACTER_LIST = [
    'Sigma', 'Generous', 'Grumpy', 'Overconfident', 'Obedient', 'Good', 'Simp',
    'Kind', 'Patient', 'Pervert', 'Cool', 'Helpful', 'Brilliant', 'Sexy', 'Hot',
    'Gorgeous', 'Cute'
];

const COMPLIMENTS = [
    "You're amazing just the way you are! 💖",
    "You light up every room you walk into! 🌟",
    "Your smile is contagious! 😊",
    "You're a genius in your own way! 🧠",
    "You bring happiness to everyone around you! 🥰",
    "You're like a human sunshine! ☀️",
    "Your kindness makes the world a better place! ❤️",
    "You're unique and irreplaceable! ✨",
    "You're a great listener and a wonderful friend! 🤗",
    "Your positive vibes are truly inspiring! 💫",
    "You're stronger than you think! 💪",
    "Your creativity is beyond amazing! 🎨",
    "You make life more fun and interesting! 🎉",
    "Your energy is uplifting to everyone around you! 🔥",
    "You're a true leader, even if you don’t realize it! 🏆",
    "Your words have the power to make people smile! 😊",
    "You're so talented, and the world needs your skills! 🎭",
    "You're a walking masterpiece of awesomeness! 🎨",
    "You're proof that kindness still exists in the world! 💕",
    "You make even the hardest days feel a little brighter! ☀️"
];

function getMentionedUser(m) {
    return (
        m?.mentionedJid?.[0] ||
        m?.message?.extendedTextMessage?.contextInfo?.mentionedJid?.[0] ||
        null
    );
}

function getBotNumber(conn) {
    return conn?.user?.id?.split(':')[0] || conn?.user?.id?.split('@')[0] || '';
}

function getSpecialJid() {
    if (!config?.DEV) return null;
    return config.DEV.includes('@') ? config.DEV : `${config.DEV}@s.whatsapp.net`;
}

function parseCountAndMessage(input) {
    const [countStr, ...parts] = String(input || '').split(',');
    const count = parseInt(countStr?.trim(), 10);
    const message = parts.join(',').trim();
    return { count, message };
}

async function runEditedSequence(conn, from, initialText, frames, delayMs = 1000) {
    const sent = await conn.sendMessage(from, { text: initialText });
    for (const frame of frames) {
        await sleep(delayMs);
        await conn.relayMessage(from, {
            protocolMessage: {
                key: sent.key,
                type: 14,
                editedMessage: { conversation: frame }
            }
        }, {});
    }
}

function registerAnimatedEmojiCommand({ pattern, react, initial, frames, delayMs = 1000 }) {
    cmd({ pattern, react, filename: __filename }, async (conn, mek, m, { from, reply }) => {
        try {
            await runEditedSequence(conn, from, initial, frames, delayMs);
        } catch (e) {
            console.error(`[${pattern}] Error:`, e);
            reply(`❌ *Error!* ${e.message}`);
        }
    });
}

function registerShizoTextCommand({ pattern, alias = [], react, endpoint, failText }) {
    cmd({ pattern, alias, react, filename: __filename }, async (conn, mek, m, { from, reply }) => {
        try {
            const apiUrl = `https://shizoapi.onrender.com/api/texts/${endpoint}?apikey=shizo`;
            const res = await fetch(apiUrl);
            if (!res.ok) throw new Error(`API request failed with status ${res.status}`);
            const json = await res.json();
            if (!json?.result) throw new Error('Invalid API response.');

            await conn.sendMessage(from, { text: String(json.result), mentions: [m.sender] }, { quoted: m });
        } catch (error) {
            console.error(`[${pattern}] Error:`, error);
            reply(failText);
        }
    });
}

function registerRandomGroupMemberCommand({ pattern, react, title, line }) {
    cmd({ pattern, react, filename: __filename }, async (conn, mek, m, { isGroup, groupMetadata, reply }) => {
        try {
            if (!isGroup) return reply('❌ This command can only be used in groups!');
            const botNum = getBotNumber(conn);
            const eligible = (groupMetadata?.participants || []).filter((p) => !botNum || !p.id.includes(botNum));
            if (!eligible.length) return reply('❌ No eligible participants found!');

            const picked = eligible[Math.floor(Math.random() * eligible.length)];
            await conn.sendMessage(mek.chat, {
                text: `${title}\n\n@${picked.id.split('@')[0]} ${line}`,
                mentions: [picked.id]
            }, { quoted: mek });
        } catch (error) {
            console.error(`[${pattern}] Error:`, error);
            reply(`❌ Error: ${error.message}`);
        }
    });
}

cmd({ pattern: 'roll', filename: __filename }, async (conn, mek, m, { reply }) => {
    try {
        const result = Math.floor(Math.random() * 6) + 1;
        reply(`🎲 You rolled: *${result}*`);
    } catch (e) {
        console.error('Error in .roll command:', e);
        reply('❌ An error occurred while rolling the dice.');
    }
});

cmd({ pattern: 'coinflip', filename: __filename }, async (conn, mek, m, { reply }) => {
    try {
        const result = Math.random() < 0.5 ? 'Heads' : 'Tails';
        reply(`🪙 Coin Flip Result: *${result}*`);
    } catch (e) {
        console.error('Error in .coinflip command:', e);
        reply('❌ An error occurred while flipping the coin.');
    }
});

cmd({ pattern: 'flip', filename: __filename }, async (conn, mek, m, { args, reply }) => {
    try {
        if (!args?.length) return reply('❌ Please provide the text to flip.');
        const flippedText = args.join(' ').split('').reverse().join('');
        reply(`🔄 Flipped Text: *${flippedText}*`);
    } catch (e) {
        console.error('Error in .flip command:', e);
        reply('❌ An error occurred while flipping the text.');
    }
});

cmd({ pattern: 'pick', filename: __filename }, async (conn, mek, m, { args, reply }) => {
    try {
        if (!args?.length) return reply('❌ Please provide choices to pick from. Example: `.pick Ice Cream, Pizza`');
        const choices = args.join(' ').split(',').map((s) => s.trim()).filter(Boolean);
        if (choices.length < 2) return reply('❌ Please provide at least two choices separated by a comma.');

        const option = choices[Math.floor(Math.random() * choices.length)];
        reply(`🎉 Bot picks: *${option}*`);
    } catch (e) {
        console.error('Error in .pick command:', e);
        reply('❌ An error occurred while processing your request.');
    }
});

cmd({ pattern: '8ball', react: '🎱', filename: __filename }, async (conn, mek, m, { q, reply }) => {
    if (!q) return reply('Ask a yes/no question! Example: .8ball Will I be rich?');
    const responses = [
        'Yes!', 'No.', 'Maybe...', 'Definitely!', 'Not sure.',
        'Ask again later.', "I don't think so.", 'Absolutely!',
        'No way!', 'Looks promising!'
    ];
    const answer = responses[Math.floor(Math.random() * responses.length)];
    reply(`🎱 *Magic 8-Ball says:* ${answer}`);
});

cmd({ pattern: 'quote', react: '💬', filename: __filename }, async (conn, m, store, { reply }) => {
    try {
        const response = await axios.get('https://api.quotable.io/random', { timeout: 20000 });
        const { content, author } = response.data || {};
        if (!content) return reply('⚠️ API issue or coding error, please check the logs!');
        reply(`💬 *"${content}"*\n- ${author || 'Unknown'}\n\n> *QUOTES BY 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳*`);
    } catch (error) {
        console.error('Error fetching quote:', error);
        reply('⚠️ API issue or coding error, please check the logs!');
    }
});

cmd({ pattern: 'fact', react: '🧠', filename: __filename }, async (conn, m, store, { reply }) => {
    try {
        const response = await axios.get('https://uselessfacts.jsph.pl/random.json?language=en', { timeout: 20000 });
        const fact = response.data?.text;
        if (!fact) return reply('❌ Failed to fetch a fun fact. Please try again.');
        reply(`🧠 *Random Fun Fact* 🧠\n\n${fact}\n\nIsn't that interesting? 😄\n\n> *${WATERMARK}*`);
    } catch (error) {
        console.error('❌ Error in fact command:', error);
        reply('⚠️ An error occurred while fetching a fun fact. Please try again later.');
    }
});

cmd({ pattern: 'joke', react: '🤣', filename: __filename }, async (conn, m, store, { reply }) => {
    try {
        const response = await axios.get('https://official-joke-api.appspot.com/random_joke', { timeout: 20000 });
        const joke = response.data;
        if (!joke?.setup || !joke?.punchline) return reply('❌ Failed to fetch a joke. Please try again.');
        reply(`🤣 *Here's a random joke for you!* 🤣\n\n*${joke.setup}*\n\n${joke.punchline} 😆\n\n> *${WATERMARK}*`);
    } catch (error) {
        console.error('❌ Error in joke command:', error);
        reply('⚠️ An error occurred while fetching the joke. Please try again.');
    }
});

cmd({ pattern: 'pickupline', alias: ['pickup'], react: '💬', filename: __filename }, async (conn, mek, m, { from, reply }) => {
    try {
        const res = await fetch('https://api.popcat.xyz/pickuplines');
        if (!res.ok) throw new Error(`API request failed with status ${res.status}`);
        const json = await res.json();
        await conn.sendMessage(from, {
            text: `*Here's a pickup line for you:*\n\n"${json.pickupline}"\n\n> *${WATERMARK}*`
        }, { quoted: m });
    } catch (error) {
        console.error('Error in pickupline command:', error);
        reply('Sorry, something went wrong while fetching the pickup line. Please try again later.');
    }
});

registerShizoTextCommand({ pattern: 'flirt', alias: ['masom', 'line'], react: '💘', endpoint: 'flirt', failText: 'Sorry, something went wrong while fetching the flirt line. Please try again later.' });
registerShizoTextCommand({ pattern: 'dare', alias: ['truthordare'], react: '🎯', endpoint: 'dare', failText: 'Sorry, something went wrong while fetching the dare. Please try again later.' });
registerShizoTextCommand({ pattern: 'truth', alias: ['truthquestion'], react: '❓', endpoint: 'truth', failText: 'Sorry, something went wrong while fetching the truth question. Please try again later.' });

cmd({ pattern: 'rate', filename: __filename }, async (conn, mek, m, { from, isGroup, reply }) => {
    try {
        if (!isGroup) return reply('This command can only be used in groups.');
        const mentionedUser = getMentionedUser(m);
        if (!mentionedUser) return reply('Please mention someone to rate.');

        const randomRating = Math.floor(Math.random() * 10) + 1;
        await conn.sendMessage(from, {
            text: `@${mentionedUser.split('@')[0]} is rated ${randomRating}/10.`,
            mentions: [mentionedUser]
        }, { quoted: m });
    } catch (e) {
        console.error('Error in .rate command:', e);
        reply('An error occurred. Please try again.');
    }
});

cmd({ pattern: 'aura', react: '💀', filename: __filename, use: '@tag' }, async (conn, mek, m, { reply }) => {
    try {
        const user = getMentionedUser(m);
        if (!user) return reply('Please mention a user to calculate their aura.\nUsage: `.aura @user`');

        const specialNumber = getSpecialJid();
        const isSpecial = specialNumber && user === specialNumber;
        const auraScore = isSpecial ? '999999+' : `${Math.floor(Math.random() * 1000) + 1}/1000`;

        await conn.sendMessage(mek.chat, {
            text: `💀 Aura of @${user.split('@')[0]}: ${auraScore} 🗿`,
            mentions: [user]
        }, { quoted: mek });
    } catch (error) {
        console.error(error);
        reply(`❌ Error: ${error.message}`);
    }
});

cmd({ pattern: 'friend', alias: ['fcheck'], react: '💖', filename: __filename, use: '@tag1 @tag2' }, async (conn, mek, m, { reply }) => {
    try {
        const mentions = m?.mentionedJid || m?.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
        if (mentions.length < 2) {
            return reply('Please mention two users to calculate compatibility.\nUsage: `.friend @user1 @user2`');
        }

        const [user1, user2] = mentions;
        const specialNumber = getSpecialJid();
        const isSpecial = specialNumber && (user1 === specialNumber || user2 === specialNumber);
        const score = isSpecial ? '1000+/1000' : `${Math.floor(Math.random() * 1000) + 1}/1000`;

        await conn.sendMessage(mek.chat, {
            text: `💖 Compatibility between @${user1.split('@')[0]} and @${user2.split('@')[0]}: ${score} 💖`,
            mentions: [user1, user2]
        }, { quoted: mek });
    } catch (error) {
        console.error(error);
        reply(`❌ Error: ${error.message}`);
    }
});

registerRandomGroupMemberCommand({ pattern: 'boy', react: '👦', title: '👦 *Happy Boy!*', line: 'is your handsome boy! 😎' });
registerRandomGroupMemberCommand({ pattern: 'girl', react: '👧', title: '👧 *Happy girl!*', line: 'is your beautiful girl! 💖' });

cmd({ pattern: 'lovetest', react: '❤️', filename: __filename, use: '@tag1 @tag2' }, async (conn, mek, m, { args, reply }) => {
    const mentions = m?.mentionedJid || [];
    if (args.length < 2 && mentions.length < 2) {
        return reply('Tag two users! Example: .lovetest @user1 @user2');
    }

    const user1 = mentions[0] || `${args[0].replace(/[^0-9]/g, '')}@s.whatsapp.net`;
    const user2 = mentions[1] || `${args[1].replace(/[^0-9]/g, '')}@s.whatsapp.net`;
    const lovePercent = Math.floor(Math.random() * 100) + 1;

    const ranges = [
        [90, 100, '💖 *A match made in heaven!* True love exists!'],
        [75, 89, '😍 *Strong connection!* This love is deep and meaningful.'],
        [50, 74, '😊 *Good compatibility!* You both can make it work.'],
        [30, 49, '🤔 *It’s complicated!* Needs effort, but possible!'],
        [10, 29, '😅 *Not the best match!* Maybe try being just friends?'],
        [1, 9, '💔 *Uh-oh!* This love is as real as a Bollywood breakup!']
    ];
    const loveMessage = ranges.find(([min, max]) => lovePercent >= min && lovePercent <= max)?.[2] || '';

    await conn.sendMessage(mek.chat, {
        text: `💘 *Love Compatibility Test* 💘\n\n❤️ *@${user1.split('@')[0]}* + *@${user2.split('@')[0]}* = *${lovePercent}%*\n${loveMessage}`,
        mentions: [user1, user2]
    }, { quoted: m });
});

cmd({ pattern: 'ship', alias: ['match', 'love'], react: '❤️', filename: __filename }, async (conn, m, store, { from, isGroup, groupMetadata, reply, sender }) => {
    try {
        if (!isGroup) return reply('❌ This command can only be used in groups.');

        const specialNumber = getSpecialJid();
        const participants = (groupMetadata?.participants || []).map((u) => u.id);
        if (participants.length < 2) return reply('❌ Not enough members to ship.');

        let randomPair;
        if (specialNumber && participants.includes(specialNumber) && sender !== specialNumber) {
            randomPair = specialNumber;
        } else {
            const pool = participants.filter((id) => id !== sender);
            randomPair = pool[Math.floor(Math.random() * pool.length)];
        }

        await conn.sendMessage(from, {
            text: `💘 *Match Found!* 💘\n❤️ @${sender.split('@')[0]} + @${randomPair.split('@')[0]}\n💖 Congratulations! 🎉`,
            contextInfo: {
                mentionedJid: [sender, randomPair],
                forwardingScore: 999,
                isForwarded: true,
                forwardedNewsletterMessageInfo: {
                    newsletterJid: '120363400240662312@newsletter',
                    newsletterName: '𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳',
                    serverMessageId: 143
                }
            }
        });
    } catch (error) {
        console.error('❌ Error in ship command:', error);
        reply('⚠️ An error occurred while processing the command. Please try again.');
    }
});

cmd({ pattern: 'character', alias: ['char'], react: '🔥', filename: __filename }, async (conn, mek, m, { from, isGroup, reply }) => {
    try {
        if (!isGroup) return reply('This command can only be used in groups.');
        const mentionedUser = getMentionedUser(m);
        if (!mentionedUser) return reply('Please mention a user whose character you want to check.');

        const picked = CHARACTER_LIST[Math.floor(Math.random() * CHARACTER_LIST.length)];
        await conn.sendMessage(from, {
            text: `Character of @${mentionedUser.split('@')[0]} is *${picked}* 🔥⚡`,
            mentions: [mentionedUser]
        }, { quoted: m });
    } catch (e) {
        console.error('Error in character command:', e);
        reply('An error occurred while processing the command. Please try again.');
    }
});

cmd({ pattern: 'emoji', react: '🙂', filename: __filename, use: '<text>' }, async (conn, mek, m, { args, reply }) => {
    try {
        const text = args?.join(' ') || '';
        if (!text) return reply('Please provide some text to convert into emojis!');
        const emojiText = text.toLowerCase().split('').map((ch) => EMOJI_MAP[ch] || ch).join('');
        await conn.sendMessage(mek.chat, { text: emojiText }, { quoted: mek });
    } catch (error) {
        console.error(error);
        reply(`Error: ${error.message}`);
    }
});

cmd({ pattern: 'compliment', react: '😊', filename: __filename, use: '@tag (optional)' }, async (conn, mek, m, { reply }) => {
    const compliment = COMPLIMENTS[Math.floor(Math.random() * COMPLIMENTS.length)];
    const sender = `@${mek.sender.split('@')[0]}`;
    const mentionedUser = getMentionedUser(m) || m?.quoted?.sender || null;
    const message = mentionedUser
        ? `${sender} complimented @${mentionedUser.split('@')[0]}:\n😊 *${compliment}*`
        : `${sender}, you forgot to tag someone! But hey, here's a compliment for you:\n😊 *${compliment}*`;

    await conn.sendMessage(mek.chat, {
        text: message,
        mentions: [mek.sender, mentionedUser].filter(Boolean)
    }, { quoted: mek });
});

cmd({ pattern: 'shapar', filename: __filename }, async (conn, mek, m, { from, isGroup, reply }) => {
    try {
        if (!isGroup) return reply('This command can only be used in groups.');
        const mentionedUser = getMentionedUser(m);
        if (!mentionedUser) return reply('Please mention a user to send the ASCII art to.');

        const asciiArt = [
            '          _______',
            "       .-'       '-.",
            '      /           /|',
            '     /           / |',
            '    /___________/  |',
            '    |   _______ |  |',
            '    |  |  \\ \\  ||  |',
            '    |  |   \\ \\ ||  |',
            '    |  |____\\ \\||  |',
            "    |  '._  _.'||  |",
            "    |    .' '.  ||  |",
            "    |   '.___.' ||  |",
            '    |___________||  |',
            "    '------------'  |",
            '     \\_____________\\|'
        ].join('\n');

        await conn.sendMessage(from, {
            text: `😂 @${mentionedUser.split('@')[0]}!\n😂 that for you:\n\n${asciiArt}`,
            mentions: [mentionedUser]
        }, { quoted: m });
    } catch (e) {
        console.error('Error in .shapar command:', e);
        reply('An error occurred while processing the command. Please try again.');
    }
});

cmd({ pattern: 'msg', react: '🔁', filename: __filename }, async (conn, mek, m, { from, reply, isCreator, q }) => {
    if (!isCreator) return reply('🚫 *Owner only command!*');
    try {
        if (!q?.includes(',')) return reply('❌ *Format:* .msg text,count\n*Example:* .msg Hello,5');
        const [message, countStr] = q.split(',');
        const count = parseInt(countStr?.trim(), 10);
        if (Number.isNaN(count) || count < 1 || count > 100) return reply('❌ *Max 100 messages at once!*');

        for (let i = 0; i < count; i++) {
            await conn.sendMessage(from, { text: message }, { quoted: null });
            if (i < count - 1) await sleep(500);
        }
    } catch (e) {
        console.error('Error in msg command:', e);
        reply(`❌ *Error:* ${e.message}`);
    }
});

cmd({ pattern: 'repeat', alias: ['rp', 'rpm'], filename: __filename }, async (conn, m, store, { args, reply }) => {
    try {
        if (!args?.length) return reply('✳️ Use this command like:\n*Example:* .repeat 10,I love you');
        const { count, message } = parseCountAndMessage(args.join(' '));
        if (Number.isNaN(count) || count <= 0 || count > 300) return reply('❎ Please specify a valid number between 1 and 300.');
        if (!message) return reply('❎ Please provide a message to repeat.');

        reply(`🔄 Repeated ${count} times:\n\n${Array(count).fill(message).join('\n')}`);
    } catch (error) {
        console.error('❌ Error in repeat command:', error);
        reply('❎ An error occurred while processing your request.');
    }
});

cmd({ pattern: 'sends', filename: __filename }, async (conn, m, store, { args, reply, senderNumber }) => {
    try {
        if (senderNumber !== getBotNumber(conn)) return reply('❎ Only the bot owner can use this command.');
        if (!args?.length) return reply('✳️ Use this command like:\n *Example:* .sends 10,I love you');

        const { count, message } = parseCountAndMessage(args.join(' '));
        if (Number.isNaN(count) || count <= 0 || count > 100) return reply('❎ Please specify a valid number between 1 and 100.');
        if (!message) return reply('❎ Please provide a message to send.');

        reply(`⏳ Sending "${message}" ${count} times. This may take a while...`);
        const chatId = m?.from || m?.chat || m?.key?.remoteJid;
        for (let i = 0; i < count; i++) {
            await conn.sendMessage(chatId, { text: message }, { quoted: m });
            await sleep(1000);
        }
        reply(`✅ Successfully sent the message ${count} times.`);
    } catch (error) {
        console.error('❌ Error in sends command:', error);
        reply('❎ An error occurred while processing your request.');
    }
});

cmd({ pattern: 'emix', react: '😃', use: '.emix 😂,🙂', filename: __filename }, async (conn, mek, m, { q, reply }) => {
    try {
        if (!q?.includes(',')) return reply('❌ *Usage:* .emix 😂,🙂\n_Send two emojis separated by a comma._');
        const [emoji1, emoji2] = q.split(',').map((e) => e.trim());
        if (!emoji1 || !emoji2) return reply('❌ Please provide two emojis separated by a comma.');

        const imageUrl = await fetchEmix(emoji1, emoji2);
        if (!imageUrl) return reply('❌ Could not generate emoji mix. Try different emojis.');

        const buffer = await getBuffer(imageUrl);
        const sticker = new Sticker(buffer, {
            pack: 'Emoji Mix',
            author: '𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳',
            type: StickerTypes.FULL,
            categories: ['🤩', '🎉'],
            quality: 75,
            background: 'transparent'
        });
        await conn.sendMessage(mek.chat, { sticker: await sticker.toBuffer() }, { quoted: mek });
    } catch (e) {
        console.error('Error in .emix command:', e.message);
        reply(`❌ Could not generate emoji mix: ${e.message}`);
    }
});

cmd({ pattern: 'hack', filename: __filename }, async (conn, mek, m, { from, senderNumber, reply }) => {
    try {
        if (senderNumber !== getBotNumber(conn)) return reply('Only the bot owner can use this command.');

        const steps = [
            '💻 *HACK STARTING...* 💻',
            '*Initializing hacking tools...* 🛠️',
            '*Connecting to remote servers...* 🌐',
            ...[10, 20, 30, 40, 50, 60, 70, 80, 90].map((p) => `\`\`\`[${'█'.repeat(Math.round(p / 2))}] ${p}%\`\`\` ⏳`),
            '```[████████████████████████████████████████████████████] 100%``` ✅',
            '🔒 *System Breach: Successful!* 🔓',
            '🚀 *Command Execution: Complete!* 🎯',
            '*📡 Transmitting data...* 📤',
            '_🕵️‍♂️ Ensuring stealth..._ 🤫',
            '*🔧 Finalizing operations...* 🏁',
            '⚠️ *Note:* All actions are for demonstration purposes only.',
            '⚠️ *Reminder:* Ethical hacking is the only way to ensure security.',
            '> *𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳 HACKING-COMPLETE ☣*'
        ];

        for (const line of steps) {
            await conn.sendMessage(from, { text: line }, { quoted: mek });
            await sleep(1000);
        }
    } catch (e) {
        console.error(e);
        reply(`❌ *Error:* ${e.message}`);
    }
});

registerAnimatedEmojiCommand({
    pattern: 'shy',
    react: '🧐',
    initial: '🧐',
    frames: ['😳', '😊', '😶', '🙈', '🙊', '😳', '😊', '😶', '🙈', '🙊']
});

registerAnimatedEmojiCommand({
    pattern: 'angry',
    react: '🤡',
    initial: '👽',
    frames: ['😡', '😠', '🤬', '😤', '😾', '😡', '😠', '🤬', '😤', '😾']
});

registerAnimatedEmojiCommand({
    pattern: 'confused',
    react: '🤔',
    initial: '🤔',
    frames: ['😕', '😟', '😵', '🤔', '😖', '😲', '😦', '🤷', '🤷‍♂️', '🤷‍♀️']
});

registerAnimatedEmojiCommand({
    pattern: 'sad',
    react: '😶',
    initial: '😔',
    frames: ['🥺', '😟', '😕', '😖', '😫', '🙁', '😩', '😥', '😓', '😪', '😢', '😔', '😞', '😭', '💔', '😭', '😿']
});

registerAnimatedEmojiCommand({
    pattern: 'hot',
    react: '💋',
    initial: '💋',
    frames: ['🥵', '❤️', '💋', '😫', '🤤', '😋', '🥵', '🥶', '🙊', '😻', '🙈', '💋', '🫂', '🫀', '👅', '👄', '💋']
});

registerAnimatedEmojiCommand({
    pattern: 'heart',
    react: '❤️',
    initial: '🖤',
    frames: ['💖', '💗', '💕', '🩷', '💛', '💚', '🩵', '💙', '💜', '🖤', '🩶', '🤍', '🤎', '❤️‍🔥', '💞', '💓', '💘', '💝', '♥️', '💟', '❤️‍🩹', '❤️']
});

registerAnimatedEmojiCommand({
    pattern: 'happy',
    react: '😂',
    initial: '😂',
    frames: ['😃', '😄', '😁', '😊', '😎', '🥳', '😸', '😹', '🌞', '🌈', '😃', '😄', '😁', '😊', '😎', '🥳', '😸', '😹', '🌞', '🌈', '😃', '😄', '😁', '😊']
});

const MOON_FRAMES = [
    '🌗', '🌘', '🌑', '🌒', '🌓', '🌔', '🌕', '🌖',
    '🌗', '🌘', '🌑', '🌒', '🌓', '🌔', '🌕', '🌖',
    '🌗', '🌘', '🌑', '🌒', '🌓', '🌔', '🌕', '🌖',
    '🌗', '🌘', '🌑', '🌒', '🌓', '🌔', '🌕', '🌖', '🌝🌚'
];

registerAnimatedEmojiCommand({
    pattern: 'moon',
    react: '🌚',
    initial: '🌝',
    frames: MOON_FRAMES
});

const NIKAL_FRAMES = [
    '⠀⠀⠀⣠⣶⡾⠏⠉⠙⠳⢦⡀⠀⠀⠀⢠⠞⠉⠙⠲⡀⠀\n ⠀⣴⠿⠏⠀⠀⠀⠀⠀     ⢳⡀⠀⡏⠀⠀⠀   ⠀  ⢷\n⢠⣟⣋⡀⢀⣀⣀⡀⠀⣀⡀   ⣧⠀⢸⠀⠀⠀  ⠀    ⡇\n⢸⣯⡭⠁⠸⣛⣟⠆⡴⣻⡲     ⣿  ⣸   Nikal   ⡇\n ⣟⣿⡭⠀⠀⠀⠀⠀⢱⠀⠀      ⣿  ⢹⠀          ⡇\n  ⠙⢿⣯⠄⠀⠀⠀__⠀   ⠀   ⡿ ⠀⡇⠀⠀⠀⠀    ⡼\n⠀⠀⠀⠹⣶⠆⠀⠀⠀⠀⠀⡴⠃⠀   ⠘⠤⣄⣠⠞⠀\n⠀⠀⠀⠀⢸⣷⡦⢤⡤⢤⣞⣁⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀\n⠀⢀⣤⣴⣿⣏⠁⠀⠀⠸⣏⢯⣷⣖⣦⡀⠀⠀⠀⠀⠀⠀\n⢀⣾⣽⣿⣿⣿⣿⠛⢲⣶⣾⢉⡷⣿⣿⠵⣿⠀⠀⠀⠀⠀⠀\n⣼⣿⠍⠉⣿⡭⠉⠙⢺⣇⣼⡏⠀⠀ ⠀⣄⢸⠀⠀⠀⠀⠀⠀',
    '⠀⠀⠀⣠⣶⡾⠏⠉⠙⠳⢦⡀⠀⠀⠀⢠⠞⠉⠙⠲⡀⠀\n ⠀⣴⠿⠏⠀⠀⠀⠀⠀  ⠀  ⢳⡀⠀⡏⠀⠀⠀   ⠀  ⢷\n⢠⣟⣋⡀⢀⣀⣀⡀⠀⣀⡀   ⣧⠀⢸⠀⠀⠀       ⡇\n⢸⣯⡭⠁⠸⣛⣟⠆⡴⣻⡲     ⣿  ⣸   Lavde   ⡇\n ⣟⣿⡭⠀⠀⠀⠀⠀⢱⠀⠀      ⣿  ⢹⠀          ⡇\n  ⠙⢿⣯⠄⠀⠀|__|⠀⠀   ⡿ ⠀⡇⠀⠀⠀⠀    ⡼\n⠀⠀⠀⠹⣶⠆⠀⠀⠀⠀⠀⡴⠃⠀   ⠘⠤⣄⣠⠞⠀\n⠀⠀⠀⠀⢸⣷⡦⢤⡤⢤⣞⣁⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀\n⠀⢀⣤⣴⣿⣏⠁⠀⠀⠸⣏⢯⣷⣖⣦⡀⠀⠀⠀⠀⠀⠀\n⢀⣾⣽⣿⣿⣿⣿⠛⢲⣶⣾⢉⡷⣿⣿⠵⣿⠀⠀⠀⠀⠀⠀\n⣼⣿⠍⠉⣿⡭⠉⠙⢺⣇⣼⡏⠀⠀ ⠀⣄⢸⠀⠀⠀⠀⠀⠀',
    '⠀⠀⠀⣠⣶⡾⠏⠉⠙⠳⢦⡀⠀⠀⠀⢠⠞⠉⠙⠲⡀⠀\n ⠀⣴⠿⠏⠀⠀     ⠀   ⢳⡀⠀⡏⠀⠀    ⠀  ⢷\n⢠⣟⣋⡀⢀⣀⣀⡀⠀⣀⡀   ⣧⠀⢸⠀⠀⠀⠀      ⡇\n⢸⣯⡭⠁⠸⣛⣟⠆⡴⣻⡲    ⣿  ⣸   Pehli   ⡇\n ⣟⣿⡭⠀⠀⠀⠀⠀⢱⠀⠀     ⣿  ⢹⠀           ⡇\n  ⠙⢿⣯⠄⠀⠀(P)⠀⠀     ⡿ ⠀⡇⠀⠀⠀⠀    ⡼\n⠀⠀⠀⠹⣶⠆⠀⠀⠀⠀⠀⡴⠃⠀   ⠘⠤⣄⣠⠞⠀\n⠀⠀⠀⠀⢸⣷⡦⢤⡤⢤⣞⣁⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀\n⠀⢀⣤⣴⣿⣏⠁⠀⠀⠸⣏⢯⣷⣖⣦⡀⠀⠀⠀⠀⠀⠀\n⢀⣾⣽⣿⣿⣿⣿⠛⢲⣶⣾⢉⡷⣿⣿⠵⣿⠀⠀⠀⠀⠀⠀\n⣼⣿⠍⠉⣿⡭⠉⠙⢺⣇⣼⡏⠀⠀ ⠀⣄⢸⠀⠀⠀⠀⠀⠀',
    '⠀⠀⠀⣠⣶⡾⠏⠉⠙⠳⢦⡀⠀⠀⠀⢠⠞⠉⠙⠲⡀⠀\n ⠀⣴⠿⠏⠀⠀     ⠀   ⢳⡀⠀⡏⠀⠀    ⠀  ⢷\n⢠⣟⣋⡀⢀⣀⣀⡀⠀⣀⡀   ⣧⠀⢸⠀   ⠀     ⡇\n⢸⣯⡭⠁⠸⣛⣟⠆⡴⣻⡲    ⣿  ⣸  Fursat  ⡇\n ⣟⣿⡭⠀⠀⠀⠀⠀⢱⠀        ⣿  ⢹⠀          ⡇\n  ⠙⢿⣯⠄⠀⠀⠀__ ⠀  ⠀   ⡿ ⠀⡇⠀⠀⠀⠀    ⡼\n⠀⠀⠀⠹⣶⠆⠀⠀⠀⠀⠀⡴⠃⠀   ⠘⠤⣄⣠⠞⠀\n⠀⠀⠀⠀⢸⣷⡦⢤⡤⢤⣞⣁⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀\n⠀⢀⣤⣴⣿⣏⠁⠀⠀⠸⣏⢯⣷⣖⣦⡀⠀⠀⠀⠀⠀⠀\n⢀⣾⣽⣿⣿⣿⣿⠛⢲⣶⣾⢉⡷⣿⣿⠵⣿⠀⠀⠀⠀⠀⠀\n⣼⣿⠍⠉⣿⡭⠉⠙⢺⣇⣼⡏⠀⠀ ⠀⣄⢸⠀⠀⠀⠀⠀⠀',
    '⠀⠀⠀⣠⣶⡾⠏⠉⠙⠳⢦⡀⠀⠀⠀⢠⠞⠉⠙⠲⡀⠀\n ⠀⣴⠿⠏⠀⠀⠀⠀⠀      ⢳⡀⠀⡏⠀⠀    ⠀  ⢷\n⢠⣟⣋⡀⢀⣀⣀⡀⠀⣀⡀   ⣧⠀⢸⠀⠀ ⠀      ⡇\n⢸⣯⡭⠁⠸⣛⣟⠆⡴⣻⡲    ⣿  ⣸  Meeee   ⡇\n ⣟⣿⡭⠀⠀⠀⠀⠀⢱⠀⠀       ⣿  ⢹⠀          ⡇\n  ⠙⢿⣯⠄⠀⠀|__| ⠀    ⡿ ⠀⡇⠀⠀⠀⠀    ⡼\n⠀⠀⠀⠹⣶⠆⠀⠀⠀⠀⠀⡴⠃⠀   ⠘⠤⣄⣠⠞⠀\n⠀⠀⠀⠀⢸⣷⡦⢤⡤⢤⣞⣁⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀\n⠀⢀⣤⣴⣿⣏⠁⠀⠀⠸⣏⢯⣷⣖⣦⡀⠀⠀⠀⠀⠀⠀\n⢀⣾⣽⣿⣿⣿⣿⠛⢲⣶⣾⢉⡷⣿⣿⠵⣿⠀⠀⠀⠀⠀⠀\n⣼⣿⠍⠉⣿⡭⠉⠙⢺⣇⣼⡏⠀⠀ ⠀⣄⢸⠀⠀⠀⠀⠀⠀',
    '⠀⠀⠀⣠⣶⡾⠏⠉⠙⠳⢦⡀⠀⠀⠀⢠⠞⠉⠙⠲⡀⠀\n ⠀⣴⠿⠏⠀⠀⠀⠀   ⠀  ⠀⢳⡀⠀⡏⠀⠀       ⢷\n⢠⣟⣋⡀⢀⣀⣀⡀⠀⣀⡀   ⣧⠀⢸⠀  ⠀       ⡇\n⢸⣯⡭⠁⠸⣛⣟⠆⡴⣻⡲   ⣿  ⣸   Nikal   ⡇\n ⣟⣿⡭⠀⠀⠀⠀⠀⢱⠀       ⣿  ⢹⠀           ⡇\n  ⠙⢿⣯⠄⠀⠀lodu⠀⠀   ⡿ ⠀⡇⠀⠀⠀⠀   ⡼\n⠀⠀⠀⠹⣶⠆⠀⠀⠀⠀⠀  ⡴⠃⠀   ⠘⠤⣄⣠⠞⠀\n⠀⠀⠀⠀⢸⣷⡦⢤⡤⢤⣞⣁⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀\n⠀⢀⣤⣴⣿⣏⠁⠀⠀⠸⣏⢯⣷⣖⣦⡀⠀⠀⠀⠀⠀⠀\n⢀⣾⣽⣿⣿⣿⣿⠛⢲⣶⣾⢉⡷⣿⣿⠵⣿⠀⠀⠀⠀⠀⠀\n⣼⣿⠍⠉⣿⡭⠉⠙⢺⣇⣼⡏⠀⠀ ⠀⣄⢸⠀'
];

registerAnimatedEmojiCommand({
    pattern: 'nikal',
    react: '🗿',
    initial: 'KHANX-AI🗿',
    frames: NIKAL_FRAMES,
    delayMs: 500
});
