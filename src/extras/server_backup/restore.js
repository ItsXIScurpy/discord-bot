'use strict';

const { ChannelType, PermissionsBitField } = require('discord.js');

const pause = (ms = 350) => new Promise(resolve => setTimeout(resolve, ms));

const REASON = 'Server backup: restore';

function newStats() {
    return {
        settings: false,
        rolesCreated: 0, rolesUpdated: 0, rolesDeleted: 0,
        channelsCreated: 0, channelsUpdated: 0, channelsDeleted: 0,
        emojisCreated: 0, membersRestored: 0,
        errors: [],
    };
}

function fail(stats, what, err) {
    stats.errors.push(`${what}: ${err?.message ?? err}`);
}

async function restoreSettings(guild, snap, channelMap, stats) {
    const g = snap.guild;
    const payload = {
        name: g.name,
        verificationLevel: g.verificationLevel,
        explicitContentFilter: g.explicitContentFilter,
        defaultMessageNotifications: g.defaultMessageNotifications,
        afkTimeout: g.afkTimeout,
        systemChannelFlags: g.systemChannelFlags,
        afkChannel: g.afkChannelId ? channelMap.get(g.afkChannelId)?.id ?? null : null,
        systemChannel: g.systemChannelId ? channelMap.get(g.systemChannelId)?.id ?? null : null,
    };
    if (g.description) payload.description = g.description;
    try {
        await guild.edit({ ...payload, reason: REASON });
        stats.settings = true;
    } catch (err) {
        fail(stats, 'Server settings', err);
    }
    if (g.iconURL) {
        try { await guild.setIcon(g.iconURL, REASON); } catch (err) { fail(stats, 'Server icon', err); }
    }
}

async function restoreRoles(guild, snap, mode, stats, progress) {
    const map = new Map();
    const claimed = new Set();
    const me = guild.members.me;
    const botTop = me.roles.highest.position;
    const created = new Set();

    for (const b of snap.roles) {
        if (b.isEveryone) {
            map.set(b.id, guild.roles.everyone);
            claimed.add(guild.roles.everyone.id);
            if (mode === 'full') {
                await guild.roles.everyone.setPermissions(new PermissionsBitField(BigInt(b.permissions)), REASON)
                    .catch(err => fail(stats, '@everyone', err));
            }
            continue;
        }
        if (b.managed) continue;

        let live = guild.roles.cache.get(b.id);
        if (!live || live.managed) {
            live = [...guild.roles.cache.values()].find(r => !r.managed && !claimed.has(r.id) && r.name === b.name);
        }
        if (live) {
            claimed.add(live.id);
            map.set(b.id, live);
            if (mode === 'full' && live.position < botTop) {
                try {
                    await live.edit({
                        name: b.name, color: b.color, hoist: b.hoist, mentionable: b.mentionable,
                        permissions: new PermissionsBitField(BigInt(b.permissions)), reason: REASON,
                    });
                    stats.rolesUpdated++;
                } catch (err) { fail(stats, `Role ${b.name}`, err); }
                await pause();
            }
            continue;
        }
        try {
            const role = await guild.roles.create({
                name: b.name, color: b.color, hoist: b.hoist, mentionable: b.mentionable,
                permissions: new PermissionsBitField(BigInt(b.permissions)), reason: REASON,
            });
            claimed.add(role.id);
            map.set(b.id, role);
            created.add(role.id);
            stats.rolesCreated++;
            await progress?.(`Roles: ${stats.rolesCreated} created …`);
        } catch (err) { fail(stats, `Role ${b.name}`, err); }
        await pause();
    }

    const positions = snap.roles
        .filter(b => !b.isEveryone && !b.managed && map.has(b.id))
        .filter(b => mode === 'full' || created.has(map.get(b.id).id))
        .map(b => ({ role: map.get(b.id).id, position: Math.min(b.position, botTop - 1) }))
        .filter(p => p.position >= 1);
    if (positions.length) {
        await guild.roles.setPositions(positions).catch(err => fail(stats, 'Role order', err));
    }

    if (mode === 'full') {
        const backupIds = new Set(snap.roles.map(r => r.id));
        if (backupIds.size > 1) {
            for (const role of [...guild.roles.cache.values()]) {
                if (claimed.has(role.id) || role.managed || role.id === guild.id || role.position >= botTop) continue;
                try { await role.delete(REASON); stats.rolesDeleted++; } catch (err) { fail(stats, `Delete role ${role.name}`, err); }
                await pause();
            }
        }
    }
    return { map, created };
}

function mapOverwrites(guild, backupOverwrites, roleMap) {
    const out = [];
    for (const o of backupOverwrites) {
        let id = o.id;
        if (o.type === 0) {
            const role = roleMap.get(o.id);
            if (!role) continue;
            id = role.id;
        } else if (!guild.members.cache.has(o.id)) {
            continue;
        }
        out.push({ id, type: o.type, allow: BigInt(o.allow), deny: BigInt(o.deny) });
    }
    return out;
}

function channelOptions(b, parentId, overwrites) {
    const options = { name: b.name, type: b.type, permissionOverwrites: overwrites, reason: REASON };
    if (b.type !== ChannelType.GuildCategory) options.parent = parentId ?? undefined;
    if (b.type === ChannelType.GuildText || b.type === ChannelType.GuildAnnouncement || b.type === ChannelType.GuildForum) {
        options.topic = b.topic ?? undefined;
        options.nsfw = b.nsfw;
    }
    if (b.type === ChannelType.GuildText || b.type === ChannelType.GuildForum) options.rateLimitPerUser = b.rateLimitPerUser;
    if (b.type === ChannelType.GuildVoice || b.type === ChannelType.GuildStageVoice) {
        options.bitrate = b.bitrate ?? undefined;
        options.userLimit = b.userLimit ?? undefined;
    }
    return options;
}

