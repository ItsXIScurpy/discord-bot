'use strict';

const fs = require('fs');
const path = require('path');
const config = require('../../../config.json');

const DATA_FILE = path.join(__dirname, '..', '..', '..', 'data', 'invites.json');
const BACKUP_FILE = `${DATA_FILE}.bak`;

function settings() {
    return config['community-server']?.invite_tracker ?? {};
}

function num(value, fallback, min = 1) {
    const n = Math.floor(Number(value));
    return Number.isFinite(n) && n >= min ? n : fallback;
}

let cache = null;
let saveTimer = null;

function readFile(file) {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return { users: parsed.users ?? {}, guilds: parsed.guilds ?? {} };
}

function load() {
    if (cache) return cache;
    if (!fs.existsSync(DATA_FILE) && !fs.existsSync(BACKUP_FILE)) {
        cache = { users: {}, guilds: {} };
        return cache;
    }
    try {
        cache = readFile(DATA_FILE);
    } catch (err) {
        console.error('[InviteTracker] invites.json unreadable, trying backup:', err.message);
        try {
            cache = readFile(BACKUP_FILE);
            console.warn('[InviteTracker] Data restored from invites.json.bak.');
        } catch {
            throw new Error('Invite data corrupted and no readable backup: ' + DATA_FILE);
        }
    }
    return cache;
}

function flush() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (!cache) return;
    fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
    const tmp = `${DATA_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(cache, null, 2));
    if (fs.existsSync(DATA_FILE)) fs.copyFileSync(DATA_FILE, BACKUP_FILE);
    fs.renameSync(tmp, DATA_FILE);
}

function flushSafe() {
    try { flush(); } catch (err) { console.error('[InviteTracker] Saving failed:', err.message); }
}

function scheduleSave() {
    if (saveTimer) return;
    saveTimer = setTimeout(flushSafe, 2000);
    saveTimer.unref?.();
}

process.on('exit', () => { if (cache) flushSafe(); });
for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK']) {
    process.on(sig, () => { if (cache) flushSafe(); process.exit(0); });
}

function hasUser(memberId) {
    return Boolean(load().users[memberId]);
}

function recordJoin(memberId, inviterId, code, joinedAt = Date.now()) {
    load().users[memberId] = { inviter: inviterId ?? null, code: code ?? null, joinedAt, left: false };
    flushSafe();
}

function markLeft(memberId) {
    const entry = load().users[memberId];
    if (!entry || entry.left) return;
    entry.left = true;
    scheduleSave();
}

function saveSnapshot(guildId, invitesMap) {
    load().guilds[guildId] = { seenAt: Date.now(), invites: Object.fromEntries(invitesMap) };
    scheduleSave();
}

function loadSnapshot(guildId) {
    const entry = load().guilds[guildId];
    if (!entry) return null;
    return { seenAt: entry.seenAt ?? 0, invites: new Map(Object.entries(entry.invites ?? {})) };
}

function invitedBy(inviterId) {
    return Object.entries(load().users)
        .filter(([, e]) => e.inviter === inviterId && !e.left)
        .sort((a, b) => b[1].joinedAt - a[1].joinedAt)
        .map(([id]) => id);
}

function ranking() {
    const map = new Map();
    for (const [memberId, e] of Object.entries(load().users)) {
        if (!e.inviter || e.left) continue;
        if (!map.has(e.inviter)) map.set(e.inviter, []);
        map.get(e.inviter).push([memberId, e.joinedAt]);
    }
    return [...map.entries()]
        .map(([inviterId, list]) => ({ inviterId, members: list.sort((a, b) => b[1] - a[1]).map(([id]) => id) }))
        .sort((a, b) => b.members.length - a.members.length);
}

module.exports = {
    settings, num, hasUser, recordJoin, markLeft, saveSnapshot, loadSnapshot, invitedBy, ranking, flush: flushSafe,
};
