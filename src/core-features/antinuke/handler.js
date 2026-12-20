'use strict';

const { Events, AuditLogEvent } = require('discord.js');
const {
    settings, num, isEnabled, weightOf, hasDangerousPermission, isWhitelisted, findAuditEntry, sendLog,
} = require('./utils');
const threat = require('./threat');
const quarantine = require('./quarantine');
const restore = require('./restore');

const recentActions = new Map();
const busy = new Set();

const keyOf = (guild, userId) => `${guild.id}:${userId}`;

function recentFor(key) {
    const windowMs = num(settings.restore_window_seconds, 300) * 1000;
    const actions = (recentActions.get(key) ?? []).filter((a) => Date.now() - a.ts <= windowMs);
    recentActions.set(key, actions);
    return actions;
}

async function register(guild, executorId, type, data = {}) {
    if (!isEnabled() || !executorId) return;
    if (await isWhitelisted(guild, executorId)) return;

    const action = { type, ts: Date.now(), data };

    if (quarantine.isQuarantined(executorId)) {
        await restore.undoAction(guild, action);
        return;
    }

    const key = keyOf(guild, executorId);
    recentFor(key).push(action);
    const score = threat.add(key, weightOf(type), type);
    const threshold = num(settings.threshold, 10);

    if (score >= threshold && !busy.has(key)) {
        busy.add(key);
        try {
            await respond(guild, executorId, key, score, threshold);
        } catch (error) {
            console.error('[AntiNuke] Error while reacting:', error);
        } finally {
            setTimeout(() => busy.delete(key), 30_000).unref();
        }
    }
}

async function respond(guild, executorId, key, score, threshold) {
    const history = threat.get(key).history;
    const reason = `Threat score ${score.toFixed(1)} / ${threshold}`;

    const quarantineResult = await quarantine.quarantineMember(guild, executorId, reason, score);
    const actions = recentFor(key);
    recentActions.delete(key);
    threat.reset(key);
    const restored = await restore.undoAll(guild, actions);

    const lines = [
        `**Perpetrator:** <@${executorId}> (\`${executorId}\`)`,
        `**Threat score:** ${score.toFixed(1)} (threshold: ${threshold})`,
        `**Actions:** ${history.map((h) => `${h.type} (+${h.points})`).join(', ') || '–'}`,
        `**Quarantine:** ${quarantineResult.text}`,
        restored.length ? `**Restored:**\n${restored.map((r) => `> ${r}`).join('\n')}` : '**Restored:** nothing needed',
        `-# Release with \`/antinuke release\``,
    ];
    await sendLog(guild, '🚨 AntiNuke: Quarantine', lines);

    if (settings.notify_owner !== false) {
        const owner = await guild.fetchOwner().catch(() => null);
        await owner?.send(
            `🚨 **AntiNuke on ${guild.name}:** <@${executorId}> was quarantined (${reason}).\n`
            + (restored.length ? `${restored.length} action(s) were reverted.` : ''),
        ).catch(() => {});
    }
}

async function onChannelDelete(channel) {
    if (!isEnabled() || !channel.guild || channel.isThread?.()) return;
    const snapshot = restore.snapshotChannel(channel);
    const entry = await findAuditEntry(channel.guild, AuditLogEvent.ChannelDelete, channel.id);
    if (entry) await register(channel.guild, entry.executorId, 'channel_delete', { snapshot });
}

async function onChannelCreate(channel) {
    if (!isEnabled() || !channel.guild || channel.isThread?.()) return;
    const entry = await findAuditEntry(channel.guild, AuditLogEvent.ChannelCreate, channel.id);
    if (entry) await register(channel.guild, entry.executorId, 'channel_create', { id: channel.id, name: channel.name });
}

async function onRoleDelete(role) {
    if (!isEnabled()) return;
    const snapshot = restore.snapshotRole(role);
    const entry = await findAuditEntry(role.guild, AuditLogEvent.RoleDelete, role.id);
    if (entry) await register(role.guild, entry.executorId, 'role_delete', { snapshot });
}

async function onRoleCreate(role) {
    if (!isEnabled() || role.managed) return;
    const entry = await findAuditEntry(role.guild, AuditLogEvent.RoleCreate, role.id);
    if (entry) await register(role.guild, entry.executorId, 'role_create', { id: role.id, name: role.name });
}

async function onRoleUpdate(oldRole, newRole) {
    if (!isEnabled()) return;
    const gained = !hasDangerousPermission(oldRole.permissions) && hasDangerousPermission(newRole.permissions);
    if (!gained) return;
    const entry = await findAuditEntry(newRole.guild, AuditLogEvent.RoleUpdate, newRole.id);
    if (entry) {
        await register(newRole.guild, entry.executorId, 'role_permission_grant', {
            roleId: newRole.id,
            oldPermissions: oldRole.permissions.bitfield.toString(),
        });
    }
}

async function onMemberUpdate(oldMember, newMember) {
    if (!isEnabled() || oldMember.partial) return;
    const added = newMember.roles.cache.filter((r) => !oldMember.roles.cache.has(r.id) && hasDangerousPermission(r.permissions));
    if (added.size === 0) return;
    const entry = await findAuditEntry(newMember.guild, AuditLogEvent.MemberRoleUpdate, newMember.id);
    if (entry) {
        await register(newMember.guild, entry.executorId, 'dangerous_role_assign', {
            memberId: newMember.id,
            roleIds: [...added.keys()],
        });
    }
}

async function onBanAdd(ban) {
    if (!isEnabled()) return;
    const entry = await findAuditEntry(ban.guild, AuditLogEvent.MemberBanAdd, ban.user.id);
    if (entry) await register(ban.guild, entry.executorId, 'member_ban', { userId: ban.user.id });
}

async function onMemberRemove(member) {
    if (!isEnabled()) return;
    const entry = await findAuditEntry(member.guild, AuditLogEvent.MemberKick, member.id);
    if (entry) await register(member.guild, entry.executorId, 'member_kick', { userId: member.id });
}

async function onMemberAdd(member) {
    if (!isEnabled() || !member.user.bot) return;
    const entry = await findAuditEntry(member.guild, AuditLogEvent.BotAdd, member.id);
    if (entry) await register(member.guild, entry.executorId, 'bot_add', { botId: member.id });
}

async function onWebhooksUpdate(channel) {
    if (!isEnabled() || !channel.guild) return;
    const entry = await findAuditEntry(channel.guild, AuditLogEvent.WebhookCreate);
    if (entry) await register(channel.guild, entry.executorId, 'webhook_create', { webhookId: entry.targetId });
}

function setupAntinuke(client) {
    const safe = (fn) => (...args) => fn(...args).catch((error) => console.error('[AntiNuke] Error:', error));
    client.on(Events.ChannelDelete, safe(onChannelDelete));
    client.on(Events.ChannelCreate, safe(onChannelCreate));
    client.on(Events.GuildRoleDelete, safe(onRoleDelete));
    client.on(Events.GuildRoleCreate, safe(onRoleCreate));
    client.on(Events.GuildRoleUpdate, safe(onRoleUpdate));
    client.on(Events.GuildMemberUpdate, safe(onMemberUpdate));
    client.on(Events.GuildBanAdd, safe(onBanAdd));
    client.on(Events.GuildMemberRemove, safe(onMemberRemove));
    client.on(Events.GuildMemberAdd, safe(onMemberAdd));
    client.on(Events.WebhooksUpdate, safe(onWebhooksUpdate));
}

module.exports = { setupAntinuke, register };
