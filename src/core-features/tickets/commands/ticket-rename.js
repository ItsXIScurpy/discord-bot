const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { isTicketChannel, canManageTicket } = require('../handler');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('ticket-rename')
        .setDescription('Renames the ticket channel')
        .addStringOption(opt =>
            opt.setName('name').setDescription('New name of the channel').setRequired(true)
        ),

    async execute(interaction) {
        const { channel } = interaction;

        if (!isTicketChannel(channel)) {
            return interaction.reply({ content: 'This command can only be used in ticket channels.', flags: MessageFlags.Ephemeral });
        }

        if (!canManageTicket(interaction.member, channel)) {
            return interaction.reply({ content: 'You do not have permission to do that.', flags: MessageFlags.Ephemeral });
        }

        const rawName =interaction.options.getString('name');
        const newName = rawName.toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 100);
        if (!newName) {
            return interaction.reply({ content: 'Please enter a valid channel name.', flags: MessageFlags.Ephemeral });
        }

        const oldName = channel.name;
        await channel.setName(newName);

        await interaction.reply({ content: `Channel was renamed from \`${oldName}\` to \`${newName}\`.`, flags: MessageFlags.Ephemeral });
    },
};