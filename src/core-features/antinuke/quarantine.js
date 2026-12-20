'use strict';

const fs = require('fs');
const path = require('path');
const { settings } = require('./utils');

const DATA_FILE = path.join(__dirname, '../../../data/quarantine.json');
const QUARANTINE_ROLE_NAME = 'Quarantine';
const MAX_TIMEOUT_MS = 28 * 24 * 60 * 60 * 1000;

function load() {
    try {
        if (fs.existsSync(DATA_FILE)) return JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));
    } catch { }
    return {};
}

function save(data) {
    fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf-8');
}

function isQuarantined(userId) {
    return Boolean(load()[userId]);
}

async function getQuarantineRole(guild) {
    const configuredId = String(settings.quarantine_role_id ?? '').trim();
    if (configuredId) {
        const role = guild.roles.cache.get(configuredId) ?? await guild.roles.fetch(configuredId).catch(() => null);
        if (role) return role;
    }
    const existing = guild.roles.cache.find((r) => r.name === QUARANTINE_ROLE_NAME);
    if (existing) return existing;
    return guild.roles.create({
        name: QUARANTINE_ROLE_NAME,
        permissions: [],
        color: 0x808080,
        reason: 'AntiNuke: quarantine role',
    });
}

async function quarantineMember(guild, userId, reason, score) {
    const member = guild.members.cache.get(userId) ?? await guild.members.fetch(userId).catch(() => null);
    if (!member) return { ok: false, text: 'User is no longer on the server' };

    if (member.user.bot) {
        const kicked = await member.kick(`AntiNuke: ${reason}`).then(() => true).catch(() => false);
        return { ok: kicked, text: kicked ? 'Bot was kicked' : 'Bot could not be kicked (role hierarchy?)' };
    }

    const data = load();
    const removable = member.roles.cache.filter((r) => r.id !== guild.id && !r.managed);
    const managedIds = member.roles.cache.filter((r) => r.managed).map((r) => r.id);
    const previous = data[userId]?.roles ?? [];
    data[userId] = {
        roles: [...new Set([...previous, ...removable.map((r) => r.id)])],
        at: Date.now(),
        reason,
        score: Math.round(score * 10) / 10,
    };
    save(data);

    const steps = [];
    try {
        const qRole = await getQuarantineRole(guild);
        await member.roles.set([...managedIds, qRole.id], `AntiNuke: ${reason}`);
        steps.push('Roles removed, quarantine role assigned');
    } catch (error) {
        console.error('[AntiNuke] Roles could not be removed:', error.message);
        steps.push(`⚠️ Roles could not be removed (${error.message})`);
    }

    if (settings.timeout_quarantine !== false) {
        const ok = await member.timeout(MAX_TIMEOUT_MS, `AntiNuke: ${reason}`).then(() => true).catch(() => false);
        steps.push(ok ? 'Timeout (28 days) set' : '⚠️ Timeout not possible');
    }
    return { ok: true, text: steps.join(', ') };
}

async function releaseMember(guild, userId) {
    const data = load();
    const entry = data[userId];
    if (!entry) return { ok: false, text: 'This user is not in quarantine.' };

    const member = guild.members.cache.get(userId) ?? await guild.members.fetch(userId).catch(() => null);
    if (member) {
        const managedIds = member.roles.cache.filter((r) => r.managed).map((r) => r.id);
        const restoreIds = entry.roles.filter((id) => guild.roles.cache.has(id));
        await member.roles.set([...managedIds, ...restoreIds], 'AntiNuke: quarantine lifted').catch((error) => {
            console.error('[AntiNuke] Roles could not be restored:', error.message);
        });
        await member.timeout(null, 'AntiNuke: quarantine lifted').catch(() => {});
    }
    delete data[userId];
    save(data);
    return { ok: true, text: `${entry.roles.length} role(s) restored`, member };
}

module.exports = { isQuarantined, quarantineMember, releaseMember };
