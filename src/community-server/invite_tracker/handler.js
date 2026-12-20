'use strict';

const {
    Events, PermissionFlagsBits, MessageFlags,
    ContainerBuilder, TextDisplayBuilder,
} = require('discord.js');
const u = require('./utils');
const { buildAdminContainer } = require('./view');

const inviteCache = new Map();
const recentlyDeleted = new Map();

function snapshot(invites) {
    const map = new Map();
    for (const invite of invites.values()) {
        map.set(invite.code, { uses: invite.uses ?? 0, inviterId: invite.inviter?.id ?? null, maxUses: invite.maxUses ?? 0 });
    }
    return map;
}

async function fetchSnapshot(guild) {
    const me = guild.members.me;
    if (!me?.permissions.has(PermissionFlagsBits.ManageGuild)) return null;
    try {
        const map = snapshot(await guild.invites.fetch());
        if (guild.vanityURLCode) {
            const vanity = await guild.fetchVanityData().catch(() => null);
            if (vanity) map.set(vanity.code, { uses: vanity.uses ?? 0, inviterId: null, maxUses: 0 });
        }
        return map;
    } catch (err) {
        console.error(`[InviteTracker] Could not read invites of ${guild.name}:`, err.message);
        return null;
    }
}

function findUsedInvite(before, after, deleted) {
    if (after) {
        const increased = [...after.entries()].filter(([code, now]) => now.uses > (before?.get(code)?.uses ?? 0));
        if (increased.length === 1) return { code: increased[0][0], ...increased[0][1] };
        if (increased.length > 1) return null;
    }
    const gone = [...(before?.entries() ?? [])]
        .filter(([code]) => !after?.has(code))
        .map(([code, old]) => ({ code, ...old }))
        .concat(deleted ?? [])
        .filter(inv => inv.maxUses > 0 && inv.uses + 1 >= inv.maxUses);
    return gone.length === 1 ? gone[0] : null;
}

async function reconcileOffline(guild, saved, current) {
    if (!saved) return;
    const increased = [...current.entries()].filter(([code, now]) => now.uses > (saved.invites.get(code)?.uses ?? 0));

    const members = await guild.members.fetch();
    const missed = [...members.values()].filter(m =>
        !m.user.bot && m.joinedTimestamp > saved.seenAt && !u.hasUser(m.id));
    if (!missed.length) return;

    const single = increased.length === 1 ? increased[0] : null;
    for (const m of missed) {
        const inviterId = single && single[1].inviterId && single[1].inviterId !== m.id ? single[1].inviterId : null;
        u.recordJoin(m.id, inviterId, single?.[0] ?? null, m.joinedTimestamp);
    }
    console.log(`[InviteTracker] Backfilled ${missed.length} join(s) from offline time${single ? '' : ' (without attribution, ambiguous)'}.`);
}

async function sendLog(client, member, used, inviterId) {
    const id = typeof u.settings().log_channel_id === 'string' ? u.settings().log_channel_id.trim() : '';
    if (!id) return;
    const channel = await client.channels.fetch(id).catch(() => null);
    if (!channel?.isTextBased?.() || !channel.send) return;

    const total = inviterId ? u.invitedBy(inviterId).length : 0;
    const who = inviterId ? `<@${inviterId}> (now \`${total}\` invites)` : 'unknown';
    const container = new ContainerBuilder().addTextDisplayComponents(new TextDisplayBuilder().setContent(
        `### New Member\n<@${member.id}> joined.\n**Invited by:** ${who}` +
        (used ? `\n**Invite:** \`${used.code}\`` : ''),
    ));
    await channel.send({ components: [container], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } }).catch(() => {});
}

function setupInviteTracker(client) {
    let queue = Promise.resolve();

    client.once(Events.ClientReady, async () => {
        if (!u.settings().enabled) return;
        for (const guild of client.guilds.cache.values()) {
            const snap = await fetchSnapshot(guild);
            if (!snap) {
                console.warn(`[InviteTracker] ${guild.name}: The bot is missing the "Manage Server" permission – invites cannot be tracked.`);
                continue;
            }
            try { await reconcileOffline(guild, u.loadSnapshot(guild.id), snap); } catch (err) {
                console.error('[InviteTracker] Backfill failed:', err.message);
            }
            inviteCache.set(guild.id, snap);
            u.saveSnapshot(guild.id, snap);
        }
    });

    client.on(Events.InviteCreate, invite => {
        if (!u.settings().enabled || !invite.guild) return;
        const map = inviteCache.get(invite.guild.id) ?? new Map();
        map.set(invite.code, { uses: invite.uses ?? 0, inviterId: invite.inviter?.id ?? null, maxUses: invite.maxUses ?? 0 });
        inviteCache.set(invite.guild.id, map);
        u.saveSnapshot(invite.guild.id, map);
    });

    client.on(Events.InviteDelete, invite => {
        if (!u.settings().enabled || !invite.guild) return;
        const old = inviteCache.get(invite.guild.id)?.get(invite.code);
        if (old) {
            const list = recentlyDeleted.get(invite.guild.id) ?? [];
            list.push({ code: invite.code, ...old, time: Date.now() });
            recentlyDeleted.set(invite.guild.id, list.filter(e => Date.now() - e.time < 15_000));
        }
        inviteCache.get(invite.guild.id)?.delete(invite.code);
        if (inviteCache.has(invite.guild.id)) u.saveSnapshot(invite.guild.id, inviteCache.get(invite.guild.id));
    });

    client.on(Events.GuildMemberAdd, member => {
        if (!u.settings().enabled) return;
        queue = queue.then(async () => {
            try {
                const before = inviteCache.get(member.guild.id);
                const after = await fetchSnapshot(member.guild);
                const deleted = (recentlyDeleted.get(member.guild.id) ?? []).filter(e => Date.now() - e.time < 15_000);
                recentlyDeleted.delete(member.guild.id);
                if (after) {
                    inviteCache.set(member.guild.id, after);
                    u.saveSnapshot(member.guild.id, after);
                }

                const used = findUsedInvite(before, after, deleted);
                const inviterId = used?.inviterId && used.inviterId !== member.id && !member.user.bot ? used.inviterId : null;
                if (!member.user.bot) u.recordJoin(member.id, inviterId, used?.code);
                await sendLog(client, member, used, inviterId);
            } catch (err) {
                console.error('[InviteTracker] Error on member join:', err.message);
            }
        });
    });

    client.on(Events.GuildMemberRemove, member => {
        if (!u.settings().enabled) return;
        u.markLeft(member.id);
    });
}

async function handleInviteButton(interaction) {
    if (!interaction.isButton() || !interaction.customId.startsWith('invites_admin:')) return false;
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
        await interaction.reply({ content: 'You do not have permission to do that.', flags: MessageFlags.Ephemeral });
        return true;
    }
    const page = Number(interaction.customId.split(':')[1]);
    if (!Number.isInteger(page)) {
        await interaction.deferUpdate().catch(() => {});
        return true;
    }
    const { container } = buildAdminContainer(page);
    await interaction.update({ components: [container], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } });
    return true;
}

module.exports = { setupInviteTracker, handleInviteButton, findUsedInvite };
