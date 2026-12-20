'use strict';

const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { checkTarget, dmUser, logAction, denyIfNoPermission } = require('../utils');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('kick')
        .setDescription('Kicks a user from the server')
        .addUserOption((o) => o.setName('user').setDescription('The user').setRequired(true))
        .addStringOption((o) => o.setName('reason').setDescription('Reason').setMaxLength(400)),

    async execute(interaction) {
        if (await denyIfNoPermission(interaction, 'kick')) return;

        const target = interaction.options.getMember('user');
        const reason = interaction.options.getString('reason') ?? 'No reason provided';

        const error = checkTarget(interaction, target);
        if (error) return interaction.reply({ content: error, flags: MessageFlags.Ephemeral });
        if (!target.kickable) {
            return interaction.reply({ content: 'I cannot kick this user.', flags: MessageFlags.Ephemeral });
        }

        await dmUser(target.user, `👢 You were kicked from **${interaction.guild.name}**.\nReason: ${reason}`);
        try {
            await target.kick(`${reason} (by ${interaction.user.tag})`);
        } catch (err) {
            console.error('[Mod] Kick failed:', err);
            return interaction.reply({ content: 'The kick failed.', flags: MessageFlags.Ephemeral });
        }
        await interaction.reply({ content: `👢 **${target.user.tag}** was kicked.\n> Reason: ${reason}` });
        await logAction(interaction, { action: '👢 Kick', target: target.user, reason });
    },
};

