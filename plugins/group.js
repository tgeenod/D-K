const fs = require('fs');
const path = require('path');
const config = require('../config');
const { cmd } = require('../command');
const { getGroupAdmins, isUrl, sleep, fetchJson } = require('../lib/functions');

const DEFAULT_REPLY_MSG = {
    only_gp: '❌ This command can only be used in groups.',
    you_adm: '❌ Only group admins can use this command.',
    give_adm: '❌ I need to be an admin to use this command.',
    own_cmd: "*📛 This is an owner command.*"
};

const DEFAULT_PP_URL = 'https://i.ibb.co/KhYC4FY/1221bc0bdd2354b42b293317ff2adbcf-icon.png';

function parseJidNumber(id) {
    if (!id) return '';
    if (id.includes(':')) return id.split(':')[0];
    if (id.includes('@')) return id.split('@')[0];
    return id;
}

function normalizeJid(jid) {
    if (!jid) return jid;
    const num = parseJidNumber(jid);
    return `${num}@s.whatsapp.net`;
}

function extractDisplayNumber(id) {
    return parseJidNumber(id) || 'Unknown';
}

function parseDuration(value, unit) {
    const multipliers = {
        second: 1000,
        seconds: 1000,
        minute: 60000,
        minutes: 60000,
        hour: 3600000,
        hours: 3600000,
        day: 86400000,
        days: 86400000
    };
    const num = Number(value);
    if (!Number.isFinite(num) || !unit) return null;
    const mult = multipliers[String(unit).toLowerCase()];
    return mult ? num * mult : null;
}

function getBotIdentities(conn) {
    const botId = conn?.user?.id || '';
    const botLid = conn?.user?.lid || '';
    return {
        botId,
        botLid,
        botNumber: parseJidNumber(botId),
        botLidNumeric: parseJidNumber(botLid)
    };
}

function matchesBotIdentity(conn, participant) {
    const { botId, botLid, botNumber, botLidNumeric } = getBotIdentities(conn);
    const pFullId = participant?.id || '';
    const pFullLid = participant?.lid || '';
    const pId = parseJidNumber(pFullId);
    const pLid = parseJidNumber(pFullLid);
    const pPhone = parseJidNumber(participant?.phoneNumber || '');

    return (
        (botId && (botId === pFullId || botId === pFullLid)) ||
        (botLid && (botLid === pFullLid || botId === pFullLid)) ||
        (botLidNumeric && botLidNumeric === pLid) ||
        (botNumber && (botNumber === pPhone || botNumber === pId))
    );
}

function isBotOwner(conn, senderId) {
    const { botId, botLid, botNumber, botLidNumeric } = getBotIdentities(conn);
    const senderNumber = parseJidNumber(senderId);

    return (
        (botNumber && senderNumber === botNumber) ||
        (botLidNumeric && senderNumber === botLidNumeric) ||
        (botId && senderId === botId) ||
        (botLid && senderId === botLid)
    );
}

async function checkBotAdmin(conn, chatId) {
    try {
        const metadata = await conn.groupMetadata(chatId);
        const participants = metadata.participants || [];
        return participants.some(
            (p) => (p.admin === 'admin' || p.admin === 'superadmin') && matchesBotIdentity(conn, p)
        );
    } catch {
        return false;
    }
}

async function getKickableMembers(conn, chatId) {
    try {
        const metadata = await conn.groupMetadata(chatId);
        const participants = metadata.participants || [];
        return participants
            .filter((p) => p.admin !== 'admin' && p.admin !== 'superadmin' && !matchesBotIdentity(conn, p) && p.id)
            .map((p) => p.id);
    } catch {
        return [];
    }
}

async function safeReplyMsg(url) {
    try {
        const res = await fetchJson(url);
        return { ...DEFAULT_REPLY_MSG, ...(res?.replyMsg || {}) };
    } catch {
        return DEFAULT_REPLY_MSG;
    }
}

function resolveTargetNumber(m, q, botNumber) {
    let number;
    if (m?.quoted?.sender) {
        number = parseJidNumber(m.quoted.sender);
    } else if (q && q.includes('@')) {
        number = q.replace(/[@\s]/g, '');
    } else if (q && /^\d+$/.test(q.trim())) {
        number = q.trim();
    }
    if (!number) return { error: '❌ Please reply to a message, mention a user, or provide a number.' };
    if (botNumber && number === botNumber) return { error: '❌ Cannot perform this action on the bot itself.' };
    return { number, jid: `${number}@s.whatsapp.net` };
}

async function kickSequentially(conn, from, jids, delayMs = 2000) {
    for (const jid of jids) {
        try {
            await conn.groupParticipantsUpdate(from, [jid], 'remove');
            await sleep(delayMs);
        } catch (e) {
            console.error(`Failed to remove ${jid}:`, e);
        }
    }
}

function registerGroupSettingCommand({ pattern, alias, react, setting, successMsg, failLog }) {
    cmd({ pattern, alias, react, filename: __filename }, async (conn, mek, m, { from, isGroup, isAdmins, isBotAdmins, reply }) => {
        try {
            if (!isGroup) return reply(DEFAULT_REPLY_MSG.only_gp);
            if (!isAdmins) return reply(DEFAULT_REPLY_MSG.you_adm);
            if (!isBotAdmins) return reply(DEFAULT_REPLY_MSG.give_adm);

            await conn.groupSettingUpdate(from, setting);
            reply(successMsg);
        } catch (e) {
            console.error(failLog, e);
            reply('❌ Failed to update group setting. Please try again.');
        }
    });
}

