'use strict';

const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { logAction, denyIfNoPermission } = require('../utils');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('unmute')
        .setDescription('Lifts the mute of a user')
        .addUserOption((o) => o.setName('user').setDescription('The user').setRequired(true)),

    async execute(interaction) {
        if (await denyIfNoPermission(interaction, 'mute')) return;

        const target = interaction.options.getMember('user');
        if (!target) return interaction.reply({ content: 'This user is not on the server.', flags: MessageFlags.Ephemeral });
        if (!target.isCommunicationDisabled()) {
            return interaction.reply({ content: 'This user is not muted.', flags: MessageFlags.Ephemeral });
        }

        try {
            await target.timeout(null, `Unmute by ${interaction.user.tag}`);
        } catch (err) {
            console.error('[Mod] Unmute failed:', err);
            return interaction.reply({ content: 'The mute could not be lifted (missing permissions?).', flags: MessageFlags.Ephemeral });
        }
        await interaction.reply({ content: `🔊 ${target} was unmuted.` });
        await logAction(interaction, { action: '🔊 Unmute', target: target.user });
    },
};

