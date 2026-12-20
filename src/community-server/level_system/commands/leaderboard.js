'use strict';

const {
    SlashCommandBuilder, MessageFlags, ContainerBuilder, TextDisplayBuilder, SeparatorBuilder,
} = require('discord.js');
const u = require('../utils');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('leaderboard')
        .setDescription('Shows the top 10 of the level system'),

    async execute(interaction) {
        if (!u.settings().enabled) {
            await interaction.reply({ content: 'The level system is currently disabled.', flags: MessageFlags.Ephemeral });
            return;
        }

        const top = u.ranking().slice(0, 10);
        const medals = ['🥇', '🥈', '🥉'];
        const lines = top.map((entry, i) =>
            `${medals[i] ?? `**${i + 1}.**`} <@${entry.id}> – Level **${u.levelFromXp(entry.xp).level}** · ${entry.xp} XP`);

        const container = new ContainerBuilder()
            .addTextDisplayComponents(new TextDisplayBuilder().setContent('## 🏆 Leaderboard'))
            .addSeparatorComponents(new SeparatorBuilder())
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(lines.join('\n') || 'Nobody has earned XP yet.'));

        await interaction.reply({
            components: [container],
            flags: MessageFlags.IsComponentsV2,
            allowedMentions: { parse: [] },
        });
    },
};