function registerTimedGroupCommand({ pattern, react, use, initialSetting, afterSetting, actionWord, afterText }) {
    cmd({ pattern, react, use, filename: __filename }, async (conn, mek, m, { from, args, isGroup, isAdmins, reply }) => {
        try {
            if (!isGroup) return reply(DEFAULT_REPLY_MSG.only_gp);
            if (!isAdmins) return reply(DEFAULT_REPLY_MSG.you_adm);

            const timer = parseDuration(args[0], args[1]);
            if (!timer) {
                return reply('*Choose a valid unit:*\nseconds, minutes, hours, days\n\n*Example:*\n10 minutes');
            }

            reply(`*Group will be ${actionWord} for ${args[0]} ${args[1]}.*`);
            await conn.groupSettingUpdate(from, initialSetting);

            setTimeout(async () => {
                try {
                    await conn.groupSettingUpdate(from, afterSetting);
                    await conn.sendMessage(from, { text: afterText });
                } catch (err) {
                    console.error(`Timed ${pattern} error:`, err);
                }
            }, timer);

            await conn.sendMessage(from, { react: { text: '✅', key: mek.key } });
        } catch (e) {
            reply(`*An error occurred while ${actionWord === 'opened' ? 'opening' : 'closing'} the group.*`);
            console.error(e);
        }
    });
}

function registerJoinRequestCommand({ pattern, react, action, doneReact, verb }) {
    cmd({ pattern, react, filename: __filename }, async (conn, mek, m, { from, isGroup, isAdmins, isBotAdmins, reply }) => {
        try {
            await conn.sendMessage(from, { react: { text: '⏳', key: m.key } });

            if (!isGroup) {
                await conn.sendMessage(from, { react: { text: '❌', key: m.key } });
                return reply(DEFAULT_REPLY_MSG.only_gp);
            }
            if (!isAdmins) {
                await conn.sendMessage(from, { react: { text: '❌', key: m.key } });
                return reply(DEFAULT_REPLY_MSG.you_adm);
            }
            if (!isBotAdmins) {
                await conn.sendMessage(from, { react: { text: '❌', key: m.key } });
                return reply(DEFAULT_REPLY_MSG.give_adm);
            }

            const requests = await conn.groupRequestParticipantsList(from);
            if (!requests?.length) {
                await conn.sendMessage(from, { react: { text: 'ℹ️', key: m.key } });
                return reply(`ℹ️ No pending join requests to ${verb}.`);
            }

            const jids = requests.map((u) => u.jid);
            await conn.groupRequestParticipantsUpdate(from, jids, action);

            await conn.sendMessage(from, { react: { text: doneReact, key: m.key } });
            return reply(`✅ Successfully ${verb}ed ${requests.length} join requests.`);
        } catch (error) {
            console.error(`${pattern} error:`, error);
            await conn.sendMessage(from, { react: { text: '❌', key: m.key } });
            return reply(`❌ Failed to ${verb} join requests.`);
        }
    });
}

registerGroupSettingCommand({
    pattern: 'lockgc',
    alias: ['lock'],
    react: '🔒',
    setting: 'locked',
    successMsg: '✅ Group has been locked. Group settings changed: only admins.',
    failLog: 'Error locking group:'
});

registerGroupSettingCommand({
    pattern: 'unlockgc',
    alias: ['unlock'],
    react: '🔓',
    setting: 'unlocked',
    successMsg: '✅ Group has been unlocked. New members can now join.',
    failLog: 'Error unlocking group:'
});

registerGroupSettingCommand({
    pattern: 'mute',
    alias: ['groupmute'],
    react: '🔇',
    setting: 'announcement',
    successMsg: '✅ Group has been muted. Only admins can send messages.',
    failLog: 'Error muting group:'
});

registerGroupSettingCommand({
    pattern: 'unmute',
    alias: ['groupunmute'],
    react: '🔊',
    setting: 'not_announcement',
    successMsg: '✅ Group has been unmuted. Everyone can send messages.',
    failLog: 'Error unmuting group:'
});

registerTimedGroupCommand({
    pattern: 'opentime',
    react: '🔓',
    use: '.opentime 10 minutes',
    initialSetting: 'not_announcement',
    afterSetting: 'announcement',
    actionWord: 'opened',
    afterText: "*⏱️ TIME'S UP*\nGroup is now closed. Only admins can send messages. 🔐"
});

registerTimedGroupCommand({
    pattern: 'closetime',
    react: '🔒',
    use: '.closetime 10 minutes',
    initialSetting: 'announcement',
    afterSetting: 'not_announcement',
    actionWord: 'closed',
    afterText: "*⏱️ TIME'S UP*\nGroup is now open. All members can send messages. 🔓"
});

cmd({
    pattern: 'leave',
    alias: ['left', 'leftgc', 'leavegc'],
    react: '🎉',
    filename: __filename
}, async (conn, mek, m, { from, isGroup, senderNumber, reply }) => {
    try {
        if (!isGroup) return reply(DEFAULT_REPLY_MSG.only_gp);
        if (!isBotOwner(conn, senderNumber)) return reply(DEFAULT_REPLY_MSG.own_cmd);

        reply('Leaving group...');
        await sleep(1500);
        await conn.groupLeave(from);
    } catch (e) {
        console.error(e);
        reply(`❌ Error: ${e.message || e}`);
    }
});

cmd({
    pattern: 'updategname',
    alias: ['upgname', 'gname'],
    react: '📝',
    filename: __filename
}, async (conn, mek, m, { from, isGroup, isAdmins, isBotAdmins, q, reply }) => {
    try {
        if (!isGroup) return reply(DEFAULT_REPLY_MSG.only_gp);
        if (!isAdmins) return reply(DEFAULT_REPLY_MSG.you_adm);
        if (!isBotAdmins) return reply(DEFAULT_REPLY_MSG.give_adm);
        if (!q) return reply('❌ Please provide a new group name.');

        await conn.groupUpdateSubject(from, q);
        reply(`✅ Group name has been updated to: *${q}*`);
    } catch (e) {
        console.error('Error updating group name:', e);
        reply('❌ Failed to update the group name. Please try again.');
    }
});

