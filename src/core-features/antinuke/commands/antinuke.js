'use strict';

const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { settings, num, isEnabled, sendLog } = require('../utils');
const threat = require('../threat');
const quarantine = require('../quarantine');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('antinuke')
        .setDescription('Manage AntiNuke')
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addSubcommand((sub) =>
            sub.setName('status').setDescription('Shows the threat score of a user')
                .addUserOption((o) => o.setName('user').setDescription('The user').setRequired(true)))
        .addSubcommand((sub) =>
            sub.setName('release').setDescription('Releases a user from quarantine and restores their roles')
                .addUserOption((o) => o.setName('user').setDescription('The user').setRequired(true))),

    async execute(interaction) {
        const { guild, member } = interaction;
        if (!member.permissions.has(PermissionFlagsBits.Administrator)) {
            return interaction.reply({ content: 'You do not have permission to do that.', flags: MessageFlags.Ephemeral });
        }

        const user = interaction.options.getUser('user');

        if (interaction.options.getSubcommand() === 'status') {
            const { value, history } = threat.get(`${guild.id}:${user.id}`);
            const lines = [
                `**AntiNuke:** ${isEnabled() ? 'active' : 'disabled'}`,
                `**Threat score of ${user}:** ${value.toFixed(1)} / ${num(settings.threshold, 10)}`,
                `**In quarantine:** ${quarantine.isQuarantined(user.id) ? 'yes' : 'no'}`,
                history.length
                    ? `**Recent actions:** ${history.map((h) => `${h.type} (+${h.points}, <t:${Math.floor(h.ts / 1000)}:R>)`).join(', ')}`
                    : '**Recent actions:** none',
            ];
            return interaction.reply({ content: lines.join('\n'), flags: MessageFlags.Ephemeral });
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const result = await quarantine.releaseMember(guild, user.id);
        if (!result.ok) return interaction.editReply({ content: result.text });

        await sendLog(guild, '✅ AntiNuke: Quarantine lifted', [
            `**User:** ${user} (\`${user.id}\`)`,
            `**Released by:** ${interaction.user}`,
            `**Result:** ${result.text}`,
        ]);
        await interaction.editReply({ content: `✅ ${user} was released (${result.text}).` });
    },
};
