'use strict';

const fs = require('fs');
const path = require('path');
const {
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    MessageFlags,
    PermissionFlagsBits,
} = require('discord.js');

const WARN_FILE = path.join(__dirname, '../../../data/warns.json');

function loadWarns() {
    try {
        if (fs.existsSync(WARN_FILE)) return JSON.parse(fs.readFileSync(WARN_FILE, 'utf-8'));
    } catch { }
    return {};
}

function saveWarns(data) {
    fs.mkdirSync(path.dirname(WARN_FILE), { recursive: true });
    fs.writeFileSync(WARN_FILE, JSON.stringify(data, null, 2), 'utf-8');
}

function checkTarget(interaction, target) {
    const { guild, member, client } = interaction;
    if (!target) return 'This user is not on the server.';
    if (target.id === interaction.user.id) return 'You cannot do that to yourself.';
    if (target.id === client.user.id) return 'I cannot do that to myself.';
    if (target.id === guild.ownerId) return 'The server owner cannot be moderated.';
    if (guild.ownerId !== member.id && target.roles.highest.position >= member.roles.highest.position) {
        return 'This user has a role equal to or higher than yours.';
    }
    if (target.roles.highest.position >= guild.members.me.roles.highest.position) {
        return 'This user has a role equal to or higher than mine.';
    }
    return null;
}

function hasModPermission(interaction, key) {
    const member = interaction.member;
    if (!member) return false;
    if (member.permissions?.has(PermissionFlagsBits.Administrator)) return true;
    const config = require('../../../config.json');
    const roles = config['core-features']?.moderation?.roles?.[key];
    const allowed = new Set((Array.isArray(roles) ? roles : []).map(String).filter(Boolean));
    return member.roles.cache.some((role) => allowed.has(role.id));
}

async function denyIfNoPermission(interaction, key) {
    if (hasModPermission(interaction, key)) return false;
    await interaction.reply({ content: 'You do not have permission to do that.', flags: MessageFlags.Ephemeral });
    return true;
}

async function dmUser(user, text) {
    await user.send(text).catch(() => {});
}

async function logAction(interaction, { action, target = null, reason = null, details = null }) {
    try {
        const config = require('../../../config.json');
        const channelId = String(config['core-features']?.moderation?.log_channel_id ?? '').trim();
        if (!channelId) return;

        const guild = interaction.guild;
        const channel = guild.channels.cache.get(channelId)
            ?? await guild.channels.fetch(channelId).catch(() => null);
        if (!channel?.isTextBased() || !channel.send) {
            console.warn(`[Mod] Log channel ${channelId} not found or not a text channel.`);
            return;
        }

        const lines = [
            `**Moderator:** ${interaction.user} (\`${interaction.user.id}\`)`,
        ];
        if (target) lines.push(`**User:** ${target} (\`${target.id}\`)`);
        if (reason) lines.push(`**Reason:** ${reason}`);
        if (details) lines.push(`**Details:** ${details}`);
        lines.push(`**Channel:** ${interaction.channel}`);

        const container = new ContainerBuilder()
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${action}`))
            .addSeparatorComponents(new SeparatorBuilder())
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(lines.join('\n')))
            .addSeparatorComponents(new SeparatorBuilder())
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(`-# ${guild.name} · <t:${Math.floor(Date.now() / 1000)}:f>`),
            );

        await channel.send({ components: [container], flags: MessageFlags.IsComponentsV2 });
    } catch (err) {
        console.error('[Mod] Log could not be sent:', err);
    }
}

module.exports = { loadWarns, saveWarns, checkTarget, dmUser, logAction, hasModPermission, denyIfNoPermission };
