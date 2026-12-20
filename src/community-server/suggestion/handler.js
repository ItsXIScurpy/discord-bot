const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const {
    loadData,
    saveData,
    findEntryByShortId,
    renderSuggestionContainer,
    SUGGESTION_CHANNEL_ID,
    SUGGESTION_MOD_ROLE_ID,
} = require('./suggestion.js');

function truncate(text, maxLength) {
    return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}

async function applyStatus(interaction, status) {
    const modRoleIds = Array.isArray(SUGGESTION_MOD_ROLE_ID)
        ? SUGGESTION_MOD_ROLE_ID
        : [SUGGESTION_MOD_ROLE_ID];
    const canManageSuggestions = interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
        || modRoleIds
            .filter(id => typeof id === 'string' && id.trim())
            .some(roleId => interaction.member.roles.cache.has(roleId.trim()));

    if (!canManageSuggestions) {
        await interaction.reply({
            content: 'You do not have permission to manage suggestions.',
            flags: MessageFlags.Ephemeral,
        });
        return;
    }

    const shortId = interaction.options.getString('id');
    const data = loadData();
    const found = findEntryByShortId(data, shortId);

    if (!found) {
        await interaction.reply({
            content: `No suggestion found with the ID \`${shortId}\`.`,
            flags: MessageFlags.Ephemeral,
        });
        return;
    }

    const { messageId, entry } = found;
    entry.status = status;
    saveData(data);

    const channel = await interaction.client.channels.fetch(SUGGESTION_CHANNEL_ID).catch(() => null);
    const message = channel ? await channel.messages.fetch(messageId).catch(() => null) : null;

    if (message) {
        const author = await interaction.client.users.fetch(entry.authorId).catch(() => interaction.user);
        const container = await renderSuggestionContainer(interaction.client, entry, messageId, author);
        await message.edit({ components: [container], flags: message.flags }).catch(() => { });
    }

    await interaction.reply({
        content: `Suggestion \`${entry.id}\` was ${status === 'accepted' ? 'accepted ✅' : 'denied ❌'}.`,
        flags: MessageFlags.Ephemeral,
    });
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('suggestion')
        .setDescription('Manage submitted suggestions')
        .addSubcommand(sub => sub
            .setName('accept')
            .setDescription('Accept a suggestion')
            .addStringOption(opt => opt
                .setName('id')
                .setDescription('Suggestion ID, e.g. VS-12')
                .setRequired(true)
                .setAutocomplete(true)))
        .addSubcommand(sub => sub
            .setName('deny')
            .setDescription('Deny a suggestion')
            .addStringOption(opt => opt
                .setName('id')
                .setDescription('Suggestion ID, e.g. VS-12')
                .setRequired(true)
                .setAutocomplete(true))),

    async execute(interaction) {
        const subcommand = interaction.options.getSubcommand();

        if (subcommand === 'accept') {
            await applyStatus(interaction, 'accepted');
            return;
        }

        if (subcommand === 'deny') {
            await applyStatus(interaction, 'denied');
        }
    },

    async autocomplete(interaction) {
        const focused = interaction.options.getFocused().toLowerCase();
        const data = loadData();

        const openEntries = Object.values(data.entries)
            .filter(entry => entry.status === 'open')
            .sort((a, b) => a.createdAt - b.createdAt);

        const choices = openEntries
            .filter(entry => `${entry.id} ${entry.content}`.toLowerCase().includes(focused))
            .slice(0, 25)
            .map(entry => ({
                name: `${entry.id} — ${truncate(entry.content, 80)}`,
                value: entry.id,
            }));

        await interaction.respond(choices).catch(() => { });
    },
};
