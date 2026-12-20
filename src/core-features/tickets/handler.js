const {
    ContainerBuilder,
    MediaGalleryBuilder,
    MediaGalleryItemBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    LabelBuilder,
    StringSelectMenuBuilder,
    StringSelectMenuOptionBuilder,
    MessageFlags,
    PermissionFlagsBits,
    ChannelType,
    AttachmentBuilder,
    AuditLogEvent,
} = require('discord.js');
const fs   = require('fs');
const path = require('path');

const config = require('../../../config.json');
const ticketsConfig = config['core-features']?.tickets ?? config.tickets ?? {};
const { buildTranscript } = require('./transcriptBuilder');

const DATA_FILE = path.join(__dirname, '../../../data/tickets.json');

function loadTicketData() {
    try {
        if (fs.existsSync(DATA_FILE)) {
            return JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));
        }
    } catch { }
    return {};
}

function saveTicketData(data) {
    try {
        fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
        fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf-8');
    } catch (err) {
        console.error('Error while saving ticket data:', err);
    }
}

function registerTicket(ticketId, channelId, typeKey, openerId) {
    const data = loadTicketData();
    data[ticketId] = { channelId, type: typeKey, openerId, createdAt: Date.now(), status: 'open' };
    saveTicketData(data);
}

function closeTicketInData(channelId) {
    const data = loadTicketData();
    let changed = false;
    for (const entry of Object.values(data)) {
        if (entry.channelId === channelId && entry.status !== 'closed') {
            entry.status = 'closed';
            changed = true;
        }
    }
    if (changed) saveTicketData(data);
}

function reopenTicketInData(channelId) {
    const data = loadTicketData();
    let changed = false;
    for (const entry of Object.values(data)) {
        if (entry.channelId === channelId && entry.status !== 'open') {
            entry.status = 'open';
            changed = true;
        }
    }
    if (changed) saveTicketData(data);
}

function getClosedCategoryId(guild) {
    const configuredId = ticketsConfig.ticket_closed_category || null;
    if (!configuredId) return null;
    if (!guild) return configuredId;
    const category = guild.channels.cache.get(configuredId);
    return category?.type === ChannelType.GuildCategory ? configuredId : null;
}

function getTicketCategoryIds({ includeClosed = true } = {}) {
    const categories = new Set(
        Object.values(ticketsConfig)
            .map((t) => t?.category_id)
            .filter(Boolean)
    );
    if (includeClosed) {
        const closedId = ticketsConfig.ticket_closed_category;
        if (closedId) categories.add(closedId);
    }
    return categories;
}

function isTicketChannel(channel, { allowClosed = true } = {}) {
    if (!channel) return false;
    const data = loadTicketData();
    const ticketEntry = Object.values(data).find((entry) => entry.channelId === channel.id);
    if (ticketEntry) {
        if (!allowClosed && ticketEntry.status === 'closed') return false;
        return true;
    }

    const closedId = ticketsConfig.ticket_closed_category || null;
    if (!allowClosed && closedId && channel.parentId === closedId) {
        return false;
    }
    return getTicketCategoryIds({ includeClosed: allowClosed }).has(channel.parentId);
}

function canManageTicket(member, channel) {
    if (!member) return false;
    if (member.permissions?.has(PermissionFlagsBits.Administrator)) return true;
    const entry = Object.values(loadTicketData()).find((e) => e.channelId === channel?.id);
    const roles = ticketsConfig[entry?.type]?.support_roles;
    const allowed = new Set((Array.isArray(roles) ? roles : []).filter(Boolean));
    return member.roles.cache.some((role) => allowed.has(role.id));
}

async function resolveTicketOpener(guild, channel, ticketEntry) {
    if (ticketEntry?.openerId) {
        return guild.members.fetch(ticketEntry.openerId).catch(() => null);
    }
    const openerOverwrite = channel.permissionOverwrites.cache.find(
        (ow) => ow.type === 1 && ow.allow.has(PermissionFlagsBits.ViewChannel)
    );
    return openerOverwrite
        ? guild.members.fetch(openerOverwrite.id).catch(() => null)
        : null;
}

