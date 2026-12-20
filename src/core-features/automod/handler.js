'use strict';

const {
    Events,
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    MessageFlags,
    PermissionFlagsBits,
} = require('discord.js');
const { settings, list, isOn } = require('./utils');
const blockedLinks = require('./addons/blocked_links');
const blockedWords = require('./addons/blocked_words');
const massMentions = require('./addons/mass_mentions');
const caps = require('./addons/caps');
const channelRules = require('./addons/channel_rules');
const spam = require('./addons/spam');
const ghostPing = require('./addons/ghost_ping');

const automodDeleted = new Set();
function markDeleted(id) {
    automodDeleted.add(id);
    setTimeout(() => automodDeleted.delete(id), 60_000).unref?.();
}

function evaluateMessage(message, cfg = settings) {
    const channelReason = channelRules.check(message, cfg.channel_rules);
    if (channelReason) return { rule: channelRules.name, reason: channelReason };

    for (const rule of [blockedLinks, blockedWords, massMentions, caps]) {
        if (!isOn(cfg[rule.name])) continue;
        const reason = rule.check(message, cfg[rule.name]);
        if (reason) return { rule: rule.name, reason };
    }
    return null;
}

function isExempt(message) {
    const member = message.member;
    if (!member) return true;
    if (member.permissions.has(PermissionFlagsBits.Administrator)) return true;
    if (list(settings.ignored_channels).includes(message.channelId)) return true;
    const ignoredRoles = new Set(list(settings.ignored_roles));
    return member.roles.cache.some((role) => ignoredRoles.has(role.id));
}

async function sendLog(guild, message, rule, reason, extra) {
    const channelId = String(settings.log_channel_id ?? '').trim();
    if (!channelId) return;
    const channel = guild.channels.cache.get(channelId) ?? await guild.channels.fetch(channelId).catch(() => null);
    if (!channel?.isTextBased() || !channel.send) return;

    const preview = (message.content || '*no text*').replace(/`/g, "'").slice(0, 300);
    const lines = [
        `**User:** ${message.author} (\`${message.author.id}\`)`,
        `**Channel:** <#${message.channelId}>`,
        `**Rule:** \`${rule}\``,
        `**Reason:** ${reason}`,
        extra ? `**Action:** ${extra}` : null,
        `**Message:** \`${preview}\``,
    ].filter(Boolean);

    const container = new ContainerBuilder()
        .addTextDisplayComponents(new TextDisplayBuilder().setContent('## 🛡️ AutoMod'))
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(lines.join('\n')))
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(`-# ${guild.name} · <t:${Math.floor(Date.now() / 1000)}:f>`),
        );
    await channel.send({ components: [container], flags: MessageFlags.IsComponentsV2 }).catch((err) => {
        console.error('[AutoMod] Log could not be sent:', err.message);
    });
}

async function notify(message, reason) {
    if (settings.notify_user === false) return;
    const container = new ContainerBuilder()
        .addTextDisplayComponents(new TextDisplayBuilder().setContent('## 🛡️ AutoMod'))
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(`${message.author}, ${reason}.`));
    const notice = await message.channel
        .send({
            components: [container],
            flags: MessageFlags.IsComponentsV2,
            allowedMentions: { users: [message.author.id] },
        })
        .catch(() => null);
    if (notice) setTimeout(() => notice.delete().catch(() => {}), 5000).unref?.();
}