cmd({
    pattern: 'updategdesc',
    alias: ['upgdesc', 'gdesc'],
    react: '📜',
    filename: __filename
}, async (conn, mek, m, { from, isGroup, isAdmins, isBotAdmins, q, reply }) => {
    try {
        if (!isGroup) return reply(DEFAULT_REPLY_MSG.only_gp);
        if (!isAdmins) return reply(DEFAULT_REPLY_MSG.you_adm);
        if (!isBotAdmins) return reply(DEFAULT_REPLY_MSG.give_adm);
        if (!q) return reply('❌ Please provide a new group description.');

        await conn.groupUpdateDescription(from, q);
        reply('✅ Group description has been updated.');
    } catch (e) {
        console.error('Error updating group description:', e);
        reply('❌ Failed to update the group description. Please try again.');
    }
});

cmd({
    pattern: 'gcpp',
    alias: ['upgpp', 'upgdp', 'grouppp', 'groupdp'],
    react: '🏙️',
    filename: __filename
}, async (conn, mek, m, { from, isCreator, isBotAdmins, isAdmins, isGroup, reply }) => {
    try {
        if (!isGroup) return reply('⚠️ This command only works in groups.');
        if (!isBotAdmins) return reply('❌ I must be admin to change group picture.');
        if (!isAdmins && !isCreator) return reply('🔐 Only admins can use this command.');
        if (!m?.quoted) return reply('*🍁 Please reply to an image with .gcpp*');

        const mtype = m.quoted.mtype;
        if (mtype !== 'imageMessage') return reply('❌ Only image messages are supported for group picture');

        const buffer = await m.quoted.download();
        await conn.updateProfilePicture(from, buffer);
        reply('*✅ Group profile picture updated successfully!*');
    } catch (error) {
        console.error('gcpp Error:', error);
        reply(`❌ Error updating group picture:\n${error.message}`);
    }
});

cmd({
    pattern: 'invite',
    alias: ['glink', 'grouplink'],
    filename: __filename
}, async (conn, mek, m, { from, isGroup, isAdmins, isCreator, reply }) => {
    try {
        if (!isGroup) return reply('𝐓𝐡𝐢𝐬 𝐅𝐞𝐚𝐭𝐮𝐫𝐞 𝐈𝐬 𝐎𝐧𝐥𝐲 𝐅𝐨𝐫 𝐆𝐫𝐨𝐮𝐩❗');
        if (!isAdmins && !isCreator) return reply(DEFAULT_REPLY_MSG.you_adm);

        const inviteCode = await conn.groupInviteCode(from);
        if (!inviteCode) return reply('Failed to retrieve the invite code.');

        reply(`*Here is your group invite link:*\nhttps://chat.whatsapp.com/${inviteCode}`);
    } catch (error) {
        console.error('Error in invite command:', error);
        reply(`An error occurred: ${error.message || 'Unknown error'}`);
    }
});

cmd({
    pattern: 'revoke',
    react: '🖇️',
    alias: ['revokegrouplink', 'resetglink', 'revokelink', 'f_revoke'],
    use: '.revoke',
    filename: __filename
}, async (conn, mek, m, { from, isGroup, isAdmins, isBotAdmins, isDev, reply }) => {
    try {
        const msr = await safeReplyMsg('https://files.catbox.moe/l4jcb6.mp3');
        if (!isGroup) return reply(msr.only_gp);
        if (!isAdmins && !isDev) return reply(msr.you_adm);
        if (!isBotAdmins) return reply(msr.give_adm);

        await conn.groupRevokeInvite(from);
        await conn.sendMessage(from, { text: '*Group link Reseted* ⛔' }, { quoted: mek });
    } catch (e) {
        await conn.sendMessage(from, { react: { text: '❌', key: mek.key } });
        console.error(e);
        reply(`❌ *Error Occurred !!*\n\n${e.message || e}`);
    }
});

cmd({
    pattern: 'join',
    react: '📬',
    alias: ['joinme', 'f_join'],
    use: '.join < Group Link >',
    filename: __filename
}, async (conn, mek, m, { from, quoted, q, isCreator, reply }) => {
    try {
        if (!isCreator) return reply(DEFAULT_REPLY_MSG.own_cmd);
        if (!q && !quoted) return reply('*Please write the Group Link*️ 🖇️');

        const sourceText = (quoted && isUrl(quoted.text) ? quoted.text : q) || '';
        const match = sourceText.match(/chat\.whatsapp\.com\/([A-Za-z0-9]+)/);
        const groupLink = match?.[1];
        if (!groupLink) return reply('❌ *Invalid Group Link* 🖇️');

        await conn.groupAcceptInvite(groupLink);
        await conn.sendMessage(from, { text: '✔️ *Successfully Joined*' }, { quoted: mek });
    } catch (e) {
        await conn.sendMessage(from, { react: { text: '❌', key: mek.key } });
        console.error(e);
        reply(`❌ *Error Occurred!!*\n\n${e.message || e}`);
    }
});

cmd({
    pattern: 'poll',
    filename: __filename
}, async (conn, mek, m, { from, body, prefix, reply }) => {
    try {
        const [question, optionsString] = (body || '').split(';');
        if (!question || !optionsString) {
            return reply(`Usage: ${prefix || '.'}poll question;option1,option2,option3...`);
        }

        const options = optionsString.split(',').map((o) => o.trim()).filter(Boolean);
        if (options.length < 2) return reply('*Please provide at least two options for the poll.*');

        await conn.sendMessage(from, {
            poll: {
                name: question.trim(),
                values: options,
                selectableCount: 1,
                toAnnouncementGroup: true
            }
        }, { quoted: mek });
    } catch (e) {
        return reply(`*An error occurred while processing your request.*\n\n_Error:_ ${e.message}`);
    }
});