async function archiveTicketChannel(channel, guild) {
    const closedCategoryId = getClosedCategoryId(guild);

    try {
        const keepIds = new Set([guild.id]);
        for (const [id] of channel.permissionOverwrites.cache) {
            if (!keepIds.has(id)) {
                await channel.permissionOverwrites.delete(id).catch(() => {});
            }
        }
        if (closedCategoryId) {
            await channel.setParent(closedCategoryId, { lockPermissions: false });
        }
    } catch (err) {
        console.error('Error while archiving the ticket:', err);
    }
}

function resolveTranscriptChannel(guild) {
    const logChannelId = typeof ticketsConfig.ticket_transcript_channel === 'string'
        ? ticketsConfig.ticket_transcript_channel.trim()
        : '';
    return logChannelId ? guild.channels.cache.get(logChannelId) ?? null : null;
}

const deletingChannels = new Set();
const ticketTypes = {
    general:       { label: 'General',       channelPrefix: 'general' },
    giveaway:      { label: 'Giveaway',      channelPrefix: 'giveaway' },
    purchase:      { label: 'Purchase',      channelPrefix: 'purchase' },
    partnership:   { label: 'Partnership',   channelPrefix: 'partnership' },
};

function sanitizeName(str) {
    return str.toLowerCase().replace(/[^a-z0-9]/g, '-').replace(/-+/g, '-').slice(0, 20);
}

function generateTicketId() {
    return Math.random().toString(36).substring(2, 10).toUpperCase();
}

const ticketContent = {
    general: () =>
        `## Ticket • General\n\n` +
        `• **Welcome to your ticket!**\n` +
        `> Thanks for reaching out, we will help you as soon as possible.\n\n` +
        `• **How can we help you?**\n` +
        `> Please describe your request as precisely as possible.\n` +
        `> The more details you give, the faster we can help you.\n\n` +
        `• **Response time**\n` +
        `> Our team will be there for you as soon as possible.\n` +
        `> Please be patient, we will get back to you.\n\n` +
        `• **One more note**\n` +
        `> Please stay respectful and objective.\n` +
        `> Tickets with inappropriate behavior will be closed without warning.\n\n` +
        `• **We are happy to help you!**\n` +
        `> Your request is in good hands, we will take care of it.`,

    giveaway: () =>
        `## Ticket • Giveaway\n\n` +
        `• **Welcome to your ticket!**\n` +
        `> Here you can clarify questions or concerns about giveaways.\n\n` +
        `• **What is it about?**\n` +
        `> Please describe your request and, if needed, name the giveaway concerned.\n\n` +
        `• **What happens next?**\n` +
        `> Our team will get back to you as soon as possible.\n\n` +
        `• **One more note**\n` +
        `> Please only use this ticket for giveaway-related matters.\n\n` +
        `• **Thanks for your patience!**`,

    purchase: () =>
        `## Ticket • Purchase\n\n` +
        `• **Welcome to your purchase ticket!**\n` +
        `> Please describe what you would like to buy, i.e. which product or service you want.\n\n` +
        `• **Please tell us your wishes**\n` +
        `> The more precise your ideas are, the better we can make you a fitting offer.\n\n` +
        `• **What happens next?**\n` +
        `> Our team will discuss all details, the price and the next steps with you.`,

    partnership: () =>
        `## Ticket • Partnership\n\n` +
        `• **Welcome to your partnership ticket!**\n` +
        `> Great that you are interested in a partnership with us.\n\n` +
        `• **Please give us the key information**\n` +
        `> Briefly introduce your project or server and share the relevant links.\n\n` +
        `• **What happens next?**\n` +
        `> Our team will review your request and get back to you as soon as possible.`,
};

