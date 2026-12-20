'use strict';

const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const {
    Events, PermissionFlagsBits, MessageFlags,
    ContainerBuilder, TextDisplayBuilder, SeparatorBuilder,
    ActionRowBuilder, ButtonBuilder, ButtonStyle,
} = require('discord.js');
const config = require('../../../config.json');
const pause = (ms = 350) => new Promise(resolve => setTimeout(resolve, ms));

const DATA_FILE = path.join(__dirname, '..', '..', '..', 'data', 'honeypot.json');
const STATS_FILE = path.join(__dirname, '..', '..', '..', 'data', 'honeypot_stats.json');
const TWO_WEEKS_MS = 14 * 24 * 60 * 60 * 1000;

function settings() {
    return config['core-features']?.honeypot ?? {};
}

function idSet(value) {
    return new Set((Array.isArray(value) ? value : []).filter(v => typeof v === 'string' && v.trim()).map(v => v.trim()));
}

function currentAction() {
    const a = settings().action;
    return a === 'kick' || a === 'timeout' ? a : 'ban';
}

function deleteSeconds() {
    return Math.min(Math.max(Number(settings().delete_message_seconds) || 0, 0), 604800);
}

function timeoutMinutes() {
    return Math.min(Math.max(Number(settings().timeout_minutes) || 1440, 1), 40320);
}

function isExempt(member) {
    const s = settings();
    if (idSet(s.whitelist_users).has(member.id)) return true;
    if (s.ignore_admins !== false && member.permissions.has(PermissionFlagsBits.Administrator)) return true;
    const roles = idSet(s.whitelist_roles);
    return member.roles.cache.some(role => roles.has(role.id));
}

function describeDuration(seconds) {
    if (seconds % 3600 === 0) {
        const h = seconds / 3600;
        return `${h} hour${h === 1 ? '' : 's'}`;
    }
    if (seconds >= 3600) return `${Math.round(seconds / 360) / 10} hours`;
    const m = Math.max(1, Math.round(seconds / 60));
    return `${m} minute${m === 1 ? '' : 's'}`;
}

function loadStats() {
    try {
        const total = Number(JSON.parse(fs.readFileSync(STATS_FILE, 'utf8')).total);
        return { total: Number.isFinite(total) && total > 0 ? Math.floor(total) : 0 };
    } catch {
        return { total: 0 };
    }
}

function incrementStats() {
    const stats = loadStats();
    stats.total += 1;
    try {
        fs.mkdirSync(path.dirname(STATS_FILE), { recursive: true });
        const tmp = `${STATS_FILE}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(stats, null, 2));
        fs.renameSync(tmp, STATS_FILE);
    } catch (err) {
        console.error('[Honeypot] Counter could not be saved:', err.message);
    }
    return stats.total;
}

function buildNotice(guildName, total = 0) {
    const consequences = [];
    if (deleteSeconds() > 0) consequences.push('Deletion of your messages');
    const action = currentAction();
    if (action === 'ban') consequences.push('Ban');
    else if (action === 'kick') consequences.push('Kick');
    else consequences.push(`Timeout (${describeDuration(timeoutMinutes() * 60)})`);

    const small = text => `• ${text}`;
    const quote = lines => lines.map(line => `> ${line}`).join('\n');

    return new ContainerBuilder()
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(
            '## 🍯 Honeypot – Do not write here!',
        ))
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(
            'You **must not** write in this channel **under any circumstances**.',
        ))
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(
            '### What happens if you send a message?\n' +
            quote([
                'This channel is a **safeguard** against **hacked accounts** and **spam bots**.',
                'Every message here **automatically** triggers the following:\n',
                ...consequences.map(small),
            ]),
        ))
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(
            '### Wrote by accident or got hacked?\n' +
            quote([
                'Then secure your account **immediately** and **contact** the **team**:\n',
                ...['Change your password', 'Enable two-factor authentication', 'Log out of all sessions', 'Contact the team'].map(small),
            ]),
        ))
        .addSeparatorComponents(new SeparatorBuilder())
        .addActionRowComponents(
            new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId('honeypot_stats')
                    .setEmoji('🍯')
                    .setLabel(`${{ ban: 'Bans', kick: 'Kicks', timeout: 'Timeouts' }[action]}: ${total}`)
                    .setStyle(ButtonStyle.Secondary)
                    .setDisabled(true),
            ),
        );
}
function loadPosted() {
    try {
        const raw = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
        const posted = {};
        for (const [channelId, value] of Object.entries(raw)) {
            posted[channelId] = typeof value === 'string' ? { id: value, hash: '' } : value;
        }
        return posted;
    } catch {
        return {};
    }
}

function savePosted(data) {
    try {
        fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
        const tmp = `${DATA_FILE}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
        fs.renameSync(tmp, DATA_FILE);
    } catch (err) {
        console.error('[Honeypot] Saving failed:', err.message);
    }
}

