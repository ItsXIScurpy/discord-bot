'use strict';

const {
    ContainerBuilder, TextDisplayBuilder, SeparatorBuilder,
    ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder,
} = require('discord.js');
const u = require('./utils');

const TITLE = '## Server Backups';

function when(ms) {
    return `<t:${Math.floor(ms / 1000)}:f> (<t:${Math.floor(ms / 1000)}:R>)`;
}

function describe(meta) {
    const c = meta.counts ?? {};
    return `${c.roles ?? 0} roles · ${c.channels ?? 0} channels · ${c.emojis ?? 0} emojis · ${c.members ?? 0} members`;
}

function buildPanel(guildId) {
    const backups = u.listBackups(guildId);
    const container = new ContainerBuilder()
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(`${TITLE}\n-# Select a backup to restore or delete it.`))
        .addSeparatorComponents(new SeparatorBuilder());

    if (!backups.length) {
        container.addTextDisplayComponents(new TextDisplayBuilder().setContent('There is no backup yet. Create one with the button below or with `/backup create`.'));
    } else {
        const lines = backups.slice(0, 10).map((m, i) =>
            `**${i + 1}. ${m.name}**${m.auto ? ' *(automatic)*' : ''}\n-# ${when(m.createdAt)} · ${describe(m)}`);
        container.addTextDisplayComponents(new TextDisplayBuilder().setContent(lines.join('\n')));
        container.addSeparatorComponents(new SeparatorBuilder());
        container.addActionRowComponents(
            new ActionRowBuilder().addComponents(
                new StringSelectMenuBuilder()
                    .setCustomId('sb:select')
                    .setPlaceholder('Select a backup …')
                    .addOptions(backups.slice(0, 25).map(m => ({
                        label: m.name.slice(0, 100),
                        description: `${new Date(m.createdAt).toLocaleString('en-GB')}${m.auto ? ' · automatic' : ''}`.slice(0, 100),
                        value: m.id,
                    }))),
            ),
        );
    }
    container.addActionRowComponents(
        new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId('sb:create').setLabel('Create new backup').setStyle(ButtonStyle.Primary),
        ),
    );
    return container;
}

function buildDetail(meta) {
    return new ContainerBuilder()
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(`${TITLE}\n### ${meta.name}`))
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(
            `**Created:** ${when(meta.createdAt)}${meta.auto ? ' *(automatic)*' : ''}\n` +
            `**Contents:** ${describe(meta)}\n` +
            `**ID:** \`${meta.id}\``,
        ))
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(
            '**Missing only:** recreates deleted roles, channels and emojis, gives roles back and resets the server settings. Existing items stay unchanged.\n' +
            '**Full:** additionally matches everything existing to the backup and **deletes** channels and roles that are not in the backup.',
        ))
        .addSeparatorComponents(new SeparatorBuilder())
        .addActionRowComponents(
            new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId(`sb:ask:missing:${meta.id}`).setLabel('Restore missing only').setStyle(ButtonStyle.Success),
                new ButtonBuilder().setCustomId(`sb:ask:full:${meta.id}`).setLabel('Restore fully').setStyle(ButtonStyle.Danger),
            ),
            new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId(`sb:askdel:${meta.id}`).setLabel('Delete').setStyle(ButtonStyle.Secondary),
                new ButtonBuilder().setCustomId('sb:back').setLabel('Back').setStyle(ButtonStyle.Secondary),
            ),
        );
}

function buildConfirmRestore(meta, mode) {
    const full = mode === 'full';
    return new ContainerBuilder()
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(`${TITLE}\n### Really restore?`))
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(
            `**Backup:** ${meta.name}\n**Mode:** ${full ? 'Full' : 'Missing only'}\n\n` +
            (full
                ? '**Warning:** Channels and roles that are not in the backup will be **deleted**. Existing ones are adjusted to the backup. This cannot be undone.'
                : 'Missing roles, channels and emojis are recreated. Existing items are not deleted or changed.') +
            '\n\nThis can take a few minutes.',
        ))
        .addSeparatorComponents(new SeparatorBuilder())
        .addActionRowComponents(
            new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId(`sb:go:${mode}:${meta.id}`).setLabel('Yes, restore').setStyle(full ? ButtonStyle.Danger : ButtonStyle.Success),
                new ButtonBuilder().setCustomId(`sb:open:${meta.id}`).setLabel('Cancel').setStyle(ButtonStyle.Secondary),
            ),
        );
}

function buildConfirmDelete(meta) {
    return new ContainerBuilder()
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(`${TITLE}\n### Delete backup?`))
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(`**${meta.name}** will be permanently deleted.`))
        .addSeparatorComponents(new SeparatorBuilder())
        .addActionRowComponents(
            new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId(`sb:del:${meta.id}`).setLabel('Yes, delete').setStyle(ButtonStyle.Danger),
                new ButtonBuilder().setCustomId(`sb:open:${meta.id}`).setLabel('Cancel').setStyle(ButtonStyle.Secondary),
            ),
        );
}

function buildProgress(text) {
    return new ContainerBuilder()
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(`${TITLE}\n### Restore in progress …`))
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(text));
}

function buildResult(meta, mode, stats) {
    const lines = [
        `**Backup:** ${meta.name} (${mode === 'full' ? 'full' : 'missing only'})`,
        `**Roles:** ${stats.rolesCreated} created, ${stats.rolesUpdated} adjusted, ${stats.rolesDeleted} deleted`,
        `**Channels:** ${stats.channelsCreated} created, ${stats.channelsUpdated} adjusted, ${stats.channelsDeleted} deleted`,
        `**Emojis:** ${stats.emojisCreated} created`,
        `**Member roles:** restored for ${stats.membersRestored} members`,
        `**Server settings:** ${stats.settings ? 'reset' : 'unchanged'}`,
    ];
    const container = new ContainerBuilder()
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(`${TITLE}\n### Restore completed`))
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(lines.join('\n')));
    if (stats.errors.length) {
        const shown = stats.errors.slice(0, 8).map(e => `- ${e}`.slice(0, 200)).join('\n');
        container
            .addSeparatorComponents(new SeparatorBuilder())
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(
                `**${stats.errors.length} errors** (usually missing permissions or roles above the bot role):\n${shown}` +
                (stats.errors.length > 8 ? `\n-# and ${stats.errors.length - 8} more` : ''),
            ));
    }
    return container;
}

function buildMessage(text) {
    return new ContainerBuilder()
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(`${TITLE}\n${text}`));
}

module.exports = {
    buildPanel, buildDetail, buildConfirmRestore, buildConfirmDelete, buildProgress, buildResult, buildMessage,
};
