'use strict';

const {
    Events,
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    MessageFlags,
} = require('discord.js');
const config = require('../../../config.json');
const verifyConfig = config['core-features']?.verify ?? config.verify ?? {};
const { getVerifiedCount, buildVerifyPanelContainer } = require('./verify');

async function handleVerifyButton(interaction) {
    if (!interaction.isButton()) return;
    if (interaction.customId !== 'verify_start') return;
    if (verifyConfig.enabled === false) {
        await interaction.reply({ content: 'Verification is currently disabled.', flags: MessageFlags.Ephemeral });
        return;
    }

    const { guild, member } = interaction;
    if (!guild || !member) return;

    const verifiedRoleId = typeof verifyConfig.verified_role_id === 'string'
        ? verifyConfig.verified_role_id.trim()
        : '';
    const unverifiedRoleId = typeof verifyConfig.unverified_role_id === 'string'
        ? verifyConfig.unverified_role_id.trim()
        : '';

    if (!verifiedRoleId) {
        await interaction.reply({
            content: 'The verify system is not configured yet (`verify.verified_role_id` is missing in `config.json`).',
            flags: MessageFlags.Ephemeral,
        });
        return;
    }

    const verifiedRole = guild.roles.cache.get(verifiedRoleId)
        ?? await guild.roles.fetch(verifiedRoleId).catch(() => null);
    if (!verifiedRole) {
        await interaction.reply({
            content: 'The configured verification role was not found on this server.',
            flags: MessageFlags.Ephemeral,
        });
        return;
    }

    if (member.roles.cache.has(verifiedRoleId)) {
        const alreadyVerifiedContainer = new ContainerBuilder()
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent('## ✅ Verifizierung'),
            )
            .addSeparatorComponents(new SeparatorBuilder())
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    `> **You** are **already verified** and have **full access** to **${guild.name}**.`,
                ),
            );

        await interaction.reply({
            components: [alreadyVerifiedContainer],
            flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2,
        });
        return;
    }

    try {
        await member.roles.add(verifiedRole);
        if (unverifiedRoleId && member.roles.cache.has(unverifiedRoleId)) {
            await member.roles.remove(unverifiedRoleId).catch(() => { });
        }

        const verifiedSuccessContainer = new ContainerBuilder()
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent('## ✅ Verifizierung'),
            )
            .addSeparatorComponents(new SeparatorBuilder())
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    `> **You** have been **successfully verified!** Enjoy **${guild.name}**.`,
                ),
            );

        await interaction.reply({
            components: [verifiedSuccessContainer],
            flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2,
        });

        await guild.members.fetch().catch(() => { });
        const newCount = getVerifiedCount(guild);
        await interaction.message?.edit({
            components: [buildVerifyPanelContainer(guild, newCount)],
            flags: MessageFlags.IsComponentsV2,
        }).catch(() => { });
    } catch (error) {
        console.error('[Verify] Error while assigning the role:', error);
        await interaction.reply({
            content: 'Your role could not be assigned. Please contact an administrator.',
            flags: MessageFlags.Ephemeral,
        });
    }
}

function setupVerify(client) {
    client.on(Events.GuildMemberAdd, async (member) => {
        if (verifyConfig.enabled === false) return;
        const unverifiedRoleId = typeof verifyConfig.unverified_role_id === 'string'
            ? verifyConfig.unverified_role_id.trim()
            : '';
        if (!unverifiedRoleId) return;

        const role = member.guild.roles.cache.get(unverifiedRoleId)
            ?? await member.guild.roles.fetch(unverifiedRoleId).catch(() => null);
        if (!role) {
            console.error(`[Verify] Unverified role ${unverifiedRoleId} not found on ${member.guild.name}.`);
            return;
        }

        await member.roles.add(role).catch((error) => {
            console.error(`[Verify] Unverified role could not be assigned to ${member.user.tag}:`, error);
        });
    });
}

module.exports = {
    handleVerifyButton,
    setupVerify,
};