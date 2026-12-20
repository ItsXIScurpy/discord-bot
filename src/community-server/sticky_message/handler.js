'use strict';

const fs = require('fs');
const path = require('path');
const {
    Events, MessageFlags, ContainerBuilder, TextDisplayBuilder, SeparatorBuilder,
    MediaGalleryBuilder, MediaGalleryItemBuilder,
} = require('discord.js');
const config = require('../../../config.json');

const DATA_FILE = path.join(__dirname, '..', '..', '..', 'data', 'sticky.json');

function settings() {
    return config['community-server']?.sticky_message ?? config['core-features']?.sticky_message ?? {};
}

function loadState() {
    try { return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch { return {}; }
}

function saveState(state) {
    fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
    fs.writeFileSync(DATA_FILE, JSON.stringify(state, null, 2));
}

function buildPayload(entry) {
    const text = v => (typeof v === 'string' ? v.trim() : '');
    const title = text(entry.title);
    const body = text(entry.description) || text(entry.content);
    const footer = text(entry.footer);
    const gallery = text(entry.gallery_url);
    const main = [title ? `## ${title}` : '', body].filter(Boolean).join('\n').slice(0, 3500);
    if (!main && !gallery) return null;

    const container = new ContainerBuilder();
    if (gallery) {
        container.addMediaGalleryComponents(
            new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(gallery)),
        );
    }
    if (main) container.addTextDisplayComponents(new TextDisplayBuilder().setContent(main));
    if (footer) {
        container.addSeparatorComponents(new SeparatorBuilder());
        container.addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# ${footer.slice(0, 500)}`));
    }
    return { components: [container], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}
function setupStickyMessage(client) {
    const timers = new Map();
    const busy = new Set();

    async function repost(channel, entry) {
        if (busy.has(channel.id)) return;
        busy.add(channel.id);
        try {
            const payload = buildPayload(entry);
            if (!payload) return;

            const state = loadState();
            const oldId = state[channel.id];
            const sent = await channel.send(payload);
            state[channel.id] = sent.id;
            saveState(state);

            if (oldId) await channel.messages.delete(oldId).catch(() => {});
        } catch (err) {
            console.error(`[Sticky] Error in ${channel.id}:`, err.message);
        } finally {
            busy.delete(channel.id);
        }
    }

    function schedule(channel, entry) {
        clearTimeout(timers.get(channel.id));
        const delay = Math.max(1, Number(settings().delay_seconds) || 3) * 1000;
        timers.set(channel.id, setTimeout(() => {
            timers.delete(channel.id);
            repost(channel, entry);
        }, delay));
    }

    function findEntry(channelId) {
        const list = Array.isArray(settings().messages) ? settings().messages : [];
        return list.find(e => e && typeof e.channel_id === 'string' && e.channel_id.trim() === channelId);
    }

    client.on(Events.MessageCreate, message => {
        if (!settings().enabled || !message.guild) return;
        if (message.author?.id === client.user?.id) return;
        const entry = findEntry(message.channelId);
        if (entry) schedule(message.channel, entry);
    });

    client.once(Events.ClientReady, async () => {
        if (!settings().enabled) return;
        const list = Array.isArray(settings().messages) ? settings().messages : [];
        for (const entry of list) {
            const id = typeof entry?.channel_id === 'string' ? entry.channel_id.trim() : '';
            if (!id) continue;
            try {
                const channel = await client.channels.fetch(id);
                if (!channel?.isTextBased() || !channel.guild) continue;
                const state = loadState();
                const last = await channel.messages.fetch({ limit: 1 });
                if (state[id] && last.first()?.id === state[id]) continue;
                await repost(channel, entry);
            } catch (err) {
                console.error(`[Sticky] Channel ${id} not reachable:`, err.message);
            }
        }
    });
}

module.exports = { setupStickyMessage, buildPayload };
