'use strict';

const { Events, MessageFlags, PermissionFlagsBits, ContainerBuilder, TextDisplayBuilder } = require('discord.js');
const u = require('./utils');
const view = require('./view');
const { createSnapshot } = require('./snapshot');
const { restoreSnapshot } = require('./restore');

const V2 = MessageFlags.IsComponentsV2;
const NO_PINGS = { parse: [] };
let restoring = false;

function isAdmin(interaction) {
    return Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.Administrator));
}

async function sendLog(client, text) {
    const id = typeof u.settings().log_channel_id === 'string' ? u.settings().log_channel_id.trim() : '';
    if (!id) return;
    const channel = await client.channels.fetch(id).catch(() => null);
    if (!channel?.isTextBased?.() || !channel.send) return;
    const container = new ContainerBuilder().addTextDisplayComponents(new TextDisplayBuilder().setContent(`### Server Backups\n${text}`));
    await channel.send({ components: [container], flags: V2, allowedMentions: NO_PINGS }).catch(() => {});
}

async function makeBackup(guild, { name, createdBy, auto = false, client } = {}) {
    const snapshot = await createSnapshot(guild, { name, createdBy, auto });
    u.saveBackup(snapshot);
    u.enforceLimit(guild.id);
    if (client) {
        const c = snapshot.meta.counts;
        await sendLog(client, `${auto ? 'Automatic backup' : 'Backup'} **${snapshot.meta.name}** created (${c.roles} roles, ${c.channels} channels).`);
    }
    return snapshot.meta;
}

function setupServerBackup(client) {
    client.once(Events.ClientReady, () => {
        const hours = u.num(u.settings().auto_backup_hours, 0);
        if (!u.settings().enabled || hours <= 0) return;

        const run = async () => {
            if (restoring) return;
            for (const guild of client.guilds.cache.values()) {
                try {
                    await makeBackup(guild, { name: `Auto ${new Date().toLocaleString('en-GB')}`, auto: true, client });
                    console.log(`[ServerBackup] Automatic backup of ${guild.name} created.`);
                } catch (err) {
                    console.error(`[ServerBackup] Automatic backup of ${guild.name} failed:`, err.message);
                }
            }
        };

        const intervalMs = Math.max(hours, 0.1) * 3600 * 1000;
        const check = () => {
            const guildId = client.guilds.cache.first()?.id;
            const last = u.listBackups(guildId)[0];
            if (!last || Date.now() - last.createdAt >= intervalMs) run();
        };
        check();
        const timer = setInterval(check, Math.min(intervalMs, 30 * 60 * 1000));
        timer.unref?.();
    });
}

async function handleBackupInteraction(interaction) {
    const id = interaction.customId;
    if (typeof id !== 'string' || !id.startsWith('sb:')) return false;
    if (!(interaction.isButton() || interaction.isStringSelectMenu())) return false;

    if (!u.settings().enabled) {
        await interaction.reply({ content: 'Server backups are currently disabled.', flags: MessageFlags.Ephemeral });
        return true;
    }
    if (!isAdmin(interaction)) {
        await interaction.reply({ content: 'You do not have permission to do that.', flags: MessageFlags.Ephemeral });
        return true;
    }

    const [, action, a, b] = id.split(':');
    const update = container => interaction.update({ components: [container], flags: V2, allowedMentions: NO_PINGS });
    const metaOf = backupId => u.loadBackup(backupId)?.meta ?? null;
    const gone = () => update(view.buildMessage('This backup no longer exists.'));

    if (action === 'select') {
        const meta = metaOf(interaction.values[0]);
        await (meta ? update(view.buildDetail(meta)) : gone());
    } else if (action === 'open') {
        const meta = metaOf(a);
        await (meta ? update(view.buildDetail(meta)) : gone());
    } else if (action === 'back') {
        await update(view.buildPanel(interaction.guildId));
    } else if (action === 'create') {
        await interaction.deferUpdate();
        try {
            const meta = await makeBackup(interaction.guild, { createdBy: interaction.user.id, client: interaction.client });
            console.log(`[ServerBackup] Backup "${meta.name}" created.`);
        } catch (err) {
            console.error('[ServerBackup] Backup failed:', err);
        }
        await interaction.editReply({ components: [view.buildPanel(interaction.guildId)], flags: V2, allowedMentions: NO_PINGS });
    } else if (action === 'ask') {
        const meta = metaOf(b);
        await (meta ? update(view.buildConfirmRestore(meta, a === 'full' ? 'full' : 'missing')) : gone());
    } else if (action === 'askdel') {
        const meta = metaOf(a);
        await (meta ? update(view.buildConfirmDelete(meta)) : gone());
    } else if (action === 'del') {
        u.deleteBackup(a);
        await update(view.buildPanel(interaction.guildId));
    } else if (action === 'go') {
        await runRestore(interaction, a === 'full' ? 'full' : 'missing', b);
    } else {
        return false;
    }
    return true;
}

async function runRestore(interaction, mode, backupId) {
    const snapshot = u.loadBackup(backupId);
    if (!snapshot) {
        await interaction.update({ components: [view.buildMessage('This backup no longer exists.')], flags: V2 });
        return;
    }
    if (restoring) {
        await interaction.reply({ content: 'A restore is already running. Please wait until it has finished.', flags: MessageFlags.Ephemeral });
        return;
    }

    restoring = true;
    await interaction.update({ components: [view.buildProgress('Starting …')], flags: V2, allowedMentions: NO_PINGS });

    let lastEdit = 0;
    const progress = async text => {
        if (Date.now() - lastEdit < 2500) return;
        lastEdit = Date.now();
        await interaction.editReply({ components: [view.buildProgress(text)], flags: V2 }).catch(() => {});
    };

    try {
        const stats = await restoreSnapshot(interaction.guild, snapshot, {
            mode,
            progress,
            protectedChannelIds: [interaction.channelId],
        });
        console.log(`[ServerBackup] "${snapshot.meta.name}" restored (${mode}): ${stats.rolesCreated} roles, ${stats.channelsCreated} channels created, ${stats.errors.length} errors.`);
        await sendLog(interaction.client, `<@${interaction.user.id}> restored **${snapshot.meta.name}** (${mode === 'full' ? 'full' : 'missing only'}).`);
        await interaction.editReply({ components: [view.buildResult(snapshot.meta, mode, stats)], flags: V2, allowedMentions: NO_PINGS })
            .catch(err => console.error('[ServerBackup] Result could not be displayed:', err.message));
    } catch (err) {
        console.error('[ServerBackup] Restore failed:', err);
        await interaction.editReply({ components: [view.buildMessage(`The restore failed: ${err.message}`)], flags: V2 }).catch(() => {});
    } finally {
        restoring = false;
    }
}

module.exports = { setupServerBackup, handleBackupInteraction, makeBackup };
