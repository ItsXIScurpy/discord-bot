'use strict';

const {
    SlashCommandBuilder, MessageFlags, ContainerBuilder, TextDisplayBuilder, SeparatorBuilder,
    SectionBuilder, ThumbnailBuilder,
} = require('discord.js');
const u = require('../utils');

const BAR_SIZE = 10;

function progressBar(percent) {
    const filled = Math.max(0, Math.min(BAR_SIZE, Math.round((percent / 100) * BAR_SIZE)));
    return '▰'.repeat(filled) + '▱'.repeat(BAR_SIZE - filled);
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('profile')
        .setDescription('Shows your own level profile'),

    async execute(interaction) {
        if (!u.settings().enabled) {
            await interaction.reply({ content: 'The level system is currently disabled.', flags: MessageFlags.Ephemeral });
            return;
        }

        const user = interaction.user;
        const member = interaction.member;
        const data = u.peekUser(user.id);
        const { level, current, needed } = u.levelFromXp(data.xp);
        const percent = Math.floor((current / needed) * 100);
        const rank = data.xp > 0 ? u.rankOf(user.id) : null;

        const joined = member?.joinedTimestamp ? Math.floor(member.joinedTimestamp / 1000) : null;
        const guildName = interaction.guild?.name ?? 'Server';

        const container = new ContainerBuilder()
            .addSectionComponents(
                new SectionBuilder()
                    .addTextDisplayComponents(
                        new TextDisplayBuilder().setContent(
                            `## User profile of ${user.displayName}\n` +
                            `**Level ${level}** · Rank **${rank ? `#${rank}` : '–'}**\n` +
                            `${progressBar(percent)} ${percent} %\n` +
                            `-# ${current} / ${needed} XP to level ${level + 1}`,
                        ),
                    )
                    .setThumbnailAccessory(
                        new ThumbnailBuilder().setURL(user.displayAvatarURL({ extension: 'png', size: 256 })),
                    ),
            )
            .addSeparatorComponents(new SeparatorBuilder())
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    `**${data.xp}** XP · **${data.messages}** messages\n` +
                    `**${data.voiceMinutes} min** in voice channels\n` +
                    `On the server since ${joined ? `<t:${joined}:D>` : '–'}`,
                ),
            )
            .addSeparatorComponents(new SeparatorBuilder())
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# ${guildName} - <t:${Math.floor(Date.now() / 1000)}:R>`));

        await interaction.reply({
            components: [container],
            flags: MessageFlags.IsComponentsV2,
            allowedMentions: { parse: [] },
        });
    },
};
