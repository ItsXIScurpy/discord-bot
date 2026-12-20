'use strict';

const recentMessages = new Map();

function track(message, rule) {
    const max = Number(rule.max_messages) || 5;
    const windowMs = (Number(rule.interval_seconds) || 5) * 1000;
    const key = `${message.guildId}:${message.author.id}`;
    const now = Date.now();

    const entries = (recentMessages.get(key) ?? []).filter((e) => now - e.ts < windowMs);
    entries.push({ message, ts: now });
    recentMessages.set(key, entries);

    if (entries.length > max) {
        recentMessages.delete(key);
        return entries.map((e) => e.message);
    }
    return null;
}

setInterval(() => {
    const now = Date.now();
    for (const [key, entries] of recentMessages) {
        if (entries.every((e) => now - e.ts > 60_000)) recentMessages.delete(key);
    }
}, 60_000).unref();

module.exports = { name: 'spam', track };
