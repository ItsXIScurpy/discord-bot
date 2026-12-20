'use strict';

const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { logAction, denyIfNoPermission } = require('../utils');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('clear')
        .setDescription('Deletes messages in the current channel')
        .addIntegerOption((o) =>
            o.setName('amount').setDescription('Number of messages (1-100)').setRequired(true).setMinValue(1).setMaxValue(100))
        .addUserOption((o) => o.setName('user').setDescription('Only delete messages of this user')),

    async execute(interaction) {
        if (await denyIfNoPermission(interaction, 'clear')) return;

        const amount = interaction.options.getInteger('amount');
        const user = interaction.options.getUser('user');
        const { channel } = interaction;

        if (!channel?.isTextBased() || channel.isDMBased()) {
            return interaction.reply({ content: 'This only works in server channels.', flags: MessageFlags.Ephemeral });
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        try {
            let toDelete;
            if (user) {
                const fetched = await channel.messages.fetch({ limit: 100 });
                toDelete = [...fetched.filter((m) => m.author.id === user.id).values()].slice(0, amount);
            } else {
                toDelete = amount;
            }
            const deleted = await channel.bulkDelete(toDelete, true);
            if (deleted.size > 0) {
                await logAction(interaction, {
                    action: '🗑️ Messages deleted',
                    target: user,
                    details: `${deleted.size} message(s)`,
                });
            }
            await interaction.editReply({
                content: deleted.size > 0
                    ? `🗑️ ${deleted.size} message(s) deleted.`
                    : 'No deletable messages found (messages older than 14 days cannot be deleted).',
            });
        } catch (err) {
            console.error('[Mod] Clear failed:', err);
            await interaction.editReply({ content: 'Messages could not be deleted (missing permissions?).' });
        }
    },
};

