'use strict';

const {
    SlashCommandBuilder,
    PermissionFlagsBits,
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    SectionBuilder,
    ThumbnailBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    MessageFlags,
} = require('discord.js');
const fs = require('fs');
const path = require('path');

const { createTicketChannel } = require('../../../core-features/tickets/handler.js');
const config = require('../../../../config.json');

function cfg() {
    return config.extras?.giveaways ?? {};
}

function giveawayImageUrl() {
    return typeof cfg().image_url === 'string' ? cfg().image_url.trim() : '';
}

function isEnabled() {
    return cfg().enabled === true;
}

const DATA_FILE = path.join(__dirname, '..', '..', '..', '..', 'data', 'giveaways.json');

function loadData() {
    for (const file of [DATA_FILE, `${DATA_FILE}.bak`]) {
        try {
            const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
            if (parsed && typeof parsed === 'object') return parsed;
        } catch (error) {
            if (error.code !== 'ENOENT') console.error(`[Giveaways] ${path.basename(file)} unreadable:`, error.message);
        }
    }
    return {};
}

function saveData(data) {
    fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
    if (fs.existsSync(DATA_FILE)) {
        try { fs.copyFileSync(DATA_FILE, `${DATA_FILE}.bak`); } catch { }
    }
    const tmp = `${DATA_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    fs.renameSync(tmp, DATA_FILE);
}

function nextShortId(data) {
    let shortId;
    do {
        const randomNumber = Math.floor(100000 + Math.random() * 900000);
        shortId = `${randomNumber}`;
    } while (Object.values(data).some((entry) => entry.id === shortId));

    return shortId;
}

function findEntryByShortId(data, shortId) {
    const normalized = shortId.trim().toLowerCase();
    const found = Object.entries(data).find(
        ([, entry]) => entry.id?.toLowerCase() === normalized
    );
    return found ? { messageId: found[0], entry: found[1] } : null;
}

function hasGiveawayPermission(interaction) {
    if (
        interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) ||
        interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)
    ) {
        return true;
    }

    const allowedRoleIds = Array.isArray(cfg().role_ids)
        ? cfg().role_ids.filter(Boolean)
        : [];

    return allowedRoleIds.some((roleId) => interaction.member?.roles?.cache?.has(roleId));
}

const TIME_UNIT_SECONDS = {
    s: 1,
    m: 60,
    h: 60 * 60,
    d: 60 * 60 * 24,
    w: 60 * 60 * 24 * 7,
};

function parseDuration(input) {
    const trimmed = input.trim().toLowerCase();
    const match = trimmed.match(/^(\d+)(s|m|h|d|w)?$/);

    if (!match) return null;

    const value = parseInt(match[1], 10);
    const unit = match[2] ?? 'm';

    return value * TIME_UNIT_SECONDS[unit];
}

function buildGiveawayButtons(messageId, participantsCount, ended, shortId) {
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`giveaway_join:${messageId}`)
            .setLabel(ended ? 'Ended' : 'Join')
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(ended),
        new ButtonBuilder()
            .setCustomId(`giveaway_count:${messageId}`)
            .setLabel(`${participantsCount} participants`)
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(true),
        new ButtonBuilder()
            .setCustomId(`giveaway_id:${messageId}`)
            .setLabel(`ID: ${shortId}`)
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(true)
    );
}

function buildGiveawayContainer({ prize, endAt, endedAt, messageId, participantsCount, status, winners, hostId, winnersCount, shortId, roleId }) {
    const ended = status === 'ended';
    const endTimestamp = Math.floor(endAt / 1000);
    const endDate = new Date(endedAt ?? endAt);
    const endTimeLabel = `${new Intl.DateTimeFormat('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'UTC',
    }).format(endDate)} UTC - ${new Intl.DateTimeFormat('en-GB', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        timeZone: 'UTC',
    }).format(endDate)}`;

    const winnerText = ended
        ? (winners.length > 0
            ? `**• Winners:** ${winners.map((id) => `<@${id}>`).join(', ')}\n` +
                (winners.length === 1
                    ? `**• Congratulations**, you won \`${prize}\`!`
                    : `**• Congratulations**, you won \`${prize}\`!`) +
                '\n**• Now open a ticket** using the **button** to claim your **prize**.'
            : '**• Winners:** No winner – no participants')
        : `**• Winners:** \`${winnersCount}\``;

    const container = new ContainerBuilder()
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(ended ? '## **🎉 GIVEAWAY - ENDED**' : '## **🎉 GIVEAWAY**')
        )
        .addSeparatorComponents(new SeparatorBuilder());

    const detailsText = new TextDisplayBuilder().setContent(
        `**• Prize:** \`${prize}\`\n` +
        `${winnerText}` +
        (ended ? '' : `\n**• Hosted by:** <@${hostId}>\n**• Ends:** <t:${endTimestamp}:R>`)
    );
    const imageUrl = giveawayImageUrl();
    if (imageUrl) {
        container.addSectionComponents(
            new SectionBuilder()
                .addTextDisplayComponents(detailsText)
                .setThumbnailAccessory(new ThumbnailBuilder().setURL(imageUrl))
        );
    } else {
        container.addTextDisplayComponents(detailsText);
    }

    container.addSeparatorComponents(new SeparatorBuilder());
    if (ended) {
        container.addActionRowComponents(
            new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId(`giveaway_ticket:${messageId}`)
                    .setLabel('Open general ticket')
                    .setStyle(ButtonStyle.Secondary),
                new ButtonBuilder()
                    .setCustomId(`giveaway_participants:${messageId}`)
                    .setLabel(`${participantsCount} participants`)
                    .setStyle(ButtonStyle.Secondary)
                    .setDisabled(true),
                new ButtonBuilder()
                    .setCustomId(`giveaway_ended:${messageId}`)
                    .setLabel(endTimeLabel)
                    .setStyle(ButtonStyle.Secondary)
                    .setDisabled(true)
            )
        );
    } else {
        container.addActionRowComponents(buildGiveawayButtons(messageId, participantsCount, ended, shortId));
    }

    return container;
}

