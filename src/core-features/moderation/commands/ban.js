'use strict';

const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { checkTarget, dmUser, logAction, denyIfNoPermission } = require('../utils');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('ban')
        .setDescription('Bans a user')
        .addUserOption((o) => o.setName('user').setDescription('The user').setRequired(true))
        .addStringOption((o) => o.setName('reason').setDescription('Reason').setMaxLength(400))
        .addIntegerOption((o) =>
            o.setName('delete_days').setDescription('Delete messages from the last X days (0-7)')
                .setMinValue(0).setMaxValue(7)),

    async execute(interaction) {
        if (await denyIfNoPermission(interaction, 'ban')) return;

        const user = interaction.options.getUser('user');
        const reason = interaction.options.getString('reason') ?? 'No reason provided';
        const days = interaction.options.getInteger('delete_days') ?? 0;

        const member = interaction.options.getMember('user');
        if (member) {
            const error = checkTarget(interaction, member);
            if (error) return interaction.reply({ content: error, flags: MessageFlags.Ephemeral });
            if (!member.bannable) {
                return interaction.reply({ content: 'I cannot ban this user.', flags: MessageFlags.Ephemeral });
            }
            await dmUser(user, `🔨 You were banned from **${interaction.guild.name}**.\nReason: ${reason}`);
        } else if (user.id === interaction.user.id || user.id === interaction.client.user.id) {
            return interaction.reply({ content: 'That is not possible.', flags: MessageFlags.Ephemeral });
        }

        try {
            await interaction.guild.members.ban(user, {
                reason: `${reason} (by ${interaction.user.tag})`,
                deleteMessageSeconds: days * 86400,
            });
        } catch (err) {
            console.error('[Mod] Ban failed:', err);
            return interaction.reply({ content: 'The ban failed (missing permissions?).', flags: MessageFlags.Ephemeral });
        }
        await interaction.reply({ content: `🔨 **${user.tag}** was banned.\n> Reason: ${reason}` });
        await logAction(interaction, { action: '🔨 Ban', target: user, reason, details: days ? `Messages of the last ${days} day(s) deleted` : null });
    },
};