function isNotice(message, botId) {
    if (message.author?.id !== botId) return false;
    try {
        return JSON.stringify(message.components.map(c => (c.toJSON ? c.toJSON() : c))).includes('honeypot_stats');
    } catch {
        return false;
    }
}

async function postNotices(client) {
    const posted = loadPosted();
    for (const channelId of idSet(settings().channel_ids)) {
        try {
            const channel = await client.channels.fetch(channelId);
            if (!channel?.isTextBased?.() || !channel.send) {
                console.warn(`[Honeypot] Channel ${channelId} is not a text channel.`);
                continue;
            }
            const payload = { components: [buildNotice(channel.guild?.name, loadStats().total)], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
            const hash = crypto.createHash('sha1').update(JSON.stringify(payload.components.map(c => c.toJSON()))).digest('hex');
            const saved = posted[channelId];

            let keep = null;
            if (saved?.id) {
                try {
                    keep = await channel.messages.fetch(saved.id);
                } catch (err) {
                    if (err?.code !== 10008) {
                        console.warn(`[Honeypot] Stored message in ${channelId} cannot be checked (${err.message}), posting nothing.`);
                        continue;
                    }
                }
            }

            let notices = [];
            try {
                const recent = await channel.messages.fetch({ limit: 50 });
                notices = [...recent.values()].filter(m => isNotice(m, client.user.id));
            } catch (err) {
                if (!keep) {
                    console.warn(`[Honeypot] Channel ${channelId} not readable (${err.message}), posting nothing.`);
                    continue;
                }
            }
            if (!keep && notices.length) {
                keep = notices.sort((x, y) => y.createdTimestamp - x.createdTimestamp)[0];
            }
            for (const duplicate of notices) {
                if (keep && duplicate.id !== keep.id) await duplicate.delete().catch(() => {});
            }

            if (keep) {
                if (saved?.id !== keep.id || saved?.hash !== hash) await keep.edit(payload);
                posted[channelId] = { id: keep.id, hash };
            } else {
                const sent = await channel.send(payload);
                posted[channelId] = { id: sent.id, hash };
            }
            savePosted(posted);
        } catch (err) {
            console.error(`[Honeypot] Notice in ${channelId} could not be posted:`, err.message);
        }
    }
}
async function purgeRecent(guild, userId, seconds) {
    const since = Date.now() - Math.min(seconds * 1000, TWO_WEEKS_MS - 60_000);
    const me = guild.members.me;
    let deleted = 0;
    for (const channel of guild.channels.cache.values()) {
        if (!channel.isTextBased() || channel.isDMBased() || !channel.messages) continue;
        const perms = channel.permissionsFor(me);
        if (!perms?.has(PermissionFlagsBits.ViewChannel) || !perms.has(PermissionFlagsBits.ManageMessages)) continue;
        try {
            const recent = await channel.messages.fetch({ limit: 100 });
            const own = recent.filter(m => m.author.id === userId && m.createdTimestamp >= since);
            if (!own.size) continue;
            const result = own.size === 1 ? [await own.first().delete()] : await channel.bulkDelete(own, true);
            deleted += result.size ?? result.length ?? own.size;
        } catch { }
        await pause(250);
    }
    return deleted;
}

async function sendLog(client, message, action, result, extra) {
    const id = typeof settings().log_channel_id === 'string' ? settings().log_channel_id.trim() : '';
    if (!id) return;
    const channel = await client.channels.fetch(id).catch(() => null);
    if (!channel?.isTextBased?.() || !channel.send) return;

    const label = { ban: 'banned', kick: 'kicked', timeout: 'timed out' }[action];
    const preview = (message.content || '*no text*').replace(/`/g, "'").slice(0, 300);
    const container = new ContainerBuilder()
        .addTextDisplayComponents(new TextDisplayBuilder().setContent('## 🍯 Honeypot'))
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(
            `**User:** ${message.author.tag} (\`${message.author.id}\`)\n` +
            `**Trap:** <#${message.channelId}>\n` +
            `**Account created:** <t:${Math.floor(message.author.createdTimestamp / 1000)}:R>\n` +
            `**Result:** ${result === 'ok' ? `automatically ${label}` : `could not be ${label} (${result})`}\n` +
            (extra ? `**Cleaned up:** ${extra}\n` : '') +
            `**Message:** \`${preview}\``,
        ))
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# ${message.guild.name} · <t:${Math.floor(Date.now() / 1000)}:f>`));
    await channel.send({ components: [container], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } }).catch(() => {});
}