const scheduledTimers = new Map();

async function endGiveaway(client, messageId) {
    const data = loadData();
    const entry = data[messageId];

    if (!entry || entry.status === 'ended') return 'already_ended';

    clearTimeout(scheduledTimers.get(messageId));
    scheduledTimers.delete(messageId);

    let channel;
    let message;

    try {
        channel = await client.channels.fetch(entry.channelId);
        message = await channel.messages.fetch(messageId);
    } catch (error) {
        if (error.code === 10008 || error.code === 10003) {
            delete data[messageId];
            saveData(data);
            return 'not_found';
        }

        console.error('Error while ending the giveaway:', error);
        return 'error';
    }

    const pool = [...entry.participants];
    const winners = [];

    while (winners.length < entry.winnersCount && pool.length > 0) {
        const index = Math.floor(Math.random() * pool.length);
        winners.push(pool.splice(index, 1)[0]);
    }

    entry.status = 'ended';
    entry.winners = winners;
    entry.endedAt = Date.now();
    saveData(data);

    try {
        await message.edit({
            components: [buildGiveawayContainer({
                prize: entry.prize,
                endAt: entry.endAt,
                endedAt: entry.endedAt,
                messageId,
                participantsCount: entry.participants.length,
                status: entry.status,
                winners: entry.winners,
                hostId: entry.hostId,
                winnersCount: entry.winnersCount,
                shortId: entry.id,
                roleId: entry.roleId,
            })],
            flags: MessageFlags.IsComponentsV2,
            allowedMentions: { users: winners },
        });
    } catch (error) {
        console.error('Error while ending the giveaway:', error);
        return 'error';
    }

    return 'ended';
}

async function rerollGiveaway(client, messageId) {
    const data = loadData();
    const entry = data[messageId];
    if (!entry || entry.status !== 'ended') return 'not_ended';

    const pool = entry.participants.filter((id) => !entry.winners.includes(id));
    if (pool.length === 0) return 'no_candidates';

    const winner = pool[Math.floor(Math.random() * pool.length)];
    entry.winners = [...entry.winners.slice(0, -1), winner];

    try {
        const channel = await client.channels.fetch(entry.channelId);
        const message = await channel.messages.fetch(messageId);
        await message.edit({
            components: [buildGiveawayContainer({
                prize: entry.prize,
                endAt: entry.endAt,
                endedAt: entry.endedAt,
                messageId,
                participantsCount: entry.participants.length,
                status: entry.status,
                winners: entry.winners,
                hostId: entry.hostId,
                winnersCount: entry.winnersCount,
                shortId: entry.id,
                roleId: entry.roleId,
            })],
            flags: MessageFlags.IsComponentsV2,
            allowedMentions: { users: [winner] },
        });
    } catch (error) {
        console.error('Error while rerolling the giveaway:', error);
        return 'error';
    }

    saveData(data);
    return winner;
}

