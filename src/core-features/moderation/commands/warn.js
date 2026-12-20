'use strict';

const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { loadWarns, saveWarns, checkTarget, dmUser, logAction, denyIfNoPermission } = require('../utils');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('warn')
        .setDescription('Warns a user')
        .addUserOption((o) => o.setName('user').setDescription('The user').setRequired(true))
        .addStringOption((o) => o.setName('reason').setDescription('Reason').setRequired(true).setMaxLength(500)),

    async execute(interaction) {
        if (await denyIfNoPermission(interaction, 'warn')) return;

        const target = interaction.options.getMember('user');
        const reason = interaction.options.getString('reason');

        const error = checkTarget(interaction, target);
        if (error) return interaction.reply({ content: error, flags: MessageFlags.Ephemeral });

        const data = loadWarns();
        const list = data[target.id] ?? [];
        list.push({ moderatorId: interaction.user.id, reason, createdAt: Date.now() });
        data[target.id] = list;
        saveWarns(data);

        await dmUser(target.user, `⚠️ You were warned on **${interaction.guild.name}**.\nReason: ${reason}`);
        await interaction.reply({
            content: `⚠️ ${target} was warned (warning **#${list.length}**).\n> Reason: ${reason}`,
        });
        await logAction(interaction, { action: '⚠️ Warning', target: target.user, reason, details: `Warning #${list.length}` });
    },
};