async function createTicketChannel(interaction, type) {
    if (ticketsConfig.enabled === false) {
        const content = 'The ticket system is currently disabled.';
        if (interaction.deferred || interaction.replied) await interaction.editReply({ content }).catch(() => {});
        else await interaction.reply({ content, flags: MessageFlags.Ephemeral }).catch(() => {});
        return;
    }
    const ticketInfo = ticketTypes[type];
    const { guild, member } = interaction;

    const ticketData = loadTicketData();
    const openEntry = Object.values(ticketData).find(
        (entry) => entry.openerId === member.id && entry.status === 'open' && guild.channels.cache.has(entry.channelId)
    );
    if (openEntry) {
        const existingChannel = guild.channels.cache.get(openEntry.channelId);
        const alreadyContainer = new ContainerBuilder()
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent('## **❌ ATTENTION**')
            )
            .addSeparatorComponents(new SeparatorBuilder())
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    `Hey ${member}, you already have an open ticket.\n` +
                    `> -# Please close it first before you create a new one.`
                )
            )
            .addSeparatorComponents(new SeparatorBuilder())
            .addActionRowComponents(
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setLabel('Go to ticket')
                        .setEmoji('🎫')
                        .setStyle(ButtonStyle.Link)
                        .setURL(`https://discord.com/channels/${guild.id}/${existingChannel.id}`)
                )
            );
        return interaction.editReply({
            components: [alreadyContainer],
            flags: MessageFlags.IsComponentsV2,
        });
    }

    const channelName = `${ticketInfo.channelPrefix}-${sanitizeName(member.user.username)}`;

    const catConfig = ticketsConfig[type] ?? {};
    const configuredCategoryId = catConfig.category_id || null;
    const configuredCategory = configuredCategoryId
        ? guild.channels.cache.get(configuredCategoryId)
        : null;
    const validConfiguredCategory = configuredCategory?.type === ChannelType.GuildCategory
        ? configuredCategory
        : null;
    const fallbackCategory = guild.channels.cache
        .filter((channel) => channel.type === ChannelType.GuildCategory)
        .first() ?? null;
    const categoryId = validConfiguredCategory?.id
        ?? fallbackCategory?.id
        ?? null;
    const supportRoles  = Array.isArray(catConfig.support_roles) ? catConfig.support_roles.filter(Boolean) : [];

    const overwrites = [
        { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
        {
            id: member.id,
            allow: [
                PermissionFlagsBits.ViewChannel,
                PermissionFlagsBits.SendMessages,
                PermissionFlagsBits.ReadMessageHistory,
            ],
        },
    ];
    for (const roleId of supportRoles) {
        overwrites.push({
            id: roleId,
            allow: [
                PermissionFlagsBits.ViewChannel,
                PermissionFlagsBits.SendMessages,
                PermissionFlagsBits.ReadMessageHistory,
                PermissionFlagsBits.ManageMessages,
            ],
        });
    }

    const createOptions = {
        name: channelName,
        type: ChannelType.GuildText,
        permissionOverwrites: overwrites,
    };

    if (categoryId) createOptions.parent = categoryId;

    const channel = await guild.channels.create(createOptions);

    const mentions = [member.toString(), ...supportRoles.map(id => `<@&${id}>`)].join(' ');

    const ticketId = generateTicketId();

    const ticketContainer = new ContainerBuilder()
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(mentions)
        )
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(ticketContent[type]())
        )
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                `${member} · Ticket ID: \`${ticketId}\``
            )
        )
        .addSeparatorComponents(new SeparatorBuilder())
        .addActionRowComponents(
            new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId(`ticket_close_${channel.id}`)
                    .setLabel('Close')
                    .setStyle(ButtonStyle.Secondary),
                new ButtonBuilder()
                    .setCustomId(`ticket_delete|${channel.id}`)
                    .setLabel('Delete')
                    .setStyle(ButtonStyle.Secondary)
            )
        );

    await channel.send({
        components: [ticketContainer],
        flags: MessageFlags.IsComponentsV2,
    });
    registerTicket(ticketId, channel.id, type, member.id);

    const createdContainer = new ContainerBuilder()
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent('## ✅ Ticket created')
        )
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                `You can find it **here**: ${channel} with the **ticket ID:** \`${ticketId}\``
            )
        )
        .addSeparatorComponents(new SeparatorBuilder())
        .addActionRowComponents(
            new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setLabel('Go to ticket')
                    .setEmoji('🎫')
                    .setStyle(ButtonStyle.Link)
                    .setURL(`https://discord.com/channels/${guild.id}/${channel.id}`)
            )
        );

    await interaction.editReply({
        components: [createdContainer],
        flags: MessageFlags.IsComponentsV2,
    });

    setTimeout(() => {
        interaction.deleteReply().catch(() => {});
    }, 3000);
}

async function resetSelectMenu(interaction) {
    try {
        await interaction.message.edit({ components: interaction.message.components });
    } catch { }
}

