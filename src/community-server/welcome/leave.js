'use strict';

const config = require('../../../config.json');
const welcomeCfg = config['community-server']?.welcome ?? config.welcome ?? {};
const {
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    SectionBuilder,
    ThumbnailBuilder,
    MediaGalleryBuilder,
    MediaGalleryItemBuilder,
} = require('discord.js');

function buildLeaveContainer(guild, user, member = null) {
    const guildName = guild?.name || 'Server';
    const configuredLeaveImage = typeof welcomeCfg?.leave_img_url === 'string' && welcomeCfg.leave_img_url.trim()
        ? welcomeCfg.leave_img_url.trim()
        : '';
    const leaveImage = configuredLeaveImage
        || guild.iconURL({ size: 1024, extension: 'png' })
        || user.displayAvatarURL({ size: 1024, extension: 'png' });
    const createdTimestamp = Math.floor(user.createdTimestamp / 1000);
    const leftTimestamp = Math.floor(Date.now() / 1000);
    const joinedLine = member?.joinedTimestamp
        ? `**Joined:** <t:${Math.floor(member.joinedTimestamp / 1000)}:F>\n`
        : '';

    return new ContainerBuilder()
        .addMediaGalleryComponents(
            new MediaGalleryBuilder().addItems(
                new MediaGalleryItemBuilder().setURL(leaveImage),
            ),
        )
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                `Sad to see you go, ${user.username} has left the ${guildName} Discord.`,
            ),
        )
        .addSeparatorComponents(new SeparatorBuilder())
        .addSectionComponents(
            new SectionBuilder()
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(
                        `**Username:** \`${user.username}\`\n` +
                        `**User ID:** \`${user.id}\`\n` +
                        `**Account created:** <t:${createdTimestamp}:F>\n` +
                        joinedLine +
                        `**Left:** <t:${leftTimestamp}:F>`,
                    ),
                )
                .setThumbnailAccessory(
                    new ThumbnailBuilder().setURL(
                        user.displayAvatarURL({ size: 256, extension: 'png' }),
                    ),
                ),
        )
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                `-# ${guildName} System - <t:${leftTimestamp}:R>`,
            ),
        );
}

module.exports = { buildLeaveContainer };