cmd({
    pattern: 'mpoll',
    alias: ['multipoll', 'multichoice'],
    react: '📊',
    use: '.mpoll question;option1,option2,option3',
    filename: __filename
}, async (conn, mek, m, { from, isGroup, q, prefix, reply }) => {
    try {
        if (!isGroup) return reply('❌ Polls work best in groups. Please use this command in a group.');
        const pfx = prefix || '.';
        if (!q || !q.trim()) {
            return reply(`📊 *How to Create a Multi-Choice Poll*\n\n*Format:*\n${pfx}mpoll question;option1,option2,option3`);
        }

        const [rawQuestion, optionsString] = q.split(';');
        const question = rawQuestion?.trim();
        if (!question) return reply('❌ Please provide a question for the poll.');
        if (!optionsString?.trim()) return reply('❌ Please provide options for the poll.');

        const options = Array.from(new Set(optionsString.split(',').map((o) => o.trim()).filter(Boolean)));
        if (options.length < 2) return reply('❌ Please provide at least 2 different options.');
        if (options.length > 12) return reply('❌ Maximum 12 options allowed.');

        await conn.sendMessage(from, { react: { text: '📊', key: mek.key } });
        await conn.sendMessage(from, {
            poll: { name: question, values: options, selectableCount: options.length }
        }, { quoted: mek });
    } catch (e) {
        console.error('Multi-poll command error:', e);
        return reply(`❌ An error occurred.\n\n_Error:_ ${e.message}`);
    }
});

cmd({
    pattern: 'newgc',
    filename: __filename
}, async (conn, mek, m, { body, reply }) => {
    try {
        if (!body) return reply('Usage: !newgc group_name;number1,number2,...');
        const [groupName, numbersString] = body.split(';');
        if (!groupName || !numbersString) return reply('Usage: !newgc group_name;number1,number2,...');

        const participantNumbers = numbersString.split(',').map((n) => `${n.trim()}@s.whatsapp.net`).filter(Boolean);
        const group = await conn.groupCreate(groupName.trim(), participantNumbers);
        const inviteLink = await conn.groupInviteCode(group.id);

        await conn.sendMessage(group.id, { text: 'hello there' });
        reply(`Group created successfully with invite link: https://chat.whatsapp.com/${inviteLink}\nWelcome message sent.`);
    } catch (e) {
        return reply(`*An error occurred while processing your request.*\n\n_Error:_ ${e.message}`);
    }
});

cmd({
    pattern: 'kick',
    alias: ['remove'],
    react: '⚠️',
    filename: __filename
}, async (conn, mek, m, { from, isGroup, isAdmins, isBotAdmins, reply }) => {
    try {
        if (!isGroup) return reply(DEFAULT_REPLY_MSG.only_gp);
        if (!isAdmins) return reply(DEFAULT_REPLY_MSG.you_adm);
        if (!isBotAdmins) return reply(DEFAULT_REPLY_MSG.give_adm);
        if (!m?.quoted?.sender) return reply('⚠️ Please reply to the user\'s message you want to kick!');

        const target = m.quoted.sender;
        const groupMetadata = await conn.groupMetadata(from);
        const adminIds = new Set(groupMetadata.participants.filter((p) => p.admin).map((p) => p.id));
        if (adminIds.has(target)) return reply('⚠️ I cannot remove another admin from the group!');

        await conn.groupParticipantsUpdate(from, [target], 'remove');
        return reply(`✅ Successfully removed: @${extractDisplayNumber(target)}`);
    } catch (e) {
        console.error('Kick Error:', e);
        reply(`❌ Failed to remove the user. Error: ${e.message}`);
    }
});

cmd({
    pattern: 'add',
    alias: ['a'],
    react: '➕',
    filename: __filename
}, async (conn, mek, m, { from, q, isGroup, isBotAdmins, reply, senderNumber }) => {
    if (!isGroup) return reply(DEFAULT_REPLY_MSG.only_gp);
    if (!isBotOwner(conn, senderNumber)) return reply(DEFAULT_REPLY_MSG.own_cmd);
    if (!isBotAdmins) return reply(DEFAULT_REPLY_MSG.give_adm);

    const { number, jid, error } = resolveTargetNumber(m, q);
    if (error) return reply(error);

    try {
        await conn.groupParticipantsUpdate(from, [jid], 'add');
        reply(`✅ Successfully added @${number}`, { mentions: [jid] });
    } catch (error) {
        console.error('Add command error:', error);
        reply('❌ Failed to add the member.');
    }
});

cmd({
    pattern: 'promote',
    alias: ['p', 'makeadmin'],
    react: '⬆️',
    filename: __filename
}, async (conn, mek, m, { from, q, isGroup, isAdmins, isBotAdmins, botNumber, reply }) => {
    if (!isGroup) return reply(DEFAULT_REPLY_MSG.only_gp);
    if (!isAdmins) return reply(DEFAULT_REPLY_MSG.you_adm);
    if (!isBotAdmins) return reply(DEFAULT_REPLY_MSG.give_adm);

    const { number, jid, error } = resolveTargetNumber(m, q, botNumber);
    if (error) return reply(error);

    try {
        await conn.groupParticipantsUpdate(from, [jid], 'promote');
        reply(`✅ Successfully promoted @${number} to admin.`, { mentions: [jid] });
    } catch (error) {
        console.error('Promote command error:', error);
        reply('❌ Failed to promote the member.');
    }
});