const MAX_TIMEOUT_MS = 24 * 60 * 60 * 1000;

function scheduleGiveawayEnd(client, messageId, remainingMs) {
    clearTimeout(scheduledTimers.get(messageId));

    if (remainingMs <= MAX_TIMEOUT_MS) {
        const timer = setTimeout(() => endGiveaway(client, messageId), Math.max(remainingMs, 0));
        scheduledTimers.set(messageId, timer);
        return;
    }

    const timer = setTimeout(
        () => scheduleGiveawayEnd(client, messageId, remainingMs - MAX_TIMEOUT_MS),
        MAX_TIMEOUT_MS
    );
    scheduledTimers.set(messageId, timer);
}

function setupGiveaway(client) {
    const data = loadData();

    for (const [messageId, entry] of Object.entries(data)) {
        if (entry.status !== 'active') continue;

        const remainingMs = entry.endAt - Date.now();
        if (remainingMs <= 0) {
            endGiveaway(client, messageId);
        } else {
            scheduleGiveawayEnd(client, messageId, remainingMs);
        }
    }

    return { ok: true };
}

async function handleGiveawayJoin(interaction) {
    if (!interaction.isButton() || !interaction.customId.startsWith('giveaway_join:')) return false;
    if (!isEnabled()) return true;

    const [, messageId] = interaction.customId.split(':');
    const data = loadData();
    const entry = data[messageId];

    if (!entry) {
        await interaction.reply({
            content: 'This giveaway is no longer available.',
            flags: MessageFlags.Ephemeral,
        }).catch(() => { });
        return true;
    }

    if (entry.status !== 'active') {
        await interaction.reply({
            content: 'This giveaway has already ended.',
            flags: MessageFlags.Ephemeral,
        }).catch(() => { });
        return true;
    }

    if (entry.requiredRoleId && !interaction.member?.roles?.cache?.has(entry.requiredRoleId)) {
        await interaction.reply({
            content: 'You need the required role to join this giveaway.',
            flags: MessageFlags.Ephemeral,
        }).catch(() => {});
        return true;
    }

    if (interaction.user.id === entry.hostId) {
        const hostContainer = new ContainerBuilder()
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent('## **🎉 GIVEAWAY**')
            )
            .addSeparatorComponents(new SeparatorBuilder())
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent('You **created** this **giveaway** and **cannot join** it yourself.')
            );

        const hostReply = await interaction.reply({
            components: [hostContainer],
            flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
        }).catch(() => { });

        if (hostReply) {
            setTimeout(() => {
                interaction.deleteReply().catch(() => { });
            }, 3000);
        }
        return true;
    }

    const userId = interaction.user.id;
    const alreadyJoined = entry.participants.includes(userId);

    if (alreadyJoined) {
        entry.participants = entry.participants.filter((id) => id !== userId);
    } else {
        entry.participants.push(userId);
    }

    saveData(data);

    await interaction.update({
        components: [buildGiveawayContainer({
            prize: entry.prize,
            endAt: entry.endAt,
            messageId,
            participantsCount: entry.participants.length,
            status: entry.status,
            winners: entry.winners ?? [],
            hostId: entry.hostId,
            winnersCount: entry.winnersCount,
            shortId: entry.id,
            roleId: entry.roleId,
        })],
        flags: MessageFlags.IsComponentsV2,
    });

    const confirmationMessage = await interaction.followUp({
        components: [
            new ContainerBuilder()
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent('## **🎉 GIVEAWAY**')
                )
                .addSeparatorComponents(new SeparatorBuilder())
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(
                        alreadyJoined
                            ? '❌ You are **no longer** participating in the giveaway.'
                            : '✅ You successfully joined the **giveaway**.'
                    )
                ),
        ],
        flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
    }).catch(() => { });

    if (confirmationMessage) {
        setTimeout(() => {
            interaction.deleteReply(confirmationMessage.id).catch(() => { });
        }, 3000);
    }
    return true;
}

