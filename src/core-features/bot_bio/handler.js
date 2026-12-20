'use strict';

const { Events, ActivityType } = require('discord.js');
const config = require('../../../config.json');

const bio = config['core-features']?.bot_bio ?? {};

const MAX_DESCRIPTION = 400;
const MIN_ROTATE_SECONDS = 15;

const ACTIVITY_TYPES = {
    playing: ActivityType.Playing,
    watching: ActivityType.Watching,
    listening: ActivityType.Listening,
    competing: ActivityType.Competing,
    streaming: ActivityType.Streaming,
    custom: ActivityType.Custom,
};

const STATUSES = new Set(['online', 'idle', 'dnd', 'invisible']);

function fillPlaceholders(text, client) {
    const guild = client.guilds.cache.get(String(config.guildId ?? '').trim()) ?? client.guilds.cache.first();
    return String(text ?? '')
        .replaceAll('{server}', guild?.name ?? 'Server')
        .replaceAll('{members}', String(guild?.memberCount ?? 0))
        .replaceAll('{channels}', String(guild?.channels.cache.size ?? 0))
        .replaceAll('{bot}', client.user.username);
}

function buildActivity(entry, client) {
    const text = fillPlaceholders(entry?.text, client).trim();
    if (!text) return null;
    const type = ACTIVITY_TYPES[String(entry.type ?? 'playing').toLowerCase()] ?? ActivityType.Playing;
    if (type === ActivityType.Custom) return { name: 'Custom Status', state: text.slice(0, 128), type };
    const activity = { name: text.slice(0, 128), type };
    if (type === ActivityType.Streaming && entry.url) activity.url = String(entry.url);
    return activity;
}

async function applyDescription(client) {
    const description = fillPlaceholders(bio.description, client).trim();
    if (!description) return;
    if (description.length > MAX_DESCRIPTION) {
        console.warn(`[BotBio] Description is ${description.length} characters long, ${MAX_DESCRIPTION} are allowed. It will be truncated.`);
    }
    const final = description.slice(0, MAX_DESCRIPTION);

    const application = await client.application.fetch().catch(() => client.application);
    if (application.description === final) return;
    await client.application.edit({ description: final }).then(
        () => console.log('[BotBio] Description updated.'),
        (error) => console.error('[BotBio] Description could not be set:', error.message),
    );
}

function applyPresence(client, index) {
    const entries = Array.isArray(bio.activities) ? bio.activities : [];
    const activity = entries.length ? buildActivity(entries[index % entries.length], client) : null;
    const status = STATUSES.has(String(bio.status)) ? String(bio.status) : 'online';
    client.user.setPresence({ status, activities: activity ? [activity] : [] });
}

function setupBotBio(client) {
    client.once(Events.ClientReady, async () => {
        if (bio.enabled === false) return;

        await applyDescription(client);

        applyPresence(client, 0);
        const entries = Array.isArray(bio.activities) ? bio.activities : [];
        if (entries.length > 1) {
            const seconds = Math.max(Number(bio.rotate_seconds) || 30, MIN_ROTATE_SECONDS);
            let index = 0;
            setInterval(() => applyPresence(client, ++index), seconds * 1000).unref();
        }
    });
}

module.exports = { setupBotBio, fillPlaceholders };