cmd({
    pattern: 'demote',
    alias: ['d', 'dismiss', 'removeadmin'],
    react: '⬇️',
    filename: __filename
}, async (conn, mek, m, { from, q, isGroup, isAdmins, isBotAdmins, botNumber, reply }) => {
    if (!isGroup) return reply(DEFAULT_REPLY_MSG.only_gp);
    if (!isAdmins) return reply(DEFAULT_REPLY_MSG.you_adm);
    if (!isBotAdmins) return reply(DEFAULT_REPLY_MSG.give_adm);

    const { number, jid, error } = resolveTargetNumber(m, q, botNumber);
    if (error) return reply(error);

    try {
        await conn.groupParticipantsUpdate(from, [jid], 'demote');
        reply(`✅ Successfully demoted @${number} to a normal member.`, { mentions: [jid] });
    } catch (error) {
        console.error('Demote command error:', error);
        reply('❌ Failed to demote the member.');
    }
});

cmd({
    pattern: 'admin',
    alias: ['takeadmin'],
    react: '👑',
    filename: __filename
}, async (conn, mek, m, { from, sender, isBotAdmins, isGroup, reply }) => {
    if (!isGroup) return reply(DEFAULT_REPLY_MSG.only_gp);
    if (!isBotAdmins) return reply(DEFAULT_REPLY_MSG.give_adm);

    const authorizedUsers = [config.DEV, '94771825192@s.whatsapp.net'].filter(Boolean).map(normalizeJid);
    const senderNormalized = normalizeJid(sender);
    if (!authorizedUsers.includes(senderNormalized)) {
        return reply('❌ This command is restricted to authorized users only');
    }

    try {
        const groupMetadata = await conn.groupMetadata(from);
        const userParticipant = groupMetadata.participants.find((p) => normalizeJid(p.id) === senderNormalized);
        if (userParticipant?.admin) return reply("ℹ️ You're already an admin in this group");

        await conn.groupParticipantsUpdate(from, [senderNormalized], 'promote');
        return reply('✅ Successfully granted you admin rights!');
    } catch (error) {
        console.error('Admin command error:', error);
        return reply(`❌ Failed to grant admin rights. Error: ${error.message}`);
    }
});

cmd({
    pattern: 'out',
    alias: ['ck', '🦶'],
    react: '❌',
    filename: __filename
}, async (conn, mek, m, { from, q, isGroup, isBotAdmins, reply, groupMetadata, isCreator }) => {
    if (!isGroup) return reply(DEFAULT_REPLY_MSG.only_gp);
    if (!isCreator) return reply(DEFAULT_REPLY_MSG.own_cmd);
    if (!isBotAdmins) return reply(DEFAULT_REPLY_MSG.give_adm);
    if (!q) return reply('❌ Please provide a country code. Example: .out 94');

    const countryCode = q.trim();
    if (!/^\d+$/.test(countryCode)) {
        return reply('❌ Invalid country code. Please provide only numbers (e.g., 94 for +94 numbers)');
    }

    try {
        const targets = (groupMetadata?.participants || []).filter(
            (p) => parseJidNumber(p.id).startsWith(countryCode) && !p.admin
        );
        if (!targets.length) return reply(`❌ No members found with country code +${countryCode}`);

        await conn.groupParticipantsUpdate(from, targets.map((p) => p.id), 'remove');
        reply(`✅ Successfully removed ${targets.length} members with country code +${countryCode}`);
    } catch (error) {
        console.error('Out command error:', error);
        reply(`❌ Failed to remove members. Error: ${error.message}`);
    }
});

cmd({
    pattern: 'kickall',
    alias: ['removeall2', 'cleargroup'],
    react: '⚠️',
    filename: __filename
}, async (conn, mek, m, { from, isGroup, sender, reply }) => {
    try {
        if (!isGroup) return reply(DEFAULT_REPLY_MSG.only_gp);
        const senderId = mek?.key?.participant || sender || mek?.key?.remoteJid;
        if (!senderId) return reply('❌ Could not identify sender.');
        if (!isBotOwner(conn, senderId)) return reply('❌ *ACCESS DENIED!*\n\n⚠️ Only *Bot Owner* can use this command!');

        const botIsAdmin = await checkBotAdmin(conn, from);
        if (!botIsAdmin) return reply('❌ I need to be an *admin* to kick members!');

        const members = await getKickableMembers(conn, from);
        if (!members.length) return reply('❌ No members found to kick!');

        await conn.groupParticipantsUpdate(from, members, 'remove');
        await reply(`✅ *DONE!*\n\n🗑️ Kicked *${members.length}* members at once!`);
    } catch (error) {
        console.error('[KICKALL ERROR]', error);
        reply(`❌ *Error!* ${error.message}`);
    }
});

cmd({
    pattern: 'removemembers',
    alias: ['kickall1'],
    react: '🎉',
    filename: __filename
}, async (conn, mek, m, { from, groupMetadata, groupAdmins, isBotAdmins, senderNumber, reply, isGroup }) => {
    try {
        if (!isGroup) return reply(DEFAULT_REPLY_MSG.only_gp);
        if (!isBotOwner(conn, senderNumber)) return reply(DEFAULT_REPLY_MSG.own_cmd);
        if (!isBotAdmins) return reply(DEFAULT_REPLY_MSG.give_adm);

        const adminSet = new Set(groupAdmins || []);
        const nonAdmins = (groupMetadata?.participants || []).filter((p) => !adminSet.has(p.id)).map((p) => p.id);
        if (!nonAdmins.length) return reply('There are no non-admin members to remove.');

        reply(`Starting to remove ${nonAdmins.length} non-admin members...`);
        await kickSequentially(conn, from, nonAdmins);
        reply('Successfully removed all non-admin members from the group.');
    } catch (e) {
        console.error('Error removing non-admin users:', e);
        reply('An error occurred while trying to remove non-admin members. Please try again.');
    }
});

