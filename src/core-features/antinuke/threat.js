'use strict';

const { settings, num } = require('./utils');

const scores = new Map();

function decayed(entry, now) {
    const halfLife = num(settings.half_life_seconds, 60) * 1000;
    return entry.value * 0.5 ** ((now - entry.ts) / halfLife);
}

function add(key, points, type) {
    const now = Date.now();
    const entry = scores.get(key) ?? { value: 0, ts: now, history: [] };
    entry.value = decayed(entry, now) + points;
    entry.ts = now;
    entry.history.push({ type, points, ts: now });
    entry.history = entry.history.slice(-15);
    scores.set(key, entry);
    return entry.value;
}

function get(key) {
    const entry = scores.get(key);
    if (!entry) return { value: 0, history: [] };
    return { value: decayed(entry, Date.now()), history: entry.history };
}

function reset(key) {
    scores.delete(key);
}

setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of scores) {
        if (decayed(entry, now) < 0.1) scores.delete(key);
    }
}, 60_000).unref();

module.exports = { add, get, reset };