async function restoreChannels(guild, snap, roleMap, mode, stats, progress, protectedIds) {
    const map = new Map();
    const claimed = new Set();
    const createdChannels = [];

    const ordered = [
        ...snap.channels.filter(c => c.type === ChannelType.GuildCategory),
        ...snap.channels.filter(c => c.type !== ChannelType.GuildCategory),
    ];

    for (const b of ordered) {
        const parent = b.parentId ? map.get(b.parentId) : null;
        const overwrites = mapOverwrites(guild, b.overwrites, roleMap);

        let live = guild.channels.cache.get(b.id);
        if (!live || live.type !== b.type || claimed.has(live.id)) {
            live = [...guild.channels.cache.values()].find(c =>
                !claimed.has(c.id) && c.type === b.type && c.name === b.name && (c.parentId ?? null) === (parent?.id ?? null));
        }

        if (live) {
            claimed.add(live.id);
            map.set(b.id, live);
            if (mode === 'full') {
                try {
                    const { permissionOverwrites, reason, type, ...editable } = channelOptions(b, parent?.id, overwrites);
                    await live.edit({ ...editable, permissionOverwrites, reason });
                    stats.channelsUpdated++;
                } catch (err) { fail(stats, `Channel ${b.name}`, err); }
                await pause();
            }
            continue;
        }

        try {
            let channel;
            try {
                channel = await guild.channels.create(channelOptions(b, parent?.id, overwrites));
            } catch {
                channel = await guild.channels.create({ name: b.name, type: b.type, parent: parent?.id, reason: REASON });
            }
            claimed.add(channel.id);
            map.set(b.id, channel);
            createdChannels.push({ channel, position: b.position });
            stats.channelsCreated++;
            await progress?.(`Channels: ${stats.channelsCreated} created …`);
        } catch (err) { fail(stats, `Channel ${b.name}`, err); }
        await pause();
    }

    if (mode === 'full') {
        const list = snap.channels
            .filter(b => map.has(b.id))
            .map(b => ({ channel: map.get(b.id).id, position: b.position }));
        if (list.length) await guild.channels.setPositions(list).catch(err => fail(stats, 'Channel order', err));
    } else {
        for (const { channel, position } of createdChannels) {
            await channel.setPosition(position).catch(() => {});
            await pause();
        }
    }

    if (mode === 'full' && snap.channels.length) {
        for (const channel of [...guild.channels.cache.values()]) {
            if (claimed.has(channel.id) || protectedIds.has(channel.id)) continue;
            if (channel.isThread?.()) continue;
            try { await channel.delete(REASON); stats.channelsDeleted++; } catch (err) { fail(stats, `Delete channel ${channel.name}`, err); }
            await pause();
        }
    }
    return map;
}

async function restoreEmojis(guild, snap, stats) {
    await guild.emojis.fetch().catch(() => {});
    const have = new Set([...guild.emojis.cache.values()].map(e => e.name));
    for (const e of snap.emojis ?? []) {
        if (have.has(e.name) || !e.url) continue;
        try {
            await guild.emojis.create({ attachment: e.url, name: e.name, reason: REASON });
            stats.emojisCreated++;
        } catch (err) {
            if (!/Maximum number of emojis|MAX_EMOJIS|50138/i.test(String(err?.message))) fail(stats, `Emoji ${e.name}`, err);
            else break;
        }
        await pause(500);
    }
}

async function restoreMemberRoles(guild, snap, roleMap, stats, progress) {
    const me = guild.members.me;
    await guild.members.fetch().catch(() => {});
    let done = 0;
    for (const [memberId, backupRoleIds] of Object.entries(snap.memberRoles ?? {})) {
        const member = guild.members.cache.get(memberId);
        if (!member || member.user.bot) continue;
        const toAdd = backupRoleIds
            .map(id => roleMap.get(id))
            .filter(role => role && !role.managed && role.position < me.roles.highest.position && !member.roles.cache.has(role.id))
            .map(role => role.id);
        if (!toAdd.length) continue;
        try {
            await member.roles.add(toAdd, REASON);
            stats.membersRestored++;
        } catch (err) { fail(stats, `Member ${member.user.tag}`, err); }
        await pause(300);
        if (++done % 20 === 0) await progress?.(`Member roles: ${stats.membersRestored} restored …`);
    }
}

async function restoreSnapshot(guild, snap, { mode = 'missing', progress, protectedChannelIds = [] } = {}) {
    const stats = newStats();
    await Promise.all([guild.roles.fetch(), guild.channels.fetch()]);

    const protectedIds = new Set(protectedChannelIds.filter(Boolean));
    for (const id of [...protectedIds]) {
        const parentId = guild.channels.cache.get(id)?.parentId;
        if (parentId) protectedIds.add(parentId);
    }

    await progress?.('Restoring roles …');
    const { map: roleMap } = await restoreRoles(guild, snap, mode, stats, progress);

    await progress?.('Restoring channels …');
    const channelMap = await restoreChannels(guild, snap, roleMap, mode, stats, progress, protectedIds);

    await progress?.('Restoring settings …');
    await restoreSettings(guild, snap, channelMap, stats);

    await progress?.('Restoring emojis …');
    await restoreEmojis(guild, snap, stats);

    await progress?.('Restoring member roles …');
    await restoreMemberRoles(guild, snap, roleMap, stats, progress);

    return stats;
}

module.exports = { restoreSnapshot };