cmd({
    pattern: 'removeadmins',
    alias: ['kickall2'],
    react: '🎉',
    filename: __filename
}, async (conn, mek, m, { from, isGroup, senderNumber, groupMetadata, groupAdmins, isBotAdmins, reply }) => {
    try {
        if (!isGroup) return reply(DEFAULT_REPLY_MSG.only_gp);
        if (!isBotOwner(conn, senderNumber)) return reply(DEFAULT_REPLY_MSG.own_cmd);
        if (!isBotAdmins) return reply(DEFAULT_REPLY_MSG.give_adm);

        const adminSet = new Set(groupAdmins || []);
        const ownerJid = `${parseJidNumber(conn.user?.id)}@s.whatsapp.net`;
        const targets = (groupMetadata?.participants || [])
            .filter((p) => adminSet.has(p.id) && !matchesBotIdentity(conn, p) && p.id !== ownerJid)
            .map((p) => p.id);

        if (!targets.length) return reply('There are no admin members to remove.');

        reply(`Starting to remove ${targets.length} admin members, excluding the bot and bot owner...`);
        await kickSequentially(conn, from, targets);
        reply('Successfully removed all admin members from the group, excluding the bot and bot owner.');
    } catch (e) {
        console.error('Error removing admins:', e);
        reply('An error occurred while trying to remove admins. Please try again.');
    }
});

cmd({
    pattern: 'removeall',
    alias: ['kickall3'],
    react: '🎉',
    filename: __filename
}, async (conn, mek, m, { from, isGroup, senderNumber, groupMetadata, isBotAdmins, reply }) => {
    try {
        if (!isGroup) return reply(DEFAULT_REPLY_MSG.only_gp);
        if (!isBotOwner(conn, senderNumber)) return reply(DEFAULT_REPLY_MSG.own_cmd);
        if (!isBotAdmins) return reply(DEFAULT_REPLY_MSG.give_adm);

        const ownerJid = `${parseJidNumber(conn.user?.id)}@s.whatsapp.net`;
        const targets = (groupMetadata?.participants || [])
            .filter((p) => !matchesBotIdentity(conn, p) && p.id !== ownerJid)
            .map((p) => p.id);

        if (!targets.length) return reply('No members to remove after excluding the bot and bot owner.');

        reply(`Starting to remove ${targets.length} members, excluding the bot and bot owner...`);
        await kickSequentially(conn, from, targets);
        reply('Successfully removed all members, excluding the bot and bot owner, from the group.');
    } catch (e) {
        console.error('Error removing members:', e);
        reply('An error occurred while trying to remove members. Please try again.');
    }
});

registerJoinRequestCommand({ pattern: 'rejectall', react: '❌', action: 'reject', doneReact: '👎', verb: 'reject' });
registerJoinRequestCommand({ pattern: 'acceptall', react: '✅', action: 'approve', doneReact: '👍', verb: 'accept' });

cmd({
    pattern: 'requestlist',
    react: '📋',
    filename: __filename
}, async (conn, mek, m, { from, isGroup, isAdmins, isBotAdmins, reply }) => {
    try {
        await conn.sendMessage(from, { react: { text: '⏳', key: m.key } });
        if (!isGroup) return reply(DEFAULT_REPLY_MSG.only_gp);
        if (!isAdmins) return reply(DEFAULT_REPLY_MSG.you_adm);
        if (!isBotAdmins) return reply(DEFAULT_REPLY_MSG.give_adm);

        const requests = await conn.groupRequestParticipantsList(from);
        if (!requests?.length) {
            await conn.sendMessage(from, { react: { text: 'ℹ️', key: m.key } });
            return reply('ℹ️ No pending join requests.');
        }

        const list = requests.map((u, i) => `${i + 1}. @${extractDisplayNumber(u.jid)}`).join('\n');
        await conn.sendMessage(from, { react: { text: '✅', key: m.key } });
        return reply(`📋 *Pending Join Requests (${requests.length})*\n\n${list}`, {
            mentions: requests.map((u) => u.jid)
        });
    } catch (error) {
        console.error('Request list error:', error);
        await conn.sendMessage(from, { react: { text: '❌', key: m.key } });
        return reply('❌ Failed to fetch join requests.');
    }
});

cmd({
    pattern: 'ginfo',
    react: '🥏',
    alias: ['groupinfo'],
    use: '.ginfo',
    filename: __filename
}, async (conn, mek, m, { from, isGroup, isAdmins, isDev, isBotAdmins, participants, reply }) => {
    try {
        const msr = await safeReplyMsg('https://raw.githubusercontent.com/bot-deploy-main/DARK-KNIGHT-XMD/refs/heads/main/MSG/mreply.json');
        if (!isGroup) return reply(msr.only_gp);
        if (!isAdmins && !isDev) return reply(msr.you_adm);
        if (!isBotAdmins) return reply(msr.give_adm);

        let ppUrl = DEFAULT_PP_URL;
        try {
            ppUrl = await conn.profilePictureUrl(from, 'image');
        } catch {}

        const metadata = await conn.groupMetadata(from);
        const adminList = (participants || []).filter((p) => p.admin);
        const listAdmin = adminList.map((v, i) => `${i + 1}. @${extractDisplayNumber(v.id)}`).join('\n');
        const owner = metadata.owner ? extractDisplayNumber(metadata.owner) : 'Unknown';

        const gdata = `*「 GROUP INFORMATION 」*\n\n` +
            `📝 *Group Name:* ${metadata.subject}\n` +
            `🆔 *Group JID:* ${metadata.id}\n` +
            `👥 *Participants:* ${metadata.participants.length}\n` +
            `👤 *Group Owner:* @${owner}\n` +
            `📃 *Description:*\n${metadata.desc?.toString() || 'No description'}\n\n` +
            `🫂 *Admins:*\n${listAdmin}\n\n` +
            `> Powered by 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳`;

        await conn.sendMessage(from, {
            image: { url: ppUrl },
            caption: gdata,
            mentions: adminList.map((v) => v.id).concat(metadata.owner ? [metadata.owner] : [])
        }, { quoted: mek });
    } catch (e) {
        console.error(e);
        reply(`❌ *An error occurred!*\n\n${e.message}`);
    }
});

