'use strict';

const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const u = require('../utils');
const view = require('../view');
const { makeBackup } = require('../handler');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('backup')
        .setDescription('Server backups: create and restore snapshots')
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addSubcommand(sub => sub
            .setName('create')
            .setDescription('Creates a backup of roles, channels and settings')
            .addStringOption(opt => opt.setName('name').setDescription('Name of the backup (optional)').setMaxLength(60)))
        .addSubcommand(sub => sub
            .setName('panel')
            .setDescription('Shows all backups to restore or delete')),

    async execute(interaction) {
        if (!u.settings().enabled) {
            await interaction.reply({ content: 'Server backups are currently disabled.', flags: MessageFlags.Ephemeral });
            return;
        }
        if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
            await interaction.reply({ content: 'You do not have permission to do that.', flags: MessageFlags.Ephemeral });
            return;
        }

        if (interaction.options.getSubcommand() === 'create') {
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            try {
                const meta = await makeBackup(interaction.guild, {
                    name: interaction.options.getString('name'),
                    createdBy: interaction.user.id,
                    client: interaction.client,
                });
                const c = meta.counts;
                await interaction.editReply(
                    `Backup **${meta.name}** created: ${c.roles} roles, ${c.channels} channels, ${c.emojis} emojis, ${c.members} members with roles.\n` +
                    'Use `/backup panel` to restore it.',
                );
            } catch (err) {
                console.error('[ServerBackup] Backup failed:', err);
                await interaction.editReply(`The backup failed: ${err.message}`);
            }
            return;
        }

        await interaction.reply({
            components: [view.buildPanel(interaction.guildId)],
            flags: MessageFlags.IsComponentsV2,
            allowedMentions: { parse: [] },
        });
    },
};
