const {
    SlashCommandBuilder,
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    MessageFlags,
    PermissionFlagsBits,
} = require('discord.js');
const fs   = require('fs');
const path = require('path');

const DATA_FILE = path.join(__dirname, '../../../../data/tickets.json');

function loadData() {
    try {
        if (fs.existsSync(DATA_FILE)) return JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));
    } catch { }
    return {};
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('ticket-log')
        .setDescription('Shows the stored transcript of a ticket')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
        .addStringOption(opt =>
            opt.setName('ticket_id')
                .setDescription('The ticket ID of the ticket you are looking for (e.g. ABC12345)')
                .setRequired(true)
                .setAutocomplete(true)
        ),

    async execute(interaction) {
        const ticketId = interaction.options.getString('ticket_id').trim().toUpperCase();

        const data = loadData();

        const entry = data[ticketId];
        if (!entry || !entry.transcriptUrl) {
            return interaction.reply({
                content: `No transcript found for ticket \`${ticketId}\`.`,
                flags: 64,
            });
        }

        const container = new ContainerBuilder()
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(`## TICKET-**${ticketId}**`)
            )
            .addSeparatorComponents(new SeparatorBuilder())
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent('Here is the transcript you asked for.')
            )
            .addSeparatorComponents(new SeparatorBuilder())
            .addActionRowComponents(
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setLabel('Transcript')
                        .setEmoji('🔍')
                        .setStyle(ButtonStyle.Link)
                        .setURL(entry.transcriptUrl)
                )
            );

        await interaction.reply({ components: [container], flags: MessageFlags.IsComponentsV2 });
    },

    async autocomplete(interaction) {
        const focused = interaction.options.getFocused().toLowerCase();
        const data = loadData();

        const choices = Object.entries(data)
            .filter(([id, entry]) => entry.transcriptUrl && id.toLowerCase().includes(focused))
            .sort(([, a], [, b]) => (b.deletedAt ?? b.createdAt ?? 0) - (a.deletedAt ?? a.createdAt ?? 0))
            .slice(0, 25)
            .map(([id, entry]) => ({
                name: `${id}${entry.channelName ? ` — ${entry.channelName}` : ''}`.slice(0, 100),
                value: id,
            }));

        await interaction.respond(choices).catch(() => {});
    },
};