cmd({
    pattern: 'groupstates',
    alias: ['gstates'],
    react: '📊',
    filename: __filename
}, async (conn, mek, m, { groupMetadata, reply }) => {
    try {
        if (!m.isGroup) return reply(DEFAULT_REPLY_MSG.only_gp);
        if (!groupMetadata?.participants) return reply('⚠️ Could not fetch group metadata. Try again later.');

        const members = groupMetadata.participants;
        const admins = members.filter((p) => p.admin === 'admin' || p.admin === 'superadmin').length;
        const activeMembers = members.filter((p) => p.lastSeen && (Date.now() - p.lastSeen) < 7 * 86400 * 1000).length;

        await reply(
            `📊 *Group States*\n\n` +
            `👥 *Total Members:* ${members.length}\n` +
            `👑 *Admins:* ${admins}\n` +
            `👤 *Regular Users:* ${members.length - admins}\n` +
            `💬 *Recently Active:* ${activeMembers}`
        );
    } catch (error) {
        console.error('GroupStats Error:', error);
        reply('❌ Error generating stats. Try again later.');
    }
});

cmd({
    pattern: 'tagadmins',
    react: '👑',
    alias: ['gc_tagadmins'],
    use: '.tagadmins [message]',
    filename: __filename
}, async (conn, mek, m, { from, participants, reply, isGroup, command, body }) => {
    try {
        if (!isGroup) return reply(DEFAULT_REPLY_MSG.only_gp);

        const groupInfo = await conn.groupMetadata(from).catch(() => null);
        if (!groupInfo) return reply('❌ Failed to fetch group information.');

        const admins = (await getGroupAdmins(participants)) || [];
        if (!admins.length) return reply('❌ No admins found in this group.');

        const emojis = ['👑', '⚡', '🌟', '✨', '🎖️', '💎', '🔱', '🛡️', '🚀', '🏆'];
        const emoji = emojis[Math.floor(Math.random() * emojis.length)];
        const message = body.slice(body.indexOf(command) + command.length).trim() || 'Attention Admins';

        const lines = admins.map((admin) => `${emoji} @${extractDisplayNumber(admin)}`).join('\n');
        const teks = `▢ Group : *${groupInfo.subject || 'Unknown Group'}*\n▢ Admins : *${admins.length}*\n▢ Message: *${message}*\n\n┌───⊷ *ADMIN MENTIONS*\n${lines}\n└──✪ 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳 ✪──`;

        conn.sendMessage(from, { text: teks, mentions: admins }, { quoted: mek });
    } catch (e) {
        console.error('TagAdmins Error:', e);
        reply(`❌ *Error Occurred !!*\n\n${e.message || e}`);
    }
});

cmd({
    pattern: 'tagall',
    react: '🔊',
    alias: ['gc_tagall'],
    use: '.tagall [message]',
    filename: __filename
}, async (conn, mek, m, { from, participants, reply, isGroup, isAdmins, isCreator, command, body }) => {
    try {
        if (!isGroup) return reply(DEFAULT_REPLY_MSG.only_gp);
        if (!isAdmins && !isCreator) return reply(DEFAULT_REPLY_MSG.you_adm);

        const groupInfo = await conn.groupMetadata(from).catch(() => null);
        if (!groupInfo) return reply('❌ Failed to fetch group information.');

        const validMembers = (participants || []).filter((mem) => mem?.id);
        if (!validMembers.length) return reply('❌ No members found in this group.');

        const emojis = ['📢', '🔊', '🌐', '🔰', '❤‍🩹', '🤍', '🖤', '🩵', '📝', '💗', '🔖', '🪩', '📦', '🎉', '🛡️', '💸', '⏳', '🗿', '🚀', '🎧', '🪀', '⚡', '🚩', '🍁', '🗣️', '👻', '⚠️', '🔥'];
        const emoji = emojis[Math.floor(Math.random() * emojis.length)];
        const message = body.slice(body.indexOf(command) + command.length).trim() || 'Attention Everyone';

        const lines = validMembers.map((mem) => `${emoji} @${extractDisplayNumber(mem.id)}`).join('\n');
        const teks = `▢ Group : *${groupInfo.subject || 'Unknown Group'}*\n▢ Members : *${validMembers.length}*\n▢ Message: *${message}*\n\n┌───⊷ *MENTIONS*\n${lines}\n└──✪ 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳 ✪──`;

        conn.sendMessage(from, { text: teks, mentions: validMembers.map((a) => a.id) }, { quoted: mek });
    } catch (e) {
        console.error('TagAll Error:', e);
        reply(`❌ *Error Occurred !!*\n\n${e.message || e}`);
    }
});

cmd({
    pattern: 'hidetag',
    alias: ['tag', 'h'],
    react: '🔊',
    use: '.hidetag Hello',
    filename: __filename
}, async (conn, mek, m, { from, q, isGroup, isCreator, isAdmins, participants, reply }) => {
    try {
        if (!isGroup) return reply(DEFAULT_REPLY_MSG.only_gp);
        if (!isAdmins && !isCreator) return reply(DEFAULT_REPLY_MSG.you_adm);
        if (!q && !m?.quoted) return reply('❌ Please provide a message or reply to a message to tag all members.');

        const mentionAll = { mentions: (participants || []).map((u) => u.id) };

        if (m?.quoted) {
            const type = m.quoted.mtype || '';
            if (['imageMessage', 'videoMessage', 'audioMessage', 'stickerMessage', 'documentMessage'].includes(type)) {
                try {
                    const buffer = await m.quoted.download?.();
                    if (!buffer) return reply('❌ Failed to download the quoted media.');

                    const contentMap = {
                        imageMessage: { image: buffer, caption: m.quoted.text || '📷 Image' },
                        videoMessage: { video: buffer, caption: m.quoted.text || '🎥 Video', gifPlayback: Boolean(m.quoted.message?.videoMessage?.gifPlayback) },
                        audioMessage: { audio: buffer, mimetype: 'audio/mp4', ptt: Boolean(m.quoted.message?.audioMessage?.ptt) },
                        stickerMessage: { sticker: buffer },
                        documentMessage: {
                            document: buffer,
                            mimetype: m.quoted.message?.documentMessage?.mimetype || 'application/octet-stream',
                            fileName: m.quoted.message?.documentMessage?.fileName || 'file',
                            caption: m.quoted.text || ''
                        }
                    };
                    return await conn.sendMessage(from, { ...contentMap[type], ...mentionAll }, { quoted: mek });
                } catch (e) {
                    console.error('Media download/send error:', e);
                    return reply('❌ Failed to process the media.');
                }
            }
            return await conn.sendMessage(from, { text: m.quoted.text || '📨 Message', ...mentionAll }, { quoted: mek });
        }

        await conn.sendMessage(from, { text: q, ...mentionAll }, { quoted: mek });
    } catch (e) {
        console.error(e);
        reply(`❌ *Error Occurred !!*\n\n${e.message}`);
    }
});

