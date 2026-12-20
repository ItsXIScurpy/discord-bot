'use strict';

const {
    SlashCommandBuilder, MessageFlags, ContainerBuilder, TextDisplayBuilder, SeparatorBuilder,
    SectionBuilder, ThumbnailBuilder,
} = require('discord.js');
const u = require('../utils');

function bar(current, needed, size = 12) {
    const filled = Math.max(0, Math.min(size, Math.round((current / needed) * size)));
    return '▰'.repeat(filled) + '▱'.repeat(size - filled);
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('rank')
        .setDescription('Shows level and XP of you or another user')
        .addUserOption(opt => opt.setName('user').setDescription('The user (empty = yourself)')),

    async execute(interaction) {
        if (!u.settings().enabled) {
            await interaction.reply({ content: 'The level system is currently disabled.', flags: MessageFlags.Ephemeral });
            return;
        }

        const target = interaction.options.getUser('user') ?? interaction.user;
        if (target.bot) {
            await interaction.reply({ content: 'Bots do not earn XP.', flags: MessageFlags.Ephemeral });
            return;
        }

        const data = u.peekUser(target.id);
        const { level, current, needed } = u.levelFromXp(data.xp);
        const rank = u.rankOf(target.id);

        const container = new ContainerBuilder()
            .addTextDisplayComponents(new TextDisplayBuilder().setContent('## 📊 Rank'))
            .addSeparatorComponents(new SeparatorBuilder())
            .addSectionComponents(
                new SectionBuilder()
                    .addTextDisplayComponents(
                        new TextDisplayBuilder().setContent(
                            `**${target.displayName}**\n` +
                            `Level **${level}** · Rank **${rank ? `#${rank}` : '–'}**\n` +
                            `${bar(current, needed)} ${current} / ${needed} XP\n` +
                            `Total: **${data.xp} XP**\n` +
                            `Messages: **${data.messages}** · Voice: **${data.voiceMinutes} min**`,
                        ),
                    )
                    .setThumbnailAccessory(new ThumbnailBuilder().setURL(target.displayAvatarURL({ extension: 'png', size: 256 }))),
            );

        await interaction.reply({
            components: [container],
            flags: MessageFlags.IsComponentsV2,
            allowedMentions: { parse: [] },
        });
    },
};
