const {
    SlashCommandBuilder,
    ContainerBuilder,
    SectionBuilder,
    ThumbnailBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    MediaGalleryBuilder,
    MediaGalleryItemBuilder,
    ActionRowBuilder,
    StringSelectMenuBuilder,
    StringSelectMenuOptionBuilder,
    MessageFlags,
    PermissionFlagsBits,
} = require('discord.js');
const config = require('../../../../config.json');
const ticketsConfig = config['core-features']?.tickets ?? config.tickets ?? {};

function configuredUrl(key) {
    return typeof ticketsConfig[key] === 'string' ? ticketsConfig[key].trim() : '';
}

const CATEGORY_OPTIONS = [
    { label: 'General',     emoji: '🎫', value: 'general',     line: '> - 🎫 **General** - Ask your questions or get support here\n' },
    { label: 'Giveaway',    emoji: '🎁', value: 'giveaway',    line: '> - 🎁 **Giveaway** - Questions and inquiries about giveaways\n' },
    { label: 'Purchase',    emoji: '🛒', value: 'purchase',    line: '> - 🛒 **Purchase** - Buy a service or a product here\n' },
    { label: 'Partnership', emoji: '🤝', value: 'partnership', line: '> - 🤝 **Partnership** - Inquiries about partnerships and collaborations\n' },
];

const PANEL_TEXTS = {
    welcome: (guildName) => `- **Welcome to the ${guildName} Ticket Center!**\n` +
        `> Our ticket center is the central place for all your inquiries.`,
    categoriesTitle: `- **Which tickets are available?**\n`,
    hint: '-# Please only create tickets for serious inquiries.\n',
    placeholder: '📩 Select a category',
};

function buildTicketPanelContainer(guild = null) {
    const welcomeText = PANEL_TEXTS.welcome(guild?.name ?? 'Support');
    const categoriesText = PANEL_TEXTS.categoriesTitle + CATEGORY_OPTIONS.map((cat) => cat.line).join('');

    const panelImageUrl = configuredUrl('panel_image_url');
    const thumbnailUrl = configuredUrl('panel_thumbnail_url')
        || guild?.iconURL?.({ size: 256, extension: 'png' })
        || '';

    const container = new ContainerBuilder();

    if (panelImageUrl) {
        container
            .addMediaGalleryComponents(
                new MediaGalleryBuilder().addItems(
                    new MediaGalleryItemBuilder().setURL(panelImageUrl)
                )
            )
            .addSeparatorComponents(new SeparatorBuilder());
    }

    container
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(welcomeText))
        .addSeparatorComponents(new SeparatorBuilder());

    if (thumbnailUrl) {
        container.addSectionComponents(
            new SectionBuilder()
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(categoriesText)
                )
                .setThumbnailAccessory(
                    new ThumbnailBuilder().setURL(thumbnailUrl)
                )
        );
    } else {
        container.addTextDisplayComponents(
            new TextDisplayBuilder().setContent(categoriesText)
        );
    }

    container
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(PANEL_TEXTS.hint)
        )
        .addSeparatorComponents(new SeparatorBuilder())
        .addActionRowComponents(
            new ActionRowBuilder().addComponents(
                new StringSelectMenuBuilder()
                    .setCustomId('ticket_category_select')
                    .setPlaceholder(PANEL_TEXTS.placeholder)
                    .addOptions(
                        CATEGORY_OPTIONS.map((cat) =>
                            new StringSelectMenuOptionBuilder()
                                .setLabel(cat.label)
                                .setEmoji(cat.emoji)
                                .setValue(cat.value)
                        )
                    )
            )
        );

    return container;
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('ticket-panel')
        .setDescription('Posts the ticket panel')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels),

    async execute(interaction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const targetChannelId = typeof ticketsConfig.ticket_send_channel === 'string'
            ? ticketsConfig.ticket_send_channel.trim()
            : '';

        let targetChannel = interaction.channel;
        if (targetChannelId) {
            targetChannel = interaction.guild?.channels.cache.get(targetChannelId)
                ?? await interaction.guild?.channels.fetch(targetChannelId).catch(() => null);
            if (!targetChannel?.isTextBased() || !targetChannel.send) {
                await interaction.editReply({
                    content: `The configured ticket panel channel (\`${targetChannelId}\`) was not found or is not a text channel.`,
                });
                return;
            }
        }

        try {
            await targetChannel.send({
                components: [buildTicketPanelContainer(interaction.guild)],
                flags: MessageFlags.IsComponentsV2,
            });
            await interaction.editReply({ content: `Ticket panel has been sent in ${targetChannel}!` });
        } catch (error) {
            console.error('Error while sending the ticket panel:', error);
            await interaction.editReply({ content: `Error: \`${error.message}\`` });
        }
    },
};
