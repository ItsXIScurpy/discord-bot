'use strict';

const { Events } = require('discord.js');
const config = require('../../../config.json');

function settings() {
    return config['community-server']?.voice_roles ?? {};
}

function id(value) {
    return typeof value === 'string' ? value.trim() : '';
}

function pairs(list, channelKey) {
    return (Array.isArray(list) ? list : [])
        .map(entry => ({ target: id(entry?.[channelKey]), roleId: id(entry?.role_id) }))
        .filter(entry => entry.target && entry.roleId);
}

function managedRoleIds() {
    const s = settings();
    const ids = new Set([id(s.general_role_id), id(s.camera_role_id), id(s.stream_role_id)].filter(Boolean));
    for (const e of pairs(s.channel_roles, 'channel_id')) ids.add(e.roleId);
    for (const e of pairs(s.category_roles, 'category_id')) ids.add(e.roleId);
    return ids;
}

function desiredRoleIds(voiceState) {
    const s = settings();
    const wanted = new Set();
    const channel = voiceState?.channel;
    if (!channel) return wanted;

    const ignored = new Set((Array.isArray(s.ignored_channels) ? s.ignored_channels : []).map(id).filter(Boolean));
    if (ignored.has(channel.id) || (channel.id === channel.guild.afkChannelId && s.ignore_afk_channel !== false)) return wanted;

    if (id(s.general_role_id)) wanted.add(id(s.general_role_id));
    for (const e of pairs(s.channel_roles, 'channel_id')) {
        if (e.target === channel.id) wanted.add(e.roleId);
    }
    for (const e of pairs(s.category_roles, 'category_id')) {
        if (e.target === channel.parentId) wanted.add(e.roleId);
    }
    if (id(s.camera_role_id) && voiceState.selfVideo) wanted.add(id(s.camera_role_id));
    if (id(s.stream_role_id) && voiceState.streaming) wanted.add(id(s.stream_role_id));
    return wanted;
}

async function sync(member) {
    if (!member || member.user.bot) return;
    const managed = managedRoleIds();
    if (!managed.size) return;

    const wanted = desiredRoleIds(member.voice);
    const me = member.guild.members.me;
    const usable = roleId => {
        const role = member.guild.roles.cache.get(roleId);
        return !!role && !role.managed && !!me && role.comparePositionTo(me.roles.highest) < 0;
    };

    const toAdd = [...wanted].filter(r => !member.roles.cache.has(r) && usable(r));
    const toRemove = [...managed].filter(r => !wanted.has(r) && member.roles.cache.has(r) && usable(r));

    try {
        if (toAdd.length) await member.roles.add(toAdd, 'Voice roles: in voice channel');
        if (toRemove.length) await member.roles.remove(toRemove, 'Voice roles: left voice channel');
    } catch (err) {
        console.error(`[VoiceRoles] Roles for ${member.user.tag} could not be changed:`, err.message);
    }
}

function setupVoiceRoles(client) {
    const queues = new Map();
    function enqueue(member) {
        const previous = queues.get(member.id) ?? Promise.resolve();
        const next = previous.then(() => sync(member)).catch(() => {}).finally(() => {
            if (queues.get(member.id) === next) queues.delete(member.id);
        });
        queues.set(member.id, next);
        return next;
    }

    client.on(Events.VoiceStateUpdate, (oldState, newState) => {
        if (!settings().enabled) return;
        const member = newState.member ?? oldState.member;
        if (!member) return;
        const changed = oldState.channelId !== newState.channelId
            || oldState.selfVideo !== newState.selfVideo
            || oldState.streaming !== newState.streaming;
        if (changed) enqueue(member);
    });

    client.once(Events.ClientReady, async () => {
        if (!settings().enabled) return;
        const managed = managedRoleIds();
        for (const guild of client.guilds.cache.values()) {
            try {
                await guild.members.fetch();
                const members = new Map();
                for (const roleId of managed) {
                    for (const m of guild.roles.cache.get(roleId)?.members.values() ?? []) members.set(m.id, m);
                }
                for (const state of guild.voiceStates.cache.values()) {
                    if (state.member) members.set(state.member.id, state.member);
                }
                for (const member of members.values()) await enqueue(member);
            } catch (err) {
                console.error(`[VoiceRoles] Cleanup in ${guild.name} failed:`, err.message);
            }
        }
    });
}

module.exports = { setupVoiceRoles };
