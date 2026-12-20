const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const jtcvSystem = require('./jtcv-system');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('vc-ban')
        .setDescription('Permanently bans a user from your private voice channel')
        .addUserOption(opt =>
            opt.setName('user')
                .setDescription('The user to ban')
                .setRequired(true)),

    async execute(interaction) {
        const data = await jtcvSystem.requireOwnedTempChannel(interaction, 'ban');
        if (!data) return;

        const target = interaction.options.getUser('user');

        if (target.id === interaction.user.id) {
            await interaction.reply({ content: 'You cannot ban yourself.', flags: MessageFlags.Ephemeral });
            return;
        }

        await interaction.channel.permissionOverwrites.edit(target.id, {
            ViewChannel: true,
            Connect: false,
            Speak: false,
        });

        const member = interaction.guild.members.cache.get(target.id)
            ?? await interaction.guild.members.fetch(target.id).catch(() => null);

        if (member && member.voice.channelId === interaction.channelId) {
            await member.voice.disconnect('Banned by channel owner');
        }

        await jtcvSystem.sendVoiceActionDM(
            target,
            interaction.user,
            `${target} you have been banned from this voice channel. You cannot rejoin.`
        );

        await interaction.reply({ content: `<@${target.id}> was banned from the channel and can no longer join.` });
    },
};