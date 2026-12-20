'use strict';

const fs = require('fs');
const path = require('path');
const config = require('../../../config.json');

const BACKUP_DIR = path.join(__dirname, '..', '..', '..', 'data', 'backups');

function settings() {
    return config.extras?.server_backup ?? config['core-features']?.server_backup ?? {};
}

function num(value, fallback, min = 0) {
    const n = Number(value);
    return Number.isFinite(n) && n >= min ? n : fallback;
}

function newId() {
    return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

function writeAtomic(file, data) {
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, file);
}

function saveBackup(snapshot) {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    writeAtomic(path.join(BACKUP_DIR, `${snapshot.meta.id}.json`), snapshot);
    writeAtomic(path.join(BACKUP_DIR, `${snapshot.meta.id}.meta.json`), snapshot.meta);
}

function safeId(id) {
    return typeof id === 'string' && /^[a-z0-9]+$/i.test(id) ? id : null;
}

function loadBackup(id) {
    const clean = safeId(id);
    if (!clean) return null;
    try {
        return JSON.parse(fs.readFileSync(path.join(BACKUP_DIR, `${clean}.json`), 'utf8'));
    } catch {
        return null;
    }
}

function listBackups(guildId) {
    if (!fs.existsSync(BACKUP_DIR)) return [];
    const metas = [];
    for (const file of fs.readdirSync(BACKUP_DIR)) {
        if (!file.endsWith('.meta.json')) continue;
        try {
            const meta = JSON.parse(fs.readFileSync(path.join(BACKUP_DIR, file), 'utf8'));
            if (!guildId || meta.guildId === guildId) metas.push(meta);
        } catch { }
    }
    return metas.sort((a, b) => b.createdAt - a.createdAt);
}

function deleteBackup(id) {
    const clean = safeId(id);
    if (!clean) return false;
    let removed = false;
    for (const file of [`${clean}.json`, `${clean}.meta.json`]) {
        try { fs.rmSync(path.join(BACKUP_DIR, file)); removed = true; } catch { }
    }
    return removed;
}

function enforceLimit(guildId) {
    const max = Math.min(Math.max(Math.floor(num(settings().max_backups, 10, 1)), 1), 25);
    const all = listBackups(guildId);
    while (all.length > max) {
        const autoIndex = [...all].reverse().findIndex(m => m.auto);
        const victim = autoIndex === -1 ? all[all.length - 1] : all[all.length - 1 - autoIndex];
        deleteBackup(victim.id);
        all.splice(all.indexOf(victim), 1);
    }
}

module.exports = { settings, num, newId, saveBackup, loadBackup, listBackups, deleteBackup, enforceLimit };
