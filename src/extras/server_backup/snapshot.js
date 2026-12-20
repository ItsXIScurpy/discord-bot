'use strict';

const { ChannelType } = require('discord.js');
const u = require('./utils');

const SUPPORTED_CHANNEL_TYPES = new Set([
    ChannelType.GuildText,
    ChannelType.GuildVoice,
    ChannelType.GuildCategory,
    ChannelType.GuildAnnouncement,
    ChannelType.GuildStageVoice,
    ChannelType.GuildForum,
]);

function snapshotChannel(channel) {
    return {
        id: channel.id,
        name: channel.name,
        type: channel.type,
        parentId: channel.parentId ?? null,
        position: channel.rawPosition ?? 0,
        topic: channel.topic ?? null,
        nsfw: channel.nsfw ?? false,
        rateLimitPerUser: channel.rateLimitPerUser ?? 0,
        bitrate: channel.bitrate ?? null,
        userLimit: channel.userLimit ?? null,
        overwrites: [...(channel.permissionOverwrites?.cache.values() ?? [])].map(o => ({
            id: o.id,
            type: o.type,
            allow: o.allow.bitfield.toString(),
            deny: o.deny.bitfield.toString(),
        })),
    };
}

function snapshotRole(role) {
    return {
        id: role.id,
        name: role.name,
        color: role.color,
        hoist: role.hoist,
        mentionable: role.mentionable,
        permissions: role.permissions.bitfield.toString(),
        position: role.position,
        managed: role.managed,
        isEveryone: role.id === role.guild.id,
    };
}

async function createSnapshot(guild, { name, createdBy, auto = false } = {}) {
    const s = u.settings();
    await Promise.all([guild.roles.fetch(), guild.channels.fetch()]);

    const roles = [...guild.roles.cache.values()].map(snapshotRole);
    const channels = [...guild.channels.cache.values()]
        .filter(c => SUPPORTED_CHANNEL_TYPES.has(c.type))
        .map(snapshotChannel)
        .sort((a, b) => a.position - b.position);

    let emojis = [];
    if (s.include_emojis !== false) {
        await guild.emojis.fetch().catch(() => {});
        emojis = [...guild.emojis.cache.values()].map(e => ({ name: e.name, url: e.imageURL(), animated: e.animated }));
    }

    let memberRoles = {};
    if (s.include_member_roles !== false) {
        await guild.members.fetch().catch(() => {});
        for (const member of guild.members.cache.values()) {
            if (member.user.bot) continue;
            const ids = member.roles.cache.filter(r => r.id !== guild.id && !r.managed).map(r => r.id);
            if (ids.length) memberRoles[member.id] = ids;
        }
    }

    const createdAt = Date.now();
    const id = u.newId();
    return {
        meta: {
            id,
            name: (name && String(name).trim().slice(0, 60)) || `Backup ${new Date(createdAt).toLocaleString('en-GB')}`,
            createdAt,
            createdBy: createdBy ?? null,
            auto,
            guildId: guild.id,
            guildName: guild.name,
            counts: {
                roles: roles.filter(r => !r.isEveryone && !r.managed).length,
                channels: channels.length,
                emojis: emojis.length,
                members: Object.keys(memberRoles).length,
            },
        },
        guild: {
            name: guild.name,
            description: guild.description ?? null,
            iconURL: guild.iconURL({ size: 1024, extension: 'png' }) ?? null,
            verificationLevel: guild.verificationLevel,
            explicitContentFilter: guild.explicitContentFilter,
            defaultMessageNotifications: guild.defaultMessageNotifications,
            afkTimeout: guild.afkTimeout,
            preferredLocale: guild.preferredLocale,
            systemChannelFlags: guild.systemChannelFlags.bitfield,
            afkChannelId: guild.afkChannelId ?? null,
            systemChannelId: guild.systemChannelId ?? null,
        },
        roles,
        channels,
        emojis,
        memberRoles,
    };
}

module.exports = { createSnapshot, SUPPORTED_CHANNEL_TYPES };
