'use strict';

const {
    ContainerBuilder, TextDisplayBuilder, SeparatorBuilder,
    ActionRowBuilder, ButtonBuilder, ButtonStyle,
} = require('discord.js');
const u = require('./utils');

const TITLE = '## Invite Logger';

function inviterBlock(inviterId, members) {
    const maxListed = u.num(u.settings().max_listed_users, 5);
    const lines = [`<@${inviterId}> - \`${members.length}\` invites`];
    for (const id of members.slice(0, maxListed)) lines.push(`- <@${id}>`);
    if (members.length > maxListed) lines.push(`-# and ${members.length - maxListed} more`);
    return lines.join('\n');
}

function buildOwnContainer(userId) {
    const members = u.invitedBy(userId);
    const container = new ContainerBuilder()
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(TITLE))
        .addSeparatorComponents(new SeparatorBuilder());

    if (!members.length) {
        container.addTextDisplayComponents(new TextDisplayBuilder().setContent(
            'You have not invited anyone yet. Share your invite link to bring people in.',
        ));
        return container;
    }
    container
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(
            `You have invited \`${members.length}\` **people**. **Thank you!**`,
        ))
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(inviterBlock(userId, members)));
    return container;
}

function buildAdminContainer(requestedPage) {
    const perPage = u.num(u.settings().inviters_per_page, 2);
    const all = u.ranking();
    const pages = Math.max(1, Math.ceil(all.length / perPage));
    const page = Math.min(Math.max(Number(requestedPage) || 0, 0), pages - 1);
    const slice = all.slice(page * perPage, page * perPage + perPage);

    const container = new ContainerBuilder()
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(TITLE))
        .addSeparatorComponents(new SeparatorBuilder());

    if (!slice.length) {
        container.addTextDisplayComponents(new TextDisplayBuilder().setContent('No invites recorded yet.'));
    }
    slice.forEach((entry, i) => {
        container.addTextDisplayComponents(new TextDisplayBuilder().setContent(inviterBlock(entry.inviterId, entry.members)));
        if (i < slice.length - 1) container.addSeparatorComponents(new SeparatorBuilder());
    });

    if (pages > 1) {
        container
            .addSeparatorComponents(new SeparatorBuilder())
            .addActionRowComponents(
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId(`invites_admin:${page - 1}`)
                        .setLabel('◀')
                        .setStyle(ButtonStyle.Secondary)
                        .setDisabled(page === 0),
                    new ButtonBuilder()
                        .setCustomId('invites_admin:page')
                        .setLabel(`${page + 1} / ${pages}`)
                        .setStyle(ButtonStyle.Secondary)
                        .setDisabled(true),
                    new ButtonBuilder()
                        .setCustomId(`invites_admin:${page + 1}`)
                        .setLabel('▶')
                        .setStyle(ButtonStyle.Secondary)
                        .setDisabled(page >= pages - 1),
                ),
            );
    }
    return { container, page, pages };
}

module.exports = { buildOwnContainer, buildAdminContainer };