async function handleTicketSelect(interaction) {
    if (!interaction.isStringSelectMenu()) return;
    if (interaction.customId !== 'ticket_category_select') return;

    const type = interaction.values[0];
    const ticketInfo = ticketTypes[type];
    if (!ticketInfo) {
        await resetSelectMenu(interaction);
        return interaction.reply({ content: 'Invalid ticket category selected. Please try again.', flags: MessageFlags.Ephemeral });
    }

    if (interaction.deferred || interaction.replied) return;

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await resetSelectMenu(interaction);
    await createTicketChannel(interaction, type);
}

function buildRatingContainer({ guild, user, ticketId, ticketEntry, rating, feedback }) {
    const participants = Array.isArray(ticketEntry?.participants)
        ? ticketEntry.participants.length
        : 0;
    const messageCount = Number(ticketEntry?.messageCount) || 0;
    const fileCount = Number(ticketEntry?.fileCount) || 0;
    const stars = '⭐'.repeat(rating);
    const comment = feedback?.trim() || 'No comment provided.';

    const ratingImageUrl = typeof ticketsConfig.rating_image_url === 'string' ? ticketsConfig.rating_image_url.trim() : '';
    const container = new ContainerBuilder();
    if (ratingImageUrl) {
        container
            .addMediaGalleryComponents(
                new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(ratingImageUrl)),
            )
            .addSeparatorComponents(new SeparatorBuilder());
    }

    return container
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                `**New rating from** ${user}\n` +
                `-# Ticket ID: \`${ticketId}\``,
            ),
        )
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                '**Rating:**\n' +
                `> ${stars} (${rating} / 5 stars)\n\n` +
                '**Ticket statistics:**\n' +
                `> ${messageCount} messages in the ticket\n` +
                `> from ${participants} different people\n` +
                `> ${fileCount} files sent`,
            ),
        )
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                '**Customer feedback:**\n' +
                `> ${comment}`,
            ),
        )
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                `Thank you for your rating at ${guild.name}`,
            ),
        );
}

async function handleTicketRatingButton(interaction) {
    if (!interaction.isButton()) return;

    const [, channelId, ticketId, openerId] = interaction.customId.split('|');
    if (interaction.user.id !== openerId) {
        await interaction.reply({
            content: 'Only the ticket creator can rate this ticket.',
            flags: MessageFlags.Ephemeral,
        });
        return;
    }

    const ticketEntry = loadTicketData()[ticketId];
    if (!ticketEntry || ticketEntry.channelId !== channelId) {
        await interaction.reply({
            content: 'The ticket data for this rating was not found.',
            flags: MessageFlags.Ephemeral,
        });
        return;
    }

    if (ticketEntry.rating) {
        await interaction.reply({
            content: 'This ticket has already been rated.',
            flags: MessageFlags.Ephemeral,
        });
        return;
    }

    const modal = new ModalBuilder()
        .setCustomId(`ticket_rating|${channelId}|${ticketId}|${openerId}`)
        .setTitle('Rate ticket')
        .addLabelComponents(
            new LabelBuilder()
                .setLabel('Rating from 1 to 5 stars')
                .setStringSelectMenuComponent(
                    new StringSelectMenuBuilder()
                        .setCustomId('ticket_rating_stars')
                        .setPlaceholder('Choose your rating')
                        .setRequired(true)
                        .addOptions(
                            [1, 2, 3, 4, 5].map((n) =>
                                new StringSelectMenuOptionBuilder()
                                    .setLabel('⭐'.repeat(n))
                                    .setValue(String(n)),
                            ),
                        ),
                ),
            new LabelBuilder()
                .setLabel('Your feedback (optional)')
                .setTextInputComponent(
                    new TextInputBuilder()
                        .setCustomId('ticket_rating_feedback')
                        .setPlaceholder('How was your support experience?')
                        .setStyle(TextInputStyle.Paragraph)
                        .setRequired(false)
                        .setMaxLength(1000),
                ),
        );

    await interaction.showModal(modal);
}

async function handleTicketRatingModal(interaction) {
    if (!interaction.isModalSubmit()) return;

    const [, channelId, ticketId, openerId] = interaction.customId.split('|');
    if (interaction.user.id !== openerId) {
        await interaction.reply({
            content: 'Only the ticket creator can rate this ticket.',
            flags: MessageFlags.Ephemeral,
        });
        return;
    }

    const rating = Number.parseInt(interaction.fields.getStringSelectValues('ticket_rating_stars')[0], 10);
    const feedback = interaction.fields.getTextInputValue('ticket_rating_feedback');
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        await interaction.reply({
            content: 'Please enter a rating between 1 and 5.',
            flags: MessageFlags.Ephemeral,
        });
        return;
    }

    const ticketData = loadTicketData();
    const ticketEntry = ticketData[ticketId];
    if (!ticketEntry || ticketEntry.channelId !== channelId) {
        await interaction.reply({
            content: 'The ticket data for this rating was not found.',
            flags: MessageFlags.Ephemeral,
        });
        return;
    }

    if (ticketEntry.rating) {
        await interaction.reply({
            content: 'This ticket has already been rated.',
            flags: MessageFlags.Ephemeral,
        });
        return;
    }

    const ratingChannelId = typeof ticketsConfig.ticket_rating_channel === 'string'
        ? ticketsConfig.ticket_rating_channel.trim()
        : '';
    const ratingChannel = ratingChannelId
        ? await interaction.client.channels.fetch(ratingChannelId).catch(() => null)
        : null;

    if (!ratingChannel?.isTextBased() || ratingChannel.isDMBased() || !ratingChannel.send) {
        await interaction.reply({
            content: 'Please contact the server administrator.',
            flags: MessageFlags.Ephemeral,
        });
        return;
    }

    const guildId = config.guildId ?? config.GuildId;
    const guild = interaction.client.guilds.cache.get(guildId)
        ?? await interaction.client.guilds.fetch(guildId).catch(() => null);
    if (!guild) {
        await interaction.reply({
            content: 'The server for this rating was not found.',
            flags: MessageFlags.Ephemeral,
        });
        return;
    }

    await ratingChannel.send({
        components: [buildRatingContainer({
            guild,
            user: interaction.user,
            ticketId,
            ticketEntry,
            rating,
            feedback,
        })],
        flags: MessageFlags.IsComponentsV2,
    });

    ticketEntry.rating = {
        stars: rating,
        feedback: feedback.trim(),
        userId: interaction.user.id,
        createdAt: Date.now(),
    };
    saveTicketData(ticketData);

    await interaction.reply({
        content: 'Thank you for your rating! ⭐',
        flags: MessageFlags.Ephemeral,
    });
}