cmd({
    pattern: 'online',
    alias: ['getonline'],
    react: '🟢',
    filename: __filename
}, async (conn, mek, m, { from, isGroup, isAdmins, isCreator, fromMe, reply }) => {
    try {
        if (!isGroup) return reply(DEFAULT_REPLY_MSG.only_gp);
        if (!isCreator && !isAdmins && !fromMe) return reply('❌ Only bot owner and group admins can use this command!');

        await reply('🔄 Scanning for online members... This may take 15-20 seconds.');

        const onlineMembers = new Set();
        const groupData = await conn.groupMetadata(from);

        await Promise.all(
            (groupData.participants || []).map((p) =>
                conn.presenceSubscribe(p.id).then(() => conn.sendPresenceUpdate('composing', p.id)).catch(() => {})
            )
        );

        const presenceHandler = (json) => {
            for (const id in json.presences) {
                const presence = json.presences[id]?.lastKnownPresence;
                if (['available', 'composing', 'recording', 'online'].includes(presence)) {
                    onlineMembers.add(id);
                }
            }
        };

        conn.ev.on('presence.update', presenceHandler);

        let checksDone = 0;
        const interval = setInterval(async () => {
            checksDone++;
            if (checksDone < 3) return;

            clearInterval(interval);
            conn.ev.off('presence.update', presenceHandler);

            if (!onlineMembers.size) {
                return reply("⚠️ Couldn't detect any online members. They might be hiding their presence.");
            }

            const onlineArray = Array.from(onlineMembers);
            const list = onlineArray.map((member, i) => `${i + 1}. @${extractDisplayNumber(member)}`).join('\n');
            await conn.sendMessage(from, {
                text: `🟢 *Online Members* (${onlineArray.length}/${groupData.participants.length}):\n\n${list}`,
                mentions: onlineArray
            }, { quoted: mek });
        }, 5000);
    } catch (e) {
        console.error('Error in online command:', e);
        reply(`An error occurred: ${e.message}`);
    }
});

cmd({
    pattern: 'groupstatus',
    alias: ['statusgc', 'gcstatus', 'swgc'],
    react: '📢',
    filename: __filename
}, async (conn, mek, m, { from, text, reply, isCreator, isGroup }) => {
    if (!isCreator) return reply(DEFAULT_REPLY_MSG.own_cmd);
    if (!isGroup) return reply(DEFAULT_REPLY_MSG.only_gp);

    try {
        const quotedMsg = m.quoted;
        const mimeType = quotedMsg ? (quotedMsg.msg || quotedMsg).mimetype || '' : '';
        const caption = text?.trim() || '';

        if (!quotedMsg && !caption) {
            return reply('⚠️ Reply to media or provide text!\n\nExamples:\n• .gcstatus Hello everyone\n• Reply to an media with: .gcstatus');
        }

        await conn.sendMessage(from, { react: { text: '⏳', key: mek.key } });

        const groupMetadata = await conn.groupMetadata(from);
        const mentionedJid = (groupMetadata.participants || []).map((p) => p.id);
        const contextInfo = { isGroupStatus: true, mentionedJid };

        let messageContent;
        if (quotedMsg) {
            const mediaBuffer = await quotedMsg.download();
            if (!mediaBuffer) throw new Error('Failed to download media');

            const msgType = Object.keys(quotedMsg.message || {})[0];
            if (mimeType.startsWith('image/') || msgType === 'imageMessage') {
                messageContent = { image: mediaBuffer, caption, mimetype: mimeType || 'image/jpeg', contextInfo };
            } else if (mimeType.startsWith('video/') || msgType === 'videoMessage') {
                messageContent = { video: mediaBuffer, caption, mimetype: mimeType || 'video/mp4', contextInfo };
            } else if (mimeType.startsWith('audio/') || msgType === 'audioMessage' || msgType === 'pttMessage') {
                const isPTT = Boolean(quotedMsg.message?.audioMessage?.ptt || msgType === 'pttMessage');
                messageContent = {
                    audio: mediaBuffer,
                    mimetype: isPTT ? 'audio/ogg; codecs=opus' : 'audio/mp4',
                    ptt: isPTT,
                    contextInfo
                };
            } else {
                return reply('❌ Unsupported media type! Please reply to an image, video, or audio file.');
            }
        } else {
            messageContent = { text: caption, contextInfo };
        }

        await conn.sendMessage(from, messageContent, { quoted: mek });
        await conn.sendMessage(from, { react: { text: '✅', key: mek.key } });
    } catch (error) {
        console.error('Group Status Error:', error);
        reply(`❌ Error: ${error.message}`);
        await conn.sendMessage(from, { react: { text: '❌', key: mek.key } });
    }
});
