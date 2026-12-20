'use strict';

const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const u = require('../utils');
const { buildAdminContainer } = require('../view');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('invites-admin')
        .setDescription('Shows all inviters and the members they invited')
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

    async execute(interaction) {
        if (!u.settings().enabled) {
            await interaction.reply({ content: 'The invite tracker is currently disabled.', flags: MessageFlags.Ephemeral });
            return;
        }
        if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
            await interaction.reply({ content: 'You do not have permission to do that.', flags: MessageFlags.Ephemeral });
            return;
        }
        const { container } = buildAdminContainer(0);
        await interaction.reply({
            components: [container],
            flags: MessageFlags.IsComponentsV2,
            allowedMentions: { parse: [] },
        });
    },
};
