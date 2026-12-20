const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { isTicketChannel, canManageTicket } = require('../handler');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('ticket-remove')
        .setDescription('Removes a user from the ticket')
        .addUserOption(opt =>
            opt.setName('user').setDescription('The user to remove').setRequired(true)
        ),

    async execute(interaction) {
        const { channel } = interaction;

        if (!isTicketChannel(channel)) {
            return interaction.reply({ content: 'This command can only be used in ticket channels.', flags: MessageFlags.Ephemeral });
        }

        if (!canManageTicket(interaction.member, channel)) {
            return interaction.reply({ content: 'You do not have permission to do that.', flags: MessageFlags.Ephemeral });
        }

        const target =interaction.options.getMember('user');
        if (!target) return interaction.reply({ content: 'User not found.', flags: MessageFlags.Ephemeral });

        await channel.permissionOverwrites.delete(target.id).catch(() => {});

        await interaction.reply({ content: `${target} was removed from the ticket.`, flags: MessageFlags.Ephemeral });
    },
};