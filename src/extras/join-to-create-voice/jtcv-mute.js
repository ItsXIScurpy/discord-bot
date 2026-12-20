const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const jtcvSystem = require('./jtcv-system');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('vc-mute')
        .setDescription('Mutes or unmutes a user in your private voice channel')
        .addUserOption(opt =>
            opt.setName('user')
                .setDescription('The user to mute/unmute')
                .setRequired(true)),

    async execute(interaction) {
        const data = await jtcvSystem.requireOwnedTempChannel(interaction, 'mute');
        if (!data) return;

        const target = interaction.options.getUser('user');

        if (target.id === interaction.user.id) {
            await interaction.reply({ content: 'You cannot mute yourself.', flags: MessageFlags.Ephemeral });
            return;
        }

        const member = interaction.guild.members.cache.get(target.id)
            ?? await interaction.guild.members.fetch(target.id).catch(() => null);

        if (!member || member.voice.channelId !== interaction.channelId) {
            await interaction.reply({ content: 'This user is not in your channel right now.', flags: MessageFlags.Ephemeral });
            return;
        }

        const newMuteState = !member.voice.serverMute;
        await member.voice.setMute(newMuteState, 'Muted/unmuted by channel owner');

        await jtcvSystem.sendVoiceActionDM(
            target,
            interaction.user,
            newMuteState
                ? `${target} you have been muted in this voice channel. Wait until the owner lifts your mute.`
                : `${target} you have been unmuted in this voice channel.`
        );

        await interaction.reply({
            content: newMuteState
                ? `<@${target.id}> was muted.`
                : `<@${target.id}> was unmuted.`,
        });
    },
};