async function archiveAndSendTranscript({
    channel,
    guild,
    opener,
    openerId,
    closedByUser,
    closedByDisplay,
    closedAt,
    ticketId,
    ticketInfo,
    includeRatingButton,
}) {
    let transcriptUrl = '';
    let participants = new Map();
    let messageCount = 0;
    let fileCount = 0;

    try {
        const result = await buildTranscript(channel, {
            opener: opener?.user ?? null,
            ticketInfo,
            closedBy: closedByUser ?? null,
            closedAt,
            ticketId,
        });
        participants = result.participants;
        messageCount = result.messageCount;
        fileCount = result.fileCount;

        const ownerSlug = sanitizeName(opener?.user?.username ?? 'unknown');
        const attachment = new AttachmentBuilder(Buffer.from(result.html, 'utf-8'), {
            name: `transcript-${sanitizeName(ticketInfo?.label ?? 'ticket')}-${ownerSlug}.html`,
        });

        const logChannel = resolveTranscriptChannel(guild);
        let logMsg = null;
        if (logChannel) {
            logMsg = await logChannel.send({ files: [attachment] }).catch((error) => {
                console.error('[Ticket] Transcript could not be uploaded to the log channel:', error);
                return null;
            });
            transcriptUrl = logMsg?.attachments.first()?.url ?? '';
        } else {
            console.warn('[Ticket] No valid config.tickets.ticket_transcript_channel configured for the ticket transcript.');
        }

        const timestamp = Math.floor(closedAt / 1000);
        const ownerMention = opener ? `<@${opener.id}>` : (openerId ? `<@${openerId}>` : 'Unknown');
        const ownerTitle = opener?.user?.username ?? 'Unknown';
        const detailsText =
            `• **Closed by:** ${closedByDisplay}\n` +
            `• **Ticket owner:** ${ownerMention}\n` +
            `• **Ticket name:** \`${channel.name}\`\n` +
            `• **Category:** \`${ticketInfo?.label ?? '–'}\``;

        const buildActionRow = (withRating) => {
            const buttons = [
                transcriptUrl
                    ? new ButtonBuilder()
                        .setLabel('Transcript')
                        .setEmoji('🔍')
                        .setStyle(ButtonStyle.Link)
                        .setURL(transcriptUrl)
                    : new ButtonBuilder()
                        .setCustomId('ticket_transcript_unavailable')
                        .setLabel('Transcript unavailable')
                        .setStyle(ButtonStyle.Secondary)
                        .setDisabled(true),
            ];
            if (withRating && opener && ticketId) {
                buttons.push(
                    new ButtonBuilder()
                        .setCustomId(`ticket_rate|${channel.id}|${ticketId}|${opener.id}`)
                        .setLabel('Rate')
                        .setEmoji('⭐')
                        .setStyle(ButtonStyle.Secondary)
                );
            }
            return new ActionRowBuilder().addComponents(buttons);
        };

        if (opener) {
            const dmContainer = new ContainerBuilder()
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(`## ${ownerTitle} - ${guild.name}`)
                )
                .addSeparatorComponents(new SeparatorBuilder())
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(
                        `**Thank you** for using the **support** of **${guild.name}**.\n` +
                        `If you have more **questions**, feel free to **contact** the **team** again.`
                    )
                )
                .addSeparatorComponents(new SeparatorBuilder())
                .addTextDisplayComponents(new TextDisplayBuilder().setContent(detailsText))
                .addSeparatorComponents(new SeparatorBuilder())
                .addTextDisplayComponents(new TextDisplayBuilder().setContent(`${guild.name} · <t:${timestamp}:f>`))
                .addSeparatorComponents(new SeparatorBuilder())
                .addActionRowComponents(buildActionRow(includeRatingButton));

            await opener.send({ components: [dmContainer], flags: MessageFlags.IsComponentsV2 }).catch(() => {});
        }

        if (logMsg) {
            const logContainer = new ContainerBuilder()
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(`## ${ownerTitle} - ${guild.name}`)
                )
                .addSeparatorComponents(new SeparatorBuilder())
                .addTextDisplayComponents(new TextDisplayBuilder().setContent(detailsText))
                .addSeparatorComponents(new SeparatorBuilder())
                .addTextDisplayComponents(new TextDisplayBuilder().setContent(`${guild.name} · <t:${timestamp}:f>`))
                .addSeparatorComponents(new SeparatorBuilder())
                .addActionRowComponents(buildActionRow(false));

            await logMsg.edit({ components: [logContainer], flags: MessageFlags.IsComponentsV2 }).catch(() => {});
        }
    } catch (err) {
        console.error('Transcript error while archiving:', err);
    }

    if (ticketId) {
        const freshData = loadTicketData();
        if (freshData[ticketId]) {
            freshData[ticketId].status       = 'closed';
            freshData[ticketId].channelName  = channel.name;
            freshData[ticketId].deletedBy    = closedByUser?.id ?? 'unknown';
            freshData[ticketId].deletedAt    = closedAt;
            freshData[ticketId].messageCount = messageCount;
            freshData[ticketId].fileCount    = fileCount;
            freshData[ticketId].participants = [...participants.values()].map((u) => ({ id: u.id, username: u.username }));
            if (transcriptUrl) freshData[ticketId].transcriptUrl = transcriptUrl;
            saveTicketData(freshData);
        }
    }
}

