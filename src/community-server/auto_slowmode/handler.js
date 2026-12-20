'use strict';

const fs = require('fs');
const path = require('path');
const {
    Events, ChannelType, PermissionFlagsBits, MessageFlags,
    ContainerBuilder, TextDisplayBuilder,
} = require('discord.js');
const config = require('../../../config.json');

const DATA_FILE = path.join(__dirname, '..', '..', '..', 'data', 'auto_slowmode.json');
const DEFAULT_STEPS = [5, 10, 15, 30, 60, 120];

function settings() {
    return config['community-server']?.auto_slowmode ?? {};
}

function num(value, fallback, min = 0) {
    const n = Number(value);
    return Number.isFinite(n) && n >= min ? n : fallback;
}

function idSet(value) {
    return new Set((Array.isArray(value) ? value : []).filter(v => typeof v === 'string' && v.trim()).map(v => v.trim()));
}

function steps() {
    const list = Array.isArray(settings().steps) ? settings().steps : DEFAULT_STEPS;
    const clean = [...new Set(list.map(Number).filter(n => Number.isInteger(n) && n > 0 && n <= 21600))].sort((a, b) => a - b);
    return clean.length ? clean : DEFAULT_STEPS;
}

let state = null;

function loadState() {
    if (state) return state;
    try {
        state = { channels: JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')).channels ?? {} };
    } catch {
        state = { channels: {} };
    }
    return state;
}

function saveState() {
    try {
        fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
        const tmp = `${DATA_FILE}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(loadState(), null, 2));
        fs.renameSync(tmp, DATA_FILE);
    } catch (err) {
        console.error('[AutoSlowmode] Saving failed:', err.message);
    }
}

function isWatched(channel) {
    const s = settings();
    if (channel.type !== ChannelType.GuildText) return false;
    if (idSet(s.ignored_channels).has(channel.id)) return false;
    const only = idSet(s.only_channels);
    return only.size === 0 || only.has(channel.id);
}

async function log(client, text) {
    const id = typeof settings().log_channel_id === 'string' ? settings().log_channel_id.trim() : '';
    if (!id) return;
    const channel = await client.channels.fetch(id).catch(() => null);
    if (!channel?.isTextBased?.() || !channel.send) return;
    const container = new ContainerBuilder()
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(`### ⏱️ Auto-Slowmode\n${text}`));
    await channel.send({ components: [container], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } }).catch(() => {});
}

function describe(seconds) {
    return seconds === 0 ? 'off' : `${seconds} s`;
}

function setupAutoSlowmode(client) {
    const activity = new Map();
    const lastChange = new Map();
    const calmSince = new Map();

    client.on(Events.MessageCreate, message => {
        if (!settings().enabled || !message.guild || message.author.bot) return;
        if (!isWatched(message.channel)) return;
        const list = activity.get(message.channelId) ?? [];
        list.push({ user: message.author.id, time: Date.now() });
        activity.set(message.channelId, list);
    });

    async function changeSlowmode(channel, seconds, reason) {
        const me = channel.guild.members.me;
        if (!me || !channel.permissionsFor(me)?.has(PermissionFlagsBits.ManageChannels)) return false;
        try {
            await channel.setRateLimitPerUser(seconds, reason);
            lastChange.set(channel.id, Date.now());
            return true;
        } catch (err) {
            console.error(`[AutoSlowmode] Slowmode in ${channel.id} could not be changed:`, err.message);
            return false;
        }
    }

    async function checkChannel(channelId, now) {
        const s = settings();
        const windowMs = num(s.window_seconds, 10, 1) * 1000;
        const trigger = num(s.messages_trigger, 15, 1);
        const minUsers = num(s.min_users, 3, 1);
        const calmMessages = num(s.calm_messages, 3);
        const calmMs = num(s.calm_seconds, 60, 1) * 1000;
        const cooldownMs = num(s.change_cooldown_seconds, 60, 1) * 1000;

        const list = (activity.get(channelId) ?? []).filter(m => now - m.time <= windowMs);
        if (list.length) activity.set(channelId, list); else activity.delete(channelId);

        const managed = loadState().channels[channelId];
        const channel = client.channels.cache.get(channelId) ?? await client.channels.fetch(channelId).catch(() => null);
        if (!channel || channel.type !== ChannelType.GuildText) {
            if (managed) { delete loadState().channels[channelId]; saveState(); }
            return;
        }

        const users = new Set(list.map(m => m.user)).size;
        const busy = list.length >= trigger && users >= minUsers;
        const current = channel.rateLimitPerUser ?? 0;
        const ladder = steps();
        const canChange = now - (lastChange.get(channelId) ?? 0) >= cooldownMs;

        if (busy) {
            calmSince.delete(channelId);
            if (!canChange) return;
            const next = ladder.find(step => step > current);
            if (!next) return;
            const base = managed ? managed.base : current;
            if (await changeSlowmode(channel, next, `Auto slowmode: ${list.length} messages from ${users} members in ${windowMs / 1000}s`)) {
                loadState().channels[channelId] = { base };
                saveState();
                await log(client, `<#${channelId}>: Slowmode raised from **${describe(current)}** to **${describe(next)}** (${list.length} messages from ${users} members in ${windowMs / 1000} s).`);
            }
            return;
        }

        if (!managed) return;

        if (list.length > calmMessages) { calmSince.delete(channelId); return; }
        if (!calmSince.has(channelId)) calmSince.set(channelId, now);
        if (now - calmSince.get(channelId) < calmMs || !canChange) return;

        const base = managed.base ?? 0;
        if (current <= base) {
            delete loadState().channels[channelId];
            saveState();
            calmSince.delete(channelId);
            return;
        }
        const lower = [...ladder].reverse().find(step => step < current && step > base);
        const target = lower ?? base;
        if (await changeSlowmode(channel, target, 'Auto slowmode: channel is calm again')) {
            calmSince.set(channelId, now);
            if (target <= base) {
                delete loadState().channels[channelId];
                saveState();
                calmSince.delete(channelId);
            }
            await log(client, `<#${channelId}>: Slowmode lowered from **${describe(current)}** to **${describe(target)}**${target <= base ? ' – channel is calm again.' : '.'}`);
        }
    }

    const timer = setInterval(async () => {
        if (!settings().enabled) return;
        const now = Date.now();
        const ids = new Set([...activity.keys(), ...Object.keys(loadState().channels)]);
        for (const id of ids) {
            try { await checkChannel(id, now); } catch (err) { console.error('[AutoSlowmode] Error:', err.message); }
        }
    }, num(settings().check_interval_seconds, 5, 1) * 1000);
    timer.unref?.();
}

module.exports = { setupAutoSlowmode };
