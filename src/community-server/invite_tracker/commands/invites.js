'use strict';

const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const u = require('../utils');
const { buildOwnContainer } = require('../view');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('invites')
        .setDescription('Shows how many members you have invited'),

    async execute(interaction) {
        if (!u.settings().enabled) {
            await interaction.reply({ content: 'The invite tracker is currently disabled.', flags: MessageFlags.Ephemeral });
            return;
        }
        await interaction.reply({
            components: [buildOwnContainer(interaction.user.id)],
            flags: MessageFlags.IsComponentsV2,
            allowedMentions: { parse: [] },
        });
    },
};
