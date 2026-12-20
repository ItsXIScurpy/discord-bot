const fs = require('fs');
const path = require('path');
const {
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    SectionBuilder,
    ThumbnailBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    MessageFlags,
    ChannelType,
} = require('discord.js');

const config = require('../../../config.json');

const suggestionConfig = config['community-server']?.suggestion ?? config.suggestion ?? {};
const SUGGESTION_CHANNEL_ID = (suggestionConfig.channel_id ?? '').trim();
const SUGGESTION_MOD_ROLE_ID = suggestionConfig.mod_role_id ?? '';

const DATA_FILE = path.join(__dirname, '..', '..', '..', 'data', 'suggestion.json');

function loadData() {
    try {
        const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
        return {
            counter: parsed.counter ?? 0,
            entries: parsed.entries ?? {},
        };
    } catch {
        return { counter: 0, entries: {} };
    }
}

function saveData(data) {
    fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

function nextShortId(data) {
    let shortId;
    do {
        const randomNumber = Math.floor(100000 + Math.random() * 900000);
        shortId = `vs-${randomNumber}`;
    } while (Object.values(data.entries).some(entry => entry.id === shortId));

    return shortId;
}

function findEntryByShortId(data, shortId) {
    const normalized = shortId.trim().toUpperCase();
    const found = Object.entries(data.entries).find(
        ([, entry]) => entry.id.toUpperCase() === normalized
    );
    return found ? { messageId: found[0], entry: found[1] } : null;
}

function buildVoteButtons(messageId, yesCount, noCount, status) {
    const votingClosed = status !== 'open';

    let statusLabel = 'Pending';
    let statusStyle = ButtonStyle.Secondary;

    if (status === 'accepted') {
        statusLabel = 'Accepted';
        statusStyle = ButtonStyle.Success;
    } else if (status === 'denied') {
        statusLabel = 'Denied';
        statusStyle = ButtonStyle.Danger;
    }

    return new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`suggestion_vote:yes:${messageId}`)
            .setLabel(`Yes (${yesCount})`)
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(votingClosed),
        new ButtonBuilder()
            .setCustomId(`suggestion_vote:no:${messageId}`)
            .setLabel(`No (${noCount})`)
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(votingClosed),
        new ButtonBuilder()
            .setCustomId(`suggestion_status:${messageId}`)
            .setLabel(statusLabel)
            .setStyle(statusStyle)
            .setDisabled(true)
    );
}

function buildSuggestionContainer({
    user, content, createdAt, messageId, shortId,
    yesCount, noCount, status,
}) {
    return new ContainerBuilder()
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent('## New Suggestion')
        )
        .addSeparatorComponents(new SeparatorBuilder())
        .addSectionComponents(
            new SectionBuilder()
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(`> ${content}`),
                    new TextDisplayBuilder().setContent(
                        `**Suggestion ID:** \`${shortId}\`\n` +
                        `**Suggested by:** ${user}\n` +
                        `**User ID:** \`${user.id}\``
                    )
                )
                .setThumbnailAccessory(
                    new ThumbnailBuilder().setURL(
                        user.displayAvatarURL({ extension: 'png', size: 256 })
                    )
                )
        )
        .addSeparatorComponents(new SeparatorBuilder())
        .addActionRowComponents(buildVoteButtons(messageId, yesCount, noCount, status));
}

async function renderSuggestionContainer(client, entry, messageId, user) {
    return buildSuggestionContainer({
        user,
        content: entry.content,
        createdAt: entry.createdAt,
        messageId,
        shortId: entry.id,
        yesCount: entry.yes.length,
        noCount: entry.no.length,
        status: entry.status,
    });
}

function setupSuggestion(client) {
    if (!SUGGESTION_CHANNEL_ID) {
        return { ok: false, reason: 'channel_id not configured' };
    }

    client.on('messageCreate', async (message) => {
        if (message.channelId !== SUGGESTION_CHANNEL_ID) return;
        if (suggestionConfig.enabled === false) return;
        if (message.author.bot) return;

        const content = message.content?.trim();

        await message.delete().catch(() => { });

        if (!content) {
            await message.author.send(
                'Your suggestion could not be posted because it contained no text. Please try again.'
            ).catch(() => { });
            return;
        }

        try {
            const createdAt = Date.now();

            const data = loadData();
            const shortId = nextShortId(data);
            saveData(data);

            const sentMessage = await message.channel.send({
                components: [
                    buildSuggestionContainer({
                        user: message.author,
                        content,
                        createdAt,
                        messageId: 'pending',
                        shortId,
                        yesCount: 0,
                        noCount: 0,
                        status: 'open',
                    }),
                ],
                flags: MessageFlags.IsComponentsV2,
                allowedMentions: { users: [message.author.id] },
            });

            data.entries[sentMessage.id] = {
                id: shortId,
                authorId: message.author.id,
                content,
                createdAt,
                yes: [],
                no: [],
                status: 'open',
            };
            saveData(data);

            await sentMessage.edit({
                components: [
                    buildSuggestionContainer({
                        user: message.author,
                        content,
                        createdAt,
                        messageId: sentMessage.id,
                        shortId,
                        yesCount: 0,
                        noCount: 0,
                        status: 'open',
                    }),
                ],
                flags: MessageFlags.IsComponentsV2,
            });

            if (message.channel.type === ChannelType.GuildText) {
                await sentMessage.startThread({
                    name: `Suggestion by ${message.author.username}`.slice(0, 100),
                    autoArchiveDuration: 1440,
                }).catch(() => { });
            }
        } catch (error) {
            console.error('Error while creating a suggestion:', error);
        }
    });

    return { ok: true };
}

async function handleSuggestionVote(interaction) {
    if (!interaction.isButton()) return;
    if (!interaction.customId.startsWith('suggestion_vote:')) return;
    if (suggestionConfig.enabled === false) {
        await interaction.reply({ content: 'Suggestions are currently disabled.', flags: MessageFlags.Ephemeral }).catch(() => {});
        return;
    }

    const [, choice, messageId] = interaction.customId.split(':');
    const userId = interaction.user.id;

    const data = loadData();
    const entry = data.entries[messageId];

    if (!entry) {
        await interaction.reply({
            content: 'This suggestion is no longer available.',
            flags: MessageFlags.Ephemeral,
        }).catch(() => { });
        return;
    }

    if (entry.status !== 'open') {
        await interaction.reply({
            content: 'Voting on this suggestion has already closed.',
            flags: MessageFlags.Ephemeral,
        }).catch(() => { });
        return;
    }

    entry.yes = entry.yes.filter(id => id !== userId);
    entry.no = entry.no.filter(id => id !== userId);

    if (choice === 'yes') {
        entry.yes.push(userId);
    } else if (choice === 'no') {
        entry.no.push(userId);
    }

    saveData(data);

    const author = await interaction.client.users.fetch(entry.authorId).catch(() => interaction.user);
    const updatedContainer = await renderSuggestionContainer(interaction.client, entry, messageId, author);

    await interaction.update({
        components: [updatedContainer],
        flags: MessageFlags.IsComponentsV2,
    });
}

module.exports = {
    setupSuggestion,
    handleSuggestionVote,
    loadData,
    saveData,
    findEntryByShortId,
    renderSuggestionContainer,
    SUGGESTION_CHANNEL_ID,
    SUGGESTION_MOD_ROLE_ID,
};
