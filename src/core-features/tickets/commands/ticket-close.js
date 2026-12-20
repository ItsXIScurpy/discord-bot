const {
    SlashCommandBuilder,
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    MessageFlags,
} = require('discord.js');
const {
    ticketTypes,
    loadTicketData,
    closeTicketInData,
    archiveTicketChannel,
    isTicketChannel,
    resolveTicketOpener,
} = require('../handler');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('ticket-close')
        .setDescription('Closes the current ticket')
        .addStringOption(opt =>
            opt.setName('reason').setDescription('Reason for closing').setRequired(false)
        ),

    async execute(interaction) {
        const { channel, guild, member } = interaction;

        if (!isTicketChannel(channel, { allowClosed: false })) {
            return interaction.reply({ content: 'This command can only be used in open ticket channels.', flags: MessageFlags.Ephemeral });
        }

        const reason = interaction.options.getString('reason') ?? 'No reason provided';

        const buildCloseContainer = (seconds) => new ContainerBuilder()
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent('## **Ticket Moderation**')
            )
            .addSeparatorComponents(new SeparatorBuilder())
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    `The **ticket** will be closed by ${member} in \`${seconds}\` seconds…\n` +
                    `> **Reason:** ${reason}`
                )
            );

        await interaction.reply({ components: [buildCloseContainer(5)], flags: MessageFlags.IsComponentsV2 });
        for (let i = 4; i >= 1; i--) {
            await new Promise(r => setTimeout(r, 1000));
            await interaction.editReply({ components: [buildCloseContainer(i)], flags: MessageFlags.IsComponentsV2 }).catch(() => {});
        }
        await new Promise(r => setTimeout(r, 1000));

        const closedAt = Date.now();
        const ticketData = loadTicketData();
        const ticketEntry = Object.values(ticketData).find((e) => e.channelId === channel.id) ?? null;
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
                        .setCustomId(`ticket_reopen|${channel.id}|${openerId}|${typeKey}`)
                        .setLabel('Reopen')
                        .setStyle(ButtonStyle.Secondary),
                    new ButtonBuilder()
                        .setCustomId(`ticket_delete|${channel.id}`)
                        .setLabel('Delete')
                        .setStyle(ButtonStyle.Secondary),
                )
            );

        try {
            await channel.send({ components: [controlContainer], flags: MessageFlags.IsComponentsV2 });
        } catch (err) {
            console.error('Error while sending the control message:', err.message);
        }
        closeTicketInData(channel.id);
    },
};
