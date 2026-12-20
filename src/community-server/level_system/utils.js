'use strict';

const fs = require('fs');
const path = require('path');
const config = require('../../../config.json');

const DATA_FILE = path.join(__dirname, '..', '..', '..', 'data', 'levels.json');

function settings() {
    return config['community-server']?.level_system ?? {};
}

function num(value, fallback, min = 0) {
    const n = Number(value);
    return Number.isFinite(n) && n >= min ? n : fallback;
}

function idList(value) {
    return (Array.isArray(value) ? value : []).filter(v => typeof v === 'string' && v.trim()).map(v => v.trim());
}

function xpForNext(level) {
    const s = settings();
    const base = num(s.level_xp_base, 1500, 1);
    const step = num(s.level_xp_step, 250);
    const curve = num(s.level_xp_curve, 40);
    return Math.round(base + step * level + curve * level * level);
}

function totalXpForLevel(level) {
    let total = 0;
    for (let i = 0; i < level; i++) total += xpForNext(i);
    return total;
}

function levelFromXp(xp) {
    let level = 0;
    let remaining = xp;
    while (remaining >= xpForNext(level)) {
        remaining -= xpForNext(level);
        level++;
    }
    return { level, current: remaining, needed: xpForNext(level) };
}

let cache = null;
let saveTimer = null;
const BACKUP_FILE = `${DATA_FILE}.bak`;

function readFile(file) {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return { users: parsed.users ?? {} };
}

function load() {
    if (cache) return cache;
    if (!fs.existsSync(DATA_FILE) && !fs.existsSync(BACKUP_FILE)) {
        cache = { users: {} };
        return cache;
    }
    try {
        cache = readFile(DATA_FILE);
    } catch (err) {
        console.error('[Level] levels.json unreadable, trying backup:', err.message);
        try {
            cache = readFile(BACKUP_FILE);
            console.warn('[Level] Data restored from levels.json.bak.');
        } catch {
            throw new Error('Level data is corrupted and no readable backup exists. Check file: ' + DATA_FILE);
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

function scheduleSave() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
        try { flush(); } catch (err) { console.error('[Level] Saving failed:', err.message); }
    }, 2000);
    saveTimer.unref?.();
}
function getUser(userId) {
    const data = load();
    if (!data.users[userId]) data.users[userId] = { xp: 0, messages: 0, voiceMinutes: 0 };
    return data.users[userId];
}

function peekUser(userId) {
    return load().users[userId] ?? { xp: 0, messages: 0, voiceMinutes: 0 };
}

function addXp(userId, amount, kind) {
    const user = getUser(userId);
    const before = levelFromXp(user.xp).level;
    user.xp += amount;
    if (kind === 'message') user.messages += 1;
    if (kind === 'voice') user.voiceMinutes += 1;
    const after = levelFromXp(user.xp).level;
    if (after > before) flush(); else scheduleSave();
    return { before, after, xp: user.xp };
}

function ranking() {
    return Object.entries(load().users)
        .map(([id, u]) => ({ id, ...u }))
        .sort((a, b) => b.xp - a.xp);
}

function rankOf(userId) {
    const index = ranking().findIndex(u => u.id === userId);
    return index === -1 ? null : index + 1;
}

function roleRewards() {
    const list = Array.isArray(settings().role_rewards) ? settings().role_rewards : [];
    return list
        .map(r => ({ level: Number(r?.level), roleId: typeof r?.role_id === 'string' ? r.role_id.trim() : '' }))
        .filter(r => Number.isInteger(r.level) && r.level > 0 && r.roleId)
        .sort((a, b) => a.level - b.level);
}

function flushSafe() { try { flush(); } catch { } }
process.on('exit', flushSafe);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK']) {
    process.on(sig, () => { flushSafe(); process.exit(0); });
}

module.exports = {
    settings, num, idList,
    xpForNext, totalXpForLevel, levelFromXp,
    addXp, peekUser, ranking, rankOf, roleRewards, flush,
};