function setupHoneypot(client) {
    const handling = new Set();

    let refreshChain = Promise.resolve();
    function refreshNotices() {
        if (settings().post_notice === false) return;
        refreshChain = refreshChain
            .then(() => postNotices(client))
            .catch(err => console.error('[Honeypot] Update failed:', err.message));
    }

    client.once(Events.ClientReady, async () => {
        if (!settings().enabled || settings().post_notice === false) return;
        await postNotices(client);
    });

    client.on(Events.MessageCreate, async message => {
        const s = settings();
        if (!s.enabled || !message.guild || message.author.bot || message.webhookId || message.system) return;
        if (!idSet(s.channel_ids).has(message.channelId)) return;

        const member = message.member ?? await message.guild.members.fetch(message.author.id).catch(() => null);
        if (!member || isExempt(member)) return;

        await message.delete().catch(() => {});
        if (handling.has(member.id)) return;
        handling.add(member.id);

        try {
            const action = currentAction();
            const reason = `Honeypot: message in trap channel #${message.channel.name}`;

            if (s.notify_user !== false) {
                const template = typeof s.dm_message === 'string' && s.dm_message.trim()
                    ? s.dm_message
                    : 'You wrote in a trap channel on **{server}**. Normally only hacked accounts or bots do that, so you were punished automatically.';
                await member.send(template.replaceAll('{server}', message.guild.name)).catch(() => {});
            }

            let result = 'ok';
            let cleaned = '';
            try {
                const seconds = deleteSeconds();
                if (action === 'ban') {
                    if (!member.bannable) throw new Error('missing permissions or role too high');
                    await member.ban({ reason, deleteMessageSeconds: seconds });
                    if (seconds > 0) cleaned = `Messages of the last ${describeDuration(seconds)} deleted by the ban`;
                } else if (action === 'kick') {
                    if (!member.kickable) throw new Error('missing permissions or role too high');
                    await member.kick(reason);
                    if (seconds > 0) cleaned = `${await purgeRecent(message.guild, member.id, seconds)} message(s) deleted`;
                } else {
                    if (!member.moderatable) throw new Error('missing permissions or role too high');
                    await member.timeout(timeoutMinutes() * 60_000, reason);
                    if (seconds > 0) cleaned = `${await purgeRecent(message.guild, member.id, seconds)} message(s) deleted`;
                }
                console.log(`[Honeypot] ${message.author.tag}: ${action} executed.`);
            } catch (err) {
                result = err.message;
                console.error(`[Honeypot] ${message.author.tag} could not be punished:`, err.message);
            }
            await sendLog(client, message, action, result, cleaned);
            if (result === 'ok') {
                incrementStats();
                refreshNotices();
            }
        } finally {
            setTimeout(() => handling.delete(member.id), 10_000).unref?.();
        }
    });
}

module.exports = { setupHoneypot, buildNotice };