async function handleMessage(message, { checkSpam = true } = {}) {
    if (settings.enabled === false) return;
    if (!message.guild || message.author?.bot || message.system || message.webhookId) return;
    if (message.partial) return;
    if (isExempt(message)) return;

    const violation = evaluateMessage(message);
    if (violation) {
        markDeleted(message.id);
        await message.delete().catch((err) => {
            console.error('[AutoMod] Message could not be deleted:', err.message);
        });
        await notify(message, violation.reason);
        await sendLog(message.guild, message, violation.rule, violation.reason, 'Message deleted');
        return;
    }

    if (checkSpam && isOn(settings.spam)) {
        const spamMessages = spam.track(message, settings.spam);
        if (spamMessages) {
            const minutes = Number(settings.spam.timeout_minutes) || 0;
            for (const m of spamMessages) { markDeleted(m.id); await m.delete().catch(() => {}); }

            let action = `${spamMessages.length} messages deleted`;
            if (minutes > 0 && message.member?.moderatable) {
                const ok = await message.member
                    .timeout(Math.min(minutes, 40320) * 60_000, 'AutoMod: message flood')
                    .then(() => true).catch(() => false);
                if (ok) action += `, muted for ${minutes} min`;
            }
            await notify(message, 'please do not flood the chat');
            await sendLog(message.guild, message, spam.name, 'Message flood', action);
        }
    }
}

async function handleGhostPing(message) {
    const cfg = settings.ghost_ping;
    if (settings.enabled === false || !isOn(cfg) || !message.guild || message.partial) return;
    if (message.author?.bot || message.webhookId || message.system) return;
    if (automodDeleted.has(message.id)) return;
    if (list(settings.ignored_channels).includes(message.channelId)) return;
    if (list(cfg.ignored_channels).includes(message.channelId)) return;

    const ignoredRoles = new Set([...list(settings.ignored_roles), ...list(cfg.ignored_roles)]);
    if (message.member?.roles.cache.some((role) => ignoredRoles.has(role.id))) return;

    const found = ghostPing.inspect(message, cfg);
    if (!found) return;

    const channelId = String(cfg.log_channel_id ?? '').trim() || String(settings.log_channel_id ?? '').trim();
    if (!channelId) return;
    const guild = message.guild;
    const channel = guild.channels.cache.get(channelId) ?? await guild.channels.fetch(channelId).catch(() => null);
    if (!channel?.isTextBased() || !channel.send) return;

    const targets = [
        ...found.users.map((user) => `${user} (\`${user.id}\`)`),
        ...found.roles.map((role) => `${role}`),
        ...(found.everyone ? ['@everyone / @here'] : []),
    ].join(', ');
    const preview = (message.content || '*no text*').replace(/`/g, "'").slice(0, 300);
    const age = Math.floor(message.createdTimestamp / 1000);

    const container = new ContainerBuilder()
        .addTextDisplayComponents(new TextDisplayBuilder().setContent('## 👻 Ghost Ping'))
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(
            `**Von:** ${message.author} (\`${message.author.id}\`)\n` +
            `**Channel:** <#${message.channelId}>\n` +
            `**Mentioned:** ${targets}\n` +
            `**Sent:** <t:${age}:R>\n` +
            `**Message:** \`${preview}\``,
        ))
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(`-# ${guild.name} · <t:${Math.floor(Date.now() / 1000)}:f>`),
        );
    await channel.send({
        components: [container],
        flags: MessageFlags.IsComponentsV2,
        allowedMentions: { parse: [] },
    }).catch((err) => console.error('[AutoMod] Ghost-Ping-Log could not be sent:', err.message));
}

function setupAutomod(client) {
    client.on(Events.MessageCreate, (message) => {
        handleMessage(message).catch((err) => console.error('[AutoMod] Error:', err));
    });
    client.on(Events.MessageDelete, (message) => {
        handleGhostPing(message).catch((err) => console.error('[AutoMod] Error:', err));
    });
    client.on(Events.MessageBulkDelete, (messages) => {
        for (const message of messages.values()) {
            handleGhostPing(message).catch((err) => console.error('[AutoMod] Error:', err));
        }
    });
    client.on(Events.MessageUpdate, (_old, message) => {
        if (message.partial) return;
        handleMessage(message, { checkSpam: false }).catch((err) => console.error('[AutoMod] Error:', err));
    });
}

module.exports = { setupAutomod, evaluateMessage };