function isGiveawayTicketButton(customId) {
    return typeof customId === 'string' && customId.startsWith('giveaway_ticket:');
}

async function handleGiveawayTicketButton(interaction) {
    if (!interaction.isButton()) return false;
    if (!isGiveawayTicketButton(interaction.customId)) return false;

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await createTicketChannel(interaction, 'general');
    return true;
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('giveaway')
        .setDescription('Creates or ends a giveaway')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand((sub) =>
            sub.setName('start')
                .setDescription('Starts a new giveaway')
                .addStringOption((opt) =>
                    opt.setName('prize')
                        .setDescription('What is being raffled?')
                        .setRequired(true))
                .addStringOption((opt) =>
                    opt.setName('duration')
                        .setDescription('Duration, e.g. 30s, 10m, 1h, 1d, 1w')
                        .setRequired(true))
                .addIntegerOption((opt) =>
                    opt.setName('winners')
                        .setDescription('Number of winners')
                        .setMinValue(1)
                        .setMaxValue(20)
                        .setRequired(true))
                .addRoleOption((opt) =>
                    opt.setName('ping_role')
                        .setDescription('Optional: role to additionally mention'))
                .addRoleOption((opt) =>
                    opt.setName('required_role')
                        .setDescription('Optional: role required to participate')))
        .addSubcommand((sub) =>
            sub.setName('end')
                .setDescription('Ends a giveaway immediately')
                .addStringOption((opt) =>
                    opt.setName('giveaway_id')
                        .setDescription('The ID of the giveaway (see the button on the giveaway message)')
                        .setRequired(true)
                        .setAutocomplete(true)))
        .addSubcommand((sub) =>
            sub.setName('reroll')
                .setDescription('Redraws a winner of an ended giveaway')
                .addStringOption((opt) =>
                    opt.setName('giveaway_id')
                        .setDescription('The ID of the giveaway')
                        .setRequired(true)
                        .setAutocomplete(true))),

    async autocomplete(interaction) {
        const focused = interaction.options.getFocused().trim().toLowerCase();
        const data = loadData();
        const subcommand = interaction.options.getSubcommand();

        const choices = Object.values(data)
            .filter((entry) => subcommand === 'reroll' ? entry.status === 'ended' : entry.status === 'active')
            .filter((entry) => !focused || entry.id.toLowerCase().includes(focused) || entry.prize.toLowerCase().includes(focused))
            .slice(0, 25)
            .map((entry) => ({
                name: `${entry.id} — ${entry.prize}`.slice(0, 100),
                value: entry.id,
            }));

        await interaction.respond(choices).catch(() => { });
    },

    async execute(interaction) {
        const subcommand = interaction.options.getSubcommand();

        if (!isEnabled()) {
            await interaction.reply({
                content: 'Giveaways are disabled (extras.giveaways.enabled in config.json).',
                flags: MessageFlags.Ephemeral,
            });
            return;
        }

        if (!hasGiveawayPermission(interaction)) {
            await interaction.reply({
                content: 'You do not have permission to create or end giveaways.',
                flags: MessageFlags.Ephemeral,
            });
            return;
        }

        if (subcommand === 'start') {
            const prize = interaction.options.getString('prize');
            const rawDuration = interaction.options.getString('duration');
            const winnersCount = interaction.options.getInteger('winners') ?? 1;
            const roleId = interaction.options.getRole('ping_role')?.id ?? null;
            const requiredRoleId = interaction.options.getRole('required_role')?.id ?? null;

            const durationSeconds = parseDuration(rawDuration);

            if (durationSeconds === null || durationSeconds <= 0) {
                await interaction.reply({
                    content: 'Invalid time format. Examples: `30s`, `10m`, `1h`, `1d`, `1w`.',
                    flags: MessageFlags.Ephemeral,
                });
                return;
            }

            const maxDays = Number(cfg().max_duration_days) || 60;
            if (durationSeconds > maxDays * 86400) {
                await interaction.reply({
                    content: `A giveaway may run for at most ${maxDays} days.`,
                    flags: MessageFlags.Ephemeral,
                });
                return;
            }

            if (!interaction.channel?.isTextBased() || interaction.channel.isDMBased()) {
                await interaction.reply({
                    content: 'This command can only be used in a server text channel.',
                    flags: MessageFlags.Ephemeral,
                });
                return;
            }

            const endAt = Date.now() + durationSeconds * 1000;

            const data = loadData();
            const shortId = nextShortId(data);

            await interaction.deferReply({ flags: MessageFlags.Ephemeral });

            const pingContainer = new ContainerBuilder()
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(`<@${interaction.user.id}>${roleId ? ` <@&${roleId}>` : ''}`)
                );

            const sentMessage = await interaction.channel.send({
                components: [
                    pingContainer,
                    buildGiveawayContainer({
                        prize,
                        endAt,
                        messageId: 'pending',
                        participantsCount: 0,
                        status: 'active',
                        winners: [],
                        hostId: interaction.user.id,
                        winnersCount,
                        shortId,
                        roleId,
                    }),
                ],
                allowedMentions: { users: [interaction.user.id], roles: roleId ? [roleId] : [] },
                flags: MessageFlags.IsComponentsV2,
            });

            data[sentMessage.id] = {
                id: shortId,
                prize,
                endAt,
                channelId: interaction.channelId,
                guildId: interaction.guildId,
                hostId: interaction.user.id,
                winnersCount,
                roleId,
                requiredRoleId,
                participants: [],
                status: 'active',
                winners: [],
            };
            saveData(data);

            await sentMessage.edit({
                components: [buildGiveawayContainer({
                    prize,
                    endAt,
                    messageId: sentMessage.id,
                    participantsCount: 0,
                    status: 'active',
                    winners: [],
                    hostId: interaction.user.id,
                    winnersCount,
                    shortId,
                    roleId,
                })],
                flags: MessageFlags.IsComponentsV2,
            });

            await interaction.deleteReply().catch(() => { });

            scheduleGiveawayEnd(interaction.client, sentMessage.id, durationSeconds * 1000);
            return;
        }

        if (subcommand === 'end') {
            const giveawayId = interaction.options.getString('giveaway_id');
            const data = loadData();
            const found = findEntryByShortId(data, giveawayId);

            if (!found) {
                await interaction.reply({
                    content: 'No giveaway with this ID was found.',
                    flags: MessageFlags.Ephemeral,
                });
                return;
            }

            const { messageId, entry } = found;

            if (entry.status !== 'active') {
                await interaction.reply({
                    content: 'This giveaway has already ended.',
                    flags: MessageFlags.Ephemeral,
                });
                return;
            }

            await interaction.deferReply({ flags: MessageFlags.Ephemeral });

            const result = await endGiveaway(interaction.client, messageId);

            if (result === 'not_found') {
                await interaction.editReply({
                    content: 'This giveaway no longer exists.',
                });
                return;
            }

            await interaction.deleteReply().catch(() => { });
            return;
        }

        if (subcommand === 'reroll') {
            const giveawayId = interaction.options.getString('giveaway_id');
            const found = findEntryByShortId(loadData(), giveawayId);

            if (!found) {
                await interaction.reply({ content: 'No giveaway with this ID was found.', flags: MessageFlags.Ephemeral });
                return;
            }

            const result = await rerollGiveaway(interaction.client, found.messageId);
            const messages = {
                not_ended: 'This giveaway has to be ended first.',
                no_candidates: 'There are no more participants for a reroll.',
                error: 'The winner could not be redrawn.',
            };

            await interaction.reply({
                content: messages[result] ?? `🎉 New winner: <@${result}>`,
                flags: MessageFlags.Ephemeral,
                allowedMentions: result && !messages[result] ? { users: [result] } : undefined,
            });
        }
    },
};

module.exports.setupGiveaway = (client) => (isEnabled() ? setupGiveaway(client) : { ok: false });
module.exports.handleGiveawayJoin = handleGiveawayJoin;
module.exports.handleGiveawayTicketButton = handleGiveawayTicketButton;
module.exports.isGiveawayTicketButton = isGiveawayTicketButton;