async function handleTicketButton(interaction) {
    if (!interaction.isButton()) return;
    const { customId, guild, member } = interaction;
    if (!customId.startsWith('ticket_')) return;

    if (customId.startsWith('ticket_rate|')) {
        await handleTicketRatingButton(interaction);
        return;
    }

    if (customId.startsWith('ticket_delete|')) {
        const channelId = customId.split('|')[1];
        if (interaction.channel?.id !== channelId) {
            return interaction.reply({ content: 'This button does not belong to this channel.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        const channel = guild?.channels.cache.get(channelId);
        if (!channel) {
            return interaction.reply({ content: 'This ticket channel no longer exists.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        if (deletingChannels.has(channelId)) {
            return interaction.reply({ content: 'This ticket is already being deleted.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        deletingChannels.add(channelId);

        try {
            const ticketData    = loadTicketData();
            const ticketIdEntry = Object.entries(ticketData).find(([, e]) => e.channelId === channelId);
            const ticketId      = ticketIdEntry ? ticketIdEntry[0] : null;
            const ticketEntry   = ticketIdEntry ? ticketIdEntry[1] : null;
            const openerId      = ticketEntry?.openerId ?? null;
            const opener        = await resolveTicketOpener(guild, channel, ticketEntry);
            const ticketInfo    = ticketEntry ? ticketTypes[ticketEntry.type] : null;
            const closedAt      = Date.now();

            const buildDeleteContainer = (seconds) => new ContainerBuilder()
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent('## **Ticket Moderation**')
                )
                .addSeparatorComponents(new SeparatorBuilder())
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(`The **ticket** will be deleted in \`${seconds}\` seconds…`)
                );

            await interaction.reply({ components: [buildDeleteContainer(3)], flags: MessageFlags.IsComponentsV2 });
            for (let i = 2; i >= 1; i--) {
                await new Promise(r => setTimeout(r, 1000));
                await interaction.editReply({ components: [buildDeleteContainer(i)], flags: MessageFlags.IsComponentsV2 }).catch(() => {});
            }
            await new Promise(r => setTimeout(r, 1000));

            await archiveAndSendTranscript({
                channel,
                guild,
                opener,
                openerId,
                closedByUser: member.user,
                closedByDisplay: member,
                closedAt,
                ticketId,
                ticketInfo,
                includeRatingButton: true,
            });

            await channel.delete().catch(console.error);
        } finally {
            deletingChannels.delete(channelId);
        }
        return;
    }

    if (customId.startsWith('ticket_reopen|')) {
        const [, channelId, openerId, typeKey] = customId.split('|');
        if (interaction.channel?.id !== channelId) {
            return interaction.reply({ content: 'This button does not belong to this channel.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        const channel = guild?.channels.cache.get(channelId);
        if (!channel) {
            return interaction.reply({ content: 'This ticket channel no longer exists.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const catConfig   = ticketsConfig[typeKey] ?? {};
        const configuredCategory = catConfig.category_id
            ? guild.channels.cache.get(catConfig.category_id)
            : null;
        const categoryId = configuredCategory?.type === ChannelType.GuildCategory
            ? configuredCategory.id
            : null;
        const supportRoles = Array.isArray(catConfig.support_roles)
            ? catConfig.support_roles.filter(Boolean) : [];

        if (openerId) {
            await channel.permissionOverwrites.edit(openerId, {
                [PermissionFlagsBits.ViewChannel]:       true,
                [PermissionFlagsBits.SendMessages]:      true,
                [PermissionFlagsBits.ReadMessageHistory]:true,
            }).catch(console.error);
        }

        for (const roleId of supportRoles) {
            await channel.permissionOverwrites.edit(roleId, {
                [PermissionFlagsBits.ViewChannel]:       true,
                [PermissionFlagsBits.SendMessages]:      true,
                [PermissionFlagsBits.ReadMessageHistory]:true,
                [PermissionFlagsBits.ManageMessages]:    true,
            }).catch(console.error);
        }

        if (categoryId) {
            await channel.setParent(categoryId, { lockPermissions: false }).catch(console.error);
        }

        reopenTicketInData(channelId);

        await interaction.message.delete().catch(() => {});

        await interaction.editReply({ content: '✅ Ticket was reopened!' });

        const reopenContainer = new ContainerBuilder()
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent('## **Ticket Moderation**')
            )
            .addSeparatorComponents(new SeparatorBuilder())
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    `> Hey, ${openerId ? `<@${openerId}>` : 'there'}, the **ticket** was reopened by ${member}.\n` +
                    `> You can write here again.`
                )
            );
        await channel.send({ components: [reopenContainer], flags: MessageFlags.IsComponentsV2 });

        if (openerId) {
            const openerMember = await guild.members.fetch(openerId).catch(() => null);
            if (openerMember) {
                const dmContainer = new ContainerBuilder()
                    .addTextDisplayComponents(
                        new TextDisplayBuilder().setContent('## **Ticket Moderation**')
                    )
                    .addSeparatorComponents(new SeparatorBuilder())
                    .addTextDisplayComponents(
                        new TextDisplayBuilder().setContent(
                            `> Hey, <@${openerId}>, your **ticket** on **${guild.name}** was reopened.\n` +
                            `> Press the button to go to the **ticket**.`
                        )
                    )
                    .addSeparatorComponents(new SeparatorBuilder())
                    .addActionRowComponents(
                        new ActionRowBuilder().addComponents(
                            new ButtonBuilder()
                                .setLabel('Go to ticket')
                                .setEmoji('🎫')
                                .setStyle(ButtonStyle.Link)
                                .setURL(`https://discord.com/channels/${guild.id}/${channel.id}`)
                        )
                    );
                await openerMember.send({ components: [dmContainer], flags: MessageFlags.IsComponentsV2 }).catch(() => {});
            }
        }
        return;
    }

    if (!customId.startsWith('ticket_close_')) return;

    const channelId = customId.replace('ticket_close_', '');
    if (interaction.channel?.id !== channelId) {
        return interaction.reply({ content: 'This button does not belong to this channel.', flags: MessageFlags.Ephemeral }).catch(() => {});
    }

    const channel = guild?.channels.cache.get(channelId);
    if (!channel) {
        return interaction.reply({ content: 'This ticket channel no longer exists.', flags: MessageFlags.Ephemeral }).catch(() => {});
    }

    await interaction.deferUpdate().catch(() => {});

    const closedAt = Date.now();
    const ticketData = loadTicketData();
    const ticketEntry = Object.values(ticketData).find((e) => e.channelId === channelId) ?? null;
    const opener = await resolveTicketOpener(guild, channel, ticketEntry);

    const typeKey = ticketEntry?.type
        || (Object.entries(ticketTypes).find(([, info]) => channel.name.startsWith(info.channelPrefix + '-'))?.[0] ?? '');

    await archiveTicketChannel(channel, guild);

    const openerId = opener?.id ?? ticketEntry?.openerId ?? '';
    const controlContainer = new ContainerBuilder()
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                `## Ticket closed\n` +
                `Closed by ${member} · <t:${Math.floor(closedAt / 1000)}:R>`
            )
        )
        .addSeparatorComponents(new SeparatorBuilder())
        .addActionRowComponents(
            new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId(`ticket_reopen|${channelId}|${openerId}|${typeKey}`)
                    .setLabel('Reopen')
                    .setStyle(ButtonStyle.Secondary),
                new ButtonBuilder()
                    .setCustomId(`ticket_delete|${channelId}`)
                    .setLabel('Delete')
                    .setStyle(ButtonStyle.Secondary),
            )
        );
    try {
        await channel.send({ components: [controlContainer], flags: MessageFlags.IsComponentsV2 });
    } catch (err) {
        console.error('Error while sending the control message:', err.message);
    }
    closeTicketInData(channelId);
}

async function handleExternalTicketDeletion(channel) {
    try {
        if (deletingChannels.has(channel.id)) return;
        const guild = channel.guild;
        if (!guild) return;

        const data = loadTicketData();
        const entryPair = Object.entries(data).find(([, e]) => e.channelId === channel.id);
        if (!entryPair) return;

        const [ticketId, entry] = entryPair;
        if (entry.transcriptUrl) return;

        const closedAt = Date.now();
        const openerId = entry.openerId ?? null;
        const opener = openerId ? await guild.members.fetch(openerId).catch(() => null) : null;
        const ticketInfo = ticketTypes[entry.type] ?? null;

        let deletedByMember = null;
        try {
            const auditLogs = await guild.fetchAuditLogs({ type: AuditLogEvent.ChannelDelete, limit: 5 });
            const auditEntry = auditLogs.entries.find(
                (e) => e.target?.id === channel.id && Date.now() - e.createdTimestamp < 10_000
            );
            if (auditEntry?.executor && !auditEntry.executor.bot) {
                deletedByMember = await guild.members.fetch(auditEntry.executor.id).catch(() => null);
            }
        } catch { }

        await archiveAndSendTranscript({
            channel,
            guild,
            opener,
            openerId,
            closedByUser: deletedByMember?.user ?? null,
            closedByDisplay: deletedByMember ?? 'Unknown (channel deleted manually)',
            closedAt,
            ticketId,
            ticketInfo,
            includeRatingButton: false,
        });
    } catch (err) {
        console.error('Error while processing an externally deleted ticket channel:', err);
    }
}

module.exports = {
    ticketTypes,
    loadTicketData,
    closeTicketInData,
    getClosedCategoryId,
    archiveTicketChannel,
    isTicketChannel,
    canManageTicket,
    resolveTicketOpener,
    handleTicketButton,
    handleTicketSelect,
    handleTicketRatingModal,
    handleExternalTicketDeletion,
    createTicketChannel,
};