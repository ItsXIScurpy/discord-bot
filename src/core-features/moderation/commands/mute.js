'use strict';

const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { checkTarget, dmUser, logAction, denyIfNoPermission } = require('../utils');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('mute')
        .setDescription('Mutes a user (timeout)')
        .addUserOption((o) => o.setName('user').setDescription('The user').setRequired(true))
        .addIntegerOption((o) =>
            o.setName('duration').setDescription('Duration').setRequired(true).addChoices(
                { name: '1 minute', value: 1 },
                { name: '5 minutes', value: 5 },
                { name: '10 minutes', value: 10 },
                { name: '1 hour', value: 60 },
                { name: '1 day', value: 1440 },
                { name: '7 days', value: 10080 },
                { name: '28 days', value: 40320 },
            ))
        .addStringOption((o) => o.setName('reason').setDescription('Reason').setMaxLength(400)),

    async execute(interaction) {
        if (await denyIfNoPermission(interaction, 'mute')) return;

        const target = interaction.options.getMember('user');
        const minutes = interaction.options.getInteger('duration');
        const reason = interaction.options.getString('reason') ?? 'No reason provided';

        const error = checkTarget(interaction, target);
        if (error) return interaction.reply({ content: error, flags: MessageFlags.Ephemeral });

        try {
            await target.timeout(minutes * 60_000, `${reason} (by ${interaction.user.tag})`);
        } catch (err) {
            console.error('[Mod] Mute failed:', err);
            return interaction.reply({ content: 'The user could not be muted (missing permissions?).', flags: MessageFlags.Ephemeral });
        }

        const until = Math.floor((Date.now() + minutes * 60_000) / 1000);
        await dmUser(target.user, `🔇 You were muted on **${interaction.guild.name}**.\nReason: ${reason}\nUntil: <t:${until}:f>`);
        await interaction.reply({ content: `🔇 ${target} was muted until <t:${until}:f>.\n> Reason: ${reason}` });
        await logAction(interaction, { action: '🔇 Mute', target: target.user, reason, details: `Until <t:${until}:f>` });
    },
};

