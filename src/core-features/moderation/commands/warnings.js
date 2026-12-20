'use strict';

const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { loadWarns, saveWarns, logAction, denyIfNoPermission } = require('../utils');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('warnings')
        .setDescription('Shows or deletes the warnings of a user')
        .addUserOption((o) => o.setName('user').setDescription('The user').setRequired(true))
        .addIntegerOption((o) =>
            o.setName('remove').setDescription('Number of the warning to delete').setMinValue(1)),

    async execute(interaction) {
        if (await denyIfNoPermission(interaction, 'warn')) return;

        const user = interaction.options.getUser('user');
        const removeNr = interaction.options.getInteger('remove');
        const data = loadWarns();
        const list = data[user.id] ?? [];

        if (removeNr !== null) {
            if (removeNr > list.length) {
                return interaction.reply({ content: `Warning #${removeNr} does not exist.`, flags: MessageFlags.Ephemeral });
            }
            list.splice(removeNr - 1, 1);
            data[user.id] = list;
            if (list.length === 0) delete data[user.id];
            saveWarns(data);
            await interaction.reply({ content: `Warning #${removeNr} of ${user} was removed.`, flags: MessageFlags.Ephemeral });
            await logAction(interaction, { action: '🧹 Warning removed', target: user, details: `Warning #${removeNr}` });
            return;
        }

        if (list.length === 0) {
            return interaction.reply({ content: `${user} has no warnings.`, flags: MessageFlags.Ephemeral });
        }

        const lines = list.slice(-15).map((w, i, arr) => {
            const nr = list.length - arr.length + i + 1;
            return `**#${nr}** · <t:${Math.floor(w.createdAt / 1000)}:d> · by <@${w.moderatorId}>\n> ${w.reason}`;
        });
        await interaction.reply({
            content: `**Warnings of ${user.username}** (${list.length})\n${lines.join('\n')}`.slice(0, 2000),
            flags: MessageFlags.Ephemeral,
        });
    },
};

