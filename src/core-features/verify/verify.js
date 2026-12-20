'use strict';

const {
    SlashCommandBuilder,
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    MediaGalleryBuilder,
    MediaGalleryItemBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    MessageFlags,
    PermissionFlagsBits,
} = require('discord.js');
const config = require('../../../config.json');
const verifyConfig = config['core-features']?.verify ?? config.verify ?? {};

const DEFAULT_RULES = [
    {
        title: '**§1. Conduct**',
        body: '> Be respectful. No spam and no advertising (including via DM). NSFW, illegal content or harmful links = ban.',
    },
    {
        title: '**§2. Support**',
        body: '> Need help? Open a ticket instead of messaging staff directly.',
    },
    {
        title: '**§3. Privacy**',
        body: '> Do not share personal data of yourself or others.',
    },
];

// Rules shown in the panel: config "rules" ([{ "title": "...", "body": "..." }]) or the defaults above.
function getRules() {
    const custom = Array.isArray(verifyConfig.rules)
        ? verifyConfig.rules.filter(r => r && typeof r.title === 'string' && typeof r.body === 'string' && r.title.trim() && r.body.trim())
        : [];
    return custom.length ? custom : DEFAULT_RULES;
}

function getVerifiedCount(guild) {
    const countRoleId = typeof verifyConfig.count_role_id === 'string' && verifyConfig.count_role_id.trim()
        ? verifyConfig.count_role_id.trim()
        : (typeof verifyConfig.verified_role_id === 'string' ? verifyConfig.verified_role_id.trim() : '');
    if (!guild || !countRoleId) return 0;
    return guild.members.cache.filter((m) => m.roles.cache.has(countRoleId)).size;
}

function buildVerifyPanelContainer(guild = null, verifiedCount = null) {
    const guildName = guild?.name || 'Server';
    const count = verifiedCount ?? getVerifiedCount(guild);
    const rulesImgUrl = typeof verifyConfig.rules_img_url === 'string'
        ? verifyConfig.rules_img_url.trim()
        : '';

    const container = new ContainerBuilder();

    if (rulesImgUrl) {
        container
            .addMediaGalleryComponents(
                new MediaGalleryBuilder().addItems(
                    new MediaGalleryItemBuilder().setURL(rulesImgUrl),
                ),
            )
            .addSeparatorComponents(new SeparatorBuilder());
    }

    for (const rule of getRules()) {
        container
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(`${rule.title}\n${rule.body}`),
            )
            .addSeparatorComponents(new SeparatorBuilder());
    }

    container
        .addActionRowComponents(
            new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId('verify_start')
                    .setLabel('Verify')
                    .setStyle(ButtonStyle.Secondary),
                new ButtonBuilder()
                    .setCustomId('verify_count')
                    .setLabel(`${count} verified`)
                    .setEmoji('✅')
                    .setStyle(ButtonStyle.Secondary)
                    .setDisabled(true),
            ),
        )
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                `-# ${guildName} System - <t:${Math.floor(Date.now() / 1000)}:R>`,
            ),
        );

    return container;
}

module.exports = {
    getVerifiedCount,
    buildVerifyPanelContainer,
    data: new SlashCommandBuilder()
        .setName('verify')
        .setDescription('Posts the verification panel')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels),

    async execute(interaction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const targetChannelId = typeof verifyConfig.rules_send_channel === 'string'
            ? verifyConfig.rules_send_channel.trim()
            : '';

        let targetChannel = interaction.channel;
        if (targetChannelId) {
            targetChannel = interaction.guild?.channels.cache.get(targetChannelId)
                ?? await interaction.guild?.channels.fetch(targetChannelId).catch(() => null);
            if (!targetChannel?.isTextBased() || !targetChannel.send) {
                await interaction.editReply({
                    content: `The configured verify channel (\`${targetChannelId}\`) was not found or is not a text channel.`,
                });
                return;
            }
        }

        try {
            await interaction.guild?.members.fetch().catch(() => { });
            await targetChannel.send({
                components: [buildVerifyPanelContainer(interaction.guild)],
                flags: MessageFlags.IsComponentsV2,
            });
            await interaction.editReply({ content: `Verify panel was sent to ${targetChannel}!` });
        } catch (error) {
            console.error('[Verify] Error while sending the verify panel:', error);
            await interaction.editReply({ content: `Error: \`${error.message}\`` });
        }
    },
};