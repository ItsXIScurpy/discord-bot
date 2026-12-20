'use strict';

const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { logAction, denyIfNoPermission, hasModPermission } = require('../utils');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('unban')
        .setDescription('Unbans a user')
        .addStringOption((o) =>
            o.setName('user').setDescription('Banned user (name or ID)').setRequired(true).setAutocomplete(true))
        .addStringOption((o) => o.setName('reason').setDescription('Reason').setMaxLength(400)),

    async execute(interaction) {
        if (await denyIfNoPermission(interaction, 'ban')) return;

        const userId = interaction.options.getString('user').trim();
        const reason = interaction.options.getString('reason') ?? 'No reason provided';

        if (!/^\d{17,20}$/.test(userId)) {
            return interaction.reply({ content: 'Please choose a user from the list or enter a valid user ID.', flags: MessageFlags.Ephemeral });
        }

        const ban = await interaction.guild.bans.fetch(userId).catch(() => null);
        if (!ban) {
            return interaction.reply({ content: 'This user is not banned.', flags: MessageFlags.Ephemeral });
        }

        try {
            await interaction.guild.members.unban(userId, `${reason} (by ${interaction.user.tag})`);
        } catch (err) {
            console.error('[Mod] Unban failed:', err);
            return interaction.reply({ content: 'The unban failed.', flags: MessageFlags.Ephemeral });
        }
        await interaction.reply({ content: `✅ **${ban.user.tag}** was unbanned.\n> Reason: ${reason}` });
        await logAction(interaction, { action: '✅ Unban', target: ban.user, reason });
    },

    async autocomplete(interaction) {
        if (!hasModPermission(interaction, 'ban')) return interaction.respond([]).catch(() => {});
        const focused = interaction.options.getFocused().toLowerCase();
        const bans = await interaction.guild.bans.fetch().catch(() => null);
        if (!bans) return interaction.respond([]).catch(() => {});

        const choices = [...bans.values()]
            .filter((b) => b.user.tag.toLowerCase().includes(focused) || b.user.id.includes(focused))
            .slice(0, 25)
            .map((b) => ({ name: `${b.user.tag} (${b.user.id})`.slice(0, 100), value: b.user.id }));
        await interaction.respond(choices).catch(() => {});
    },
};

