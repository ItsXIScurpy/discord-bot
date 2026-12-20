const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const jtcvSystem = require('./jtcv-system');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('vc-invite')
        .setDescription('Invites someone to your private voice channel')
        .addUserOption(opt =>
            opt.setName('user')
                .setDescription('The user to invite')
                .setRequired(true)),

    async execute(interaction) {
        const data = await jtcvSystem.requireOwnedTempChannel(interaction, 'invite');
        if (!data) return;

        const target = interaction.options.getUser('user');

        if (target.bot) {
            await interaction.reply({ content: 'Bots cannot be invited.', flags: MessageFlags.Ephemeral });
            return;
        }
        if (target.id === interaction.user.id) {
            await interaction.reply({ content: 'You already own this channel.', flags: MessageFlags.Ephemeral });
            return;
        }

        await interaction.channel.permissionOverwrites.edit(target.id, {
            ViewChannel: true,
            Connect: true,
            Speak: true,
        });

        let inviteLink = null;
        try {
            const invite = await interaction.channel.createInvite({
                maxUses: jtcvSystem.number(jtcvSystem.settings().invite_max_uses, 1, 0, 100),
                maxAge: jtcvSystem.number(jtcvSystem.settings().invite_max_age_seconds, 300, 0, 604800),
                unique: true,
            });
            inviteLink = invite.url;
        } catch (err) {
            console.error('[jtcv] Could not create invite link:', err.message);
        }

        await jtcvSystem.sendVoiceActionDM(
            target,
            interaction.user,
            `${target} you have been invited to this voice channel.${inviteLink ? ` ${inviteLink}` : ''}`
        );

        await interaction.reply({ content: `<@${target.id}> was invited and can now join.` });
    },
};