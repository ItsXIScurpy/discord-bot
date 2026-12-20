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
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
} = require('discord.js');

function buildWelcomeContainer(guild, user, member = null) {
    const guildName = guild?.name || 'Server';
    const configuredWelcomeImage = typeof welcomeCfg?.welcome_img_url === 'string' && welcomeCfg.welcome_img_url.trim()
        ? welcomeCfg.welcome_img_url.trim()
        : '';
    const welcomeImage = configuredWelcomeImage
        || guild.iconURL({ size: 1024, extension: 'png' })
        || user.displayAvatarURL({ size: 1024, extension: 'png' });
    const rulesChannelId = welcomeCfg?.welcome_button_channel_id?.trim() || '';
    const createdTimestamp = Math.floor(user.createdTimestamp / 1000);
    const joinedTimestamp = Math.floor((member?.joinedTimestamp || Date.now()) / 1000);

    return new ContainerBuilder()
        .addMediaGalleryComponents(
            new MediaGalleryBuilder().addItems(
                new MediaGalleryItemBuilder().setURL(welcomeImage),
            ),
        )
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                `Hey <@${user.id}>, welcome to the ${guildName} Discord!`,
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
                        `**Joined:** <t:${joinedTimestamp}:F>`,
                    ),
                )
                .setThumbnailAccessory(
                    new ThumbnailBuilder().setURL(
                        user.displayAvatarURL({ size: 256, extension: 'png' }),
                    ),
                ),
        )
        .addSeparatorComponents(new SeparatorBuilder())
        .addActionRowComponents(
            ...(rulesChannelId
                ? [new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setLabel('Rules & Verification')
                        .setStyle(ButtonStyle.Link)
                        .setURL(`https://discord.com/channels/${guild.id}/${rulesChannelId}`),
                )]
                : []),
        )
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                `-# ${guildName} - <t:${Math.floor(Date.now() / 1000)}:R>`,
            ),
        );
}

module.exports = { buildWelcomeContainer };