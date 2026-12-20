'use strict';

const {
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    MessageFlags,
    PermissionFlagsBits,
} = require('discord.js');
const config = require('../../../config.json');

const settings = config['core-features']?.antinuke ?? {};

const DEFAULT_WEIGHTS = {
    channel_delete: 4,
    channel_create: 1,
    role_delete: 4,
    role_create: 1,
    role_permission_grant: 5,
    dangerous_role_assign: 3,
    member_ban: 3,
    member_kick: 2,
    webhook_create: 2,
    bot_add: 6,
};

const DANGEROUS_PERMISSIONS = [
    PermissionFlagsBits.Administrator,
    PermissionFlagsBits.ManageGuild,
    PermissionFlagsBits.ManageRoles,
    PermissionFlagsBits.ManageChannels,
    PermissionFlagsBits.BanMembers,
    PermissionFlagsBits.KickMembers,
    PermissionFlagsBits.ManageWebhooks,
];

const list = (value) => (Array.isArray(value) ? value.map(String).map((v) => v.trim()).filter(Boolean) : []);
const num = (value, fallback) => (Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : fallback);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function isEnabled() {
    return settings.enabled === true;
}

function weightOf(type) {
    return num(settings.weights?.[type], DEFAULT_WEIGHTS[type] ?? 1);
}

function hasDangerousPermission(permissions) {
    return DANGEROUS_PERMISSIONS.some((flag) => permissions.has(flag));
}

async function isWhitelisted(guild, userId) {
    if (userId === guild.ownerId || userId === guild.client.user.id) return true;
    if (list(settings.whitelist_users).includes(userId)) return true;

    const roleIds = new Set(list(settings.whitelist_roles));
    const ignoreAdmins = settings.ignore_admins !== false;
    if (roleIds.size === 0 && !ignoreAdmins) return false;

    const member = guild.members.cache.get(userId) ?? await guild.members.fetch(userId).catch(() => null);
    if (!member) return false;
    if (ignoreAdmins && member.permissions.has(PermissionFlagsBits.Administrator)) return true;
    return member.roles.cache.some((role) => roleIds.has(role.id));
}

const processedEntries = new Set();

async function findAuditEntry(guild, type, targetId = null) {
    for (let attempt = 0; attempt < 3; attempt++) {
        await sleep(attempt === 0 ? 500 : 800);
        const logs = await guild.fetchAuditLogs({ type, limit: 8 }).catch(() => null);
        const entry = logs?.entries.find((e) =>
            !processedEntries.has(e.id)
            && (targetId === null || e.targetId === targetId)
            && Date.now() - e.createdTimestamp < 15_000);
        if (entry) {
            processedEntries.add(entry.id);
            if (processedEntries.size > 500) processedEntries.delete(processedEntries.values().next().value);
            return entry;
        }
    }
    return null;
}

async function sendLog(guild, title, lines) {
    const channelId = String(settings.log_channel_id ?? '').trim();
    if (!channelId) return;
    const channel = guild.channels.cache.get(channelId) ?? await guild.channels.fetch(channelId).catch(() => null);
    if (!channel?.isTextBased() || !channel.send) return;

    const container = new ContainerBuilder()
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${title}`))
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(lines.join('\n').slice(0, 3800)))
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(`-# ${guild.name} · <t:${Math.floor(Date.now() / 1000)}:f>`),
        );
    await channel.send({ components: [container], flags: MessageFlags.IsComponentsV2 }).catch((err) => {
        console.error('[AntiNuke] Log could not be sent:', err.message);
    });
}

module.exports = {
    settings,
    list,
    num,
    sleep,
    isEnabled,
    weightOf,
    hasDangerousPermission,
    isWhitelisted,
    findAuditEntry,
    sendLog,
};
