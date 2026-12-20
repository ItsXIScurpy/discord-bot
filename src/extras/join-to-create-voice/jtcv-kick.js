const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const jtcvSystem = require('./jtcv-system');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('vc-kick')
        .setDescription('Kicks a user from your private voice channel (they can rejoin right away)')
        .addUserOption(opt =>
            opt.setName('user')
                .setDescription('The user to kick')
                .setRequired(true)),

    async execute(interaction) {
        const data = await jtcvSystem.requireOwnedTempChannel(interaction, 'kick');
        if (!data) return;

        const target = interaction.options.getUser('user');
        const member = interaction.guild.members.cache.get(target.id)
            ?? await interaction.guild.members.fetch(target.id).catch(() => null);

        if (!member || member.voice.channelId !== interaction.channelId) {
            await interaction.reply({ content: 'This user is not in your channel right now.', flags: MessageFlags.Ephemeral });
            return;
        }

        await member.voice.disconnect('Kicked by channel owner');

        await jtcvSystem.sendVoiceActionDM(
            target,
            interaction.user,
            `${target} you have been kicked from this voice channel. You can rejoin at any time.`
        );

        await interaction.reply({ content: `<@${target.id}> was kicked from the channel.` });
    },
};