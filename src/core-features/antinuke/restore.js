'use strict';

const { ChannelType, PermissionsBitField } = require('discord.js');
const { sleep } = require('./utils');

const REASON = 'AntiNuke: restore';

function snapshotChannel(channel) {
    return {
        name: channel.name,
        type: channel.type,
        parentId: channel.parentId ?? null,
        position: channel.rawPosition ?? channel.position ?? null,
        topic: channel.topic ?? null,
        nsfw: channel.nsfw ?? false,
        rateLimitPerUser: channel.rateLimitPerUser ?? 0,
        bitrate: channel.bitrate ?? null,
        userLimit: channel.userLimit ?? null,
        overwrites: [...(channel.permissionOverwrites?.cache.values() ?? [])].map((o) => ({
            id: o.id,
            type: o.type,
            allow: o.allow.bitfield.toString(),
            deny: o.deny.bitfield.toString(),
        })),
    };
}

function snapshotRole(role) {
    let memberIds = [];
    try {
        memberIds = [...role.members.keys()];
    } catch { }
    return {
        name: role.name,
        color: role.color,
        hoist: role.hoist,
        mentionable: role.mentionable,
        permissions: role.permissions.bitfield.toString(),
        position: role.position,
        memberIds,
    };
}

async function restoreChannel(guild, snap) {
    const parent = snap.parentId && guild.channels.cache.get(snap.parentId)?.type === ChannelType.GuildCategory
        ? snap.parentId
        : undefined;
    const overwrites = snap.overwrites
        .filter((o) => (o.type === 0 ? guild.roles.cache.has(o.id) : guild.members.cache.has(o.id)))
        .map((o) => ({ id: o.id, type: o.type, allow: BigInt(o.allow), deny: BigInt(o.deny) }));

    const options = { name: snap.name, type: snap.type, parent, permissionOverwrites: overwrites, reason: REASON };
    if (snap.type === ChannelType.GuildText || snap.type === ChannelType.GuildAnnouncement) {
        options.topic = snap.topic ?? undefined;
        options.nsfw = snap.nsfw;
        options.rateLimitPerUser = snap.rateLimitPerUser;
    }
    if (snap.type === ChannelType.GuildVoice || snap.type === ChannelType.GuildStageVoice) {
        options.bitrate = snap.bitrate ?? undefined;
        options.userLimit = snap.userLimit ?? undefined;
    }

    let channel;
    try {
        channel = await guild.channels.create(options);
    } catch {
        channel = await guild.channels.create({ name: snap.name, type: snap.type, parent, reason: REASON });
    }
    if (Number.isInteger(snap.position)) await channel.setPosition(snap.position).catch(() => {});
    return channel;
}

async function restoreRole(guild, snap) {
    const role = await guild.roles.create({
        name: snap.name,
        color: snap.color,
        hoist: snap.hoist,
        mentionable: snap.mentionable,
        permissions: new PermissionsBitField(BigInt(snap.permissions)),
        reason: REASON,
    });
    if (Number.isInteger(snap.position)) await role.setPosition(snap.position).catch(() => {});

    let assigned = 0;
    for (const memberId of snap.memberIds) {
        const member = guild.members.cache.get(memberId);
        if (!member) continue;
        if (await member.roles.add(role, REASON).then(() => true).catch(() => false)) assigned++;
        await sleep(150);
    }
    return { role, assigned };
}

async function undoAction(guild, action) {
    const d = action.data;
    try {
        switch (action.type) {
            case 'role_delete': {
                const { role, assigned } = await restoreRole(guild, d.snapshot);
                return `Role **${role.name}** restored (${assigned} member(s) reassigned)`;
            }
            case 'channel_delete': {
                const channel = await restoreChannel(guild, d.snapshot);
                return `Channel **${channel.name}** restored`;
            }
            case 'channel_create': {
                const channel = guild.channels.cache.get(d.id);
                if (!channel) return null;
                await channel.delete(REASON);
                return `Deleted created channel **${d.name}**`;
            }
            case 'role_create': {
                const role = guild.roles.cache.get(d.id);
                if (!role) return null;
                await role.delete(REASON);
                return `Deleted created role **${d.name}**`;
            }
            case 'member_ban':
                await guild.members.unban(d.userId, REASON);
                return `<@${d.userId}> unbanned`;
            case 'role_permission_grant': {
                const role = guild.roles.cache.get(d.roleId);
                if (!role) return null;
                await role.setPermissions(new PermissionsBitField(BigInt(d.oldPermissions)), REASON);
                return `Reset permissions of role **${role.name}**`;
            }
            case 'dangerous_role_assign': {
                const member = guild.members.cache.get(d.memberId) ?? await guild.members.fetch(d.memberId).catch(() => null);
                if (!member) return null;
                await member.roles.remove(d.roleIds, REASON);
                return `Removed dangerous role(s) from <@${d.memberId}>`;
            }
            case 'bot_add':
                await guild.members.kick(d.botId, REASON);
                return `Kicked added bot <@${d.botId}>`;
            case 'webhook_create': {
                const hooks = await guild.fetchWebhooks();
                const hook = hooks.get(d.webhookId);
                if (!hook) return null;
                await hook.delete(REASON);
                return 'Deleted created webhook';
            }
            default:
                return null;
        }
    } catch (error) {
        console.error(`[AntiNuke] Revert (${action.type}) failed:`, error.message);
        return `⚠️ ${action.type} could not be reverted (${error.message})`;
    }
}

const UNDO_ORDER = ['role_delete', 'channel_delete', 'role_permission_grant', 'dangerous_role_assign',
    'bot_add', 'webhook_create', 'member_ban', 'channel_create', 'role_create'];

async function undoAll(guild, actions) {
    const sorted = [...actions].sort((a, b) => UNDO_ORDER.indexOf(a.type) - UNDO_ORDER.indexOf(b.type));
    const results = [];
    for (const action of sorted) {
        const result = await undoAction(guild, action);
        if (result) results.push(result);
        await sleep(250);
    }
    return results;
}

module.exports = { snapshotChannel, snapshotRole, undoAction, undoAll };
