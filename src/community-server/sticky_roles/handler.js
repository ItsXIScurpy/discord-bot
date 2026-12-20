'use strict';

const fs = require('fs');
const path = require('path');
const { Events } = require('discord.js');
const config = require('../../../config.json');

const DATA_FILE = path.join(__dirname, '..', '..', '..', 'data', 'sticky_roles.json');
const BACKUP_FILE = `${DATA_FILE}.bak`;

function settings() {
    return config['community-server']?.sticky_roles ?? {};
}

function ignoredRoleIds() {
    const list = Array.isArray(settings().ignored_roles) ? settings().ignored_roles : [];
    return new Set(list.filter(v => typeof v === 'string' && v.trim()).map(v => v.trim()));
}

let cache = null;
let saveTimer = null;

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
        console.error('[StickyRoles] sticky_roles.json unreadable, trying backup:', err.message);
        try {
            cache = readFile(BACKUP_FILE);
        } catch {
            throw new Error('Sticky roles data corrupted and no readable backup: ' + DATA_FILE);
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
        try { flush(); } catch (err) { console.error('[StickyRoles] Saving failed:', err.message); }
    }, 2000);
    saveTimer.unref?.();
}

function flushSafe() { try { flush(); } catch { } }
process.on('exit', flushSafe);

function rememberableRoles(member) {
    const ignored = ignoredRoleIds();
    return member.roles.cache
        .filter(role => role.id !== member.guild.id && !role.managed && !ignored.has(role.id))
        .map(role => role.id);
}

function remember(member) {
    if (member.user.bot) return;
    const roles = rememberableRoles(member);
    const data = load();
    const old = data.users[member.id];
    if (old && old.length === roles.length && old.every(id => roles.includes(id))) return;
    if (roles.length) data.users[member.id] = roles;
    else delete data.users[member.id];
    scheduleSave();
}

async function restore(member) {
    if (member.user.bot) return;
    const saved = load().users[member.id];
    if (!Array.isArray(saved) || !saved.length) return;

    const me = member.guild.members.me;
    const ignored = ignoredRoleIds();
    const restorable = [];
    for (const roleId of saved) {
        const role = member.guild.roles.cache.get(roleId);
        if (!role || role.managed || role.id === member.guild.id || ignored.has(roleId)) continue;
        if (!me || role.comparePositionTo(me.roles.highest) >= 0) continue;
        if (!member.roles.cache.has(roleId)) restorable.push(roleId);
    }
    if (!restorable.length) return;

    try {
        await member.roles.add(restorable, 'Sticky Roles: roles restored after rejoining');
        console.log(`[StickyRoles] ${member.user.tag}: restored ${restorable.length} role(s).`);
    } catch (err) {
        console.error(`[StickyRoles] Roles for ${member.user.tag} could not be assigned:`, err.message);
    }
}

function setupStickyRoles(client) {
    client.once(Events.ClientReady, async () => {
        if (!settings().enabled) return;
        for (const guild of client.guilds.cache.values()) {
            try {
                const members = await guild.members.fetch();
                for (const member of members.values()) remember(member);
            } catch (err) {
                console.error(`[StickyRoles] Members of ${guild.name} could not be loaded:`, err.message);
            }
        }
    });

    client.on(Events.GuildMemberUpdate, (oldMember, newMember) => {
        if (!settings().enabled) return;
        remember(newMember);
    });

    client.on(Events.GuildMemberAdd, async member => {
        if (!settings().enabled) return;
        await restore(member);
    });
}

module.exports = { setupStickyRoles };
