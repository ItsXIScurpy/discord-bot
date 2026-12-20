'use strict';

const {
    SlashCommandBuilder,
    PermissionFlagsBits,
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    MessageFlags,
} = require('discord.js');

const config = require('../../../config.json');

function settings() {
    return config.extras?.team_update ?? {};
}

function str(value) {
    return typeof value === 'string' ? value.trim() : '';
}

function idList(list) {
    return Array.isArray(list) ? [...new Set(list.map(id => str(String(id ?? ''))).filter(Boolean))] : [];
}

function teamRoleIds() {
    const own = idList(settings().team_role_ids);
    return own.length ? own : idList(config.extras?.teamlist?.roles);
}

function baseRoleIds() {
    return idList(settings().base_role_ids);
}

function title(key, fallback) {
    return str(settings().titles?.[key]) || fallback;
}

function reasons(key) {
    const list = Array.isArray(settings().reasons?.[key]) ? settings().reasons[key] : [];
    return list.map(r => str(String(r ?? ''))).filter(Boolean).slice(0, 25);
}

function addReason(builder, key, description) {
    const list = reasons(key);
    return builder.addStringOption(opt => {
        opt.setName('reason').setDescription(description).setRequired(true);
        if (list.length) opt.addChoices(...list.map(r => ({ name: r.slice(0, 100), value: r.slice(0, 100) })));
        else opt.setMaxLength(300);
        return opt;
    });
}

function canUse(interaction) {
    if (interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) return true;
    const allowed = idList(settings().allowed_role_ids);
    if (allowed.length) return allowed.some(id => interaction.member?.roles?.cache?.has(id));
    return interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles) === true;
}

async function replyEphemeral(interaction, content) {
    await interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

async function guard(interaction, key) {
    if (settings().enabled !== true) {
        await replyEphemeral(interaction, 'Team updates are disabled (extras.team_update.enabled in config.json).');
        return null;
    }
    if (settings().commands?.[key] === false) {
        await replyEphemeral(interaction, 'This command is currently disabled.');
        return null;
    }
    if (!canUse(interaction)) {
        await replyEphemeral(interaction, 'You do not have permission to do that.');
        return null;
    }
    return true;
}

async function fetchTarget(interaction) {
    const target = interaction.options.getUser('user');
    if (target.id === interaction.user.id) {
        await replyEphemeral(interaction, 'You cannot do that to yourself.');
        return null;
    }
    const member = await interaction.guild.members.fetch(target.id).catch(() => null);
    if (!member) {
        await replyEphemeral(interaction, 'This user is not on the server.');
        return null;
    }
    return { target, member };
}

function buildContainer(heading, lines) {
    const container = new ContainerBuilder()
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${heading}`))
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(lines.join('\n')));

    const footer = str(settings().footer);
    if (footer) {
        container
            .addSeparatorComponents(new SeparatorBuilder())
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# ${footer}`));
    }
    return container;
}

async function postUpdate(client, heading, lines, targetId) {
    const channelId = str(settings().channel_id);
    if (!channelId) return;

    try {
        const channel = await client.channels.fetch(channelId);
        await channel.send({
            components: [buildContainer(heading, lines)],
            flags: MessageFlags.IsComponentsV2,
            allowedMentions: settings().ping_member === true ? { users: [targetId] } : { parse: [] },
        });
    } catch (error) {
        console.error('[TeamUpdate] Update could not be sent:', error.message);
    }
}

function baseLines(interaction, target) {
    return [
        `**Who:** <@${target.id}>`,
        `**By:** <@${interaction.user.id}>`,
        `**When:** <t:${Math.floor(Date.now() / 1000)}:F>`,
    ];
}

const adminOnlyVisible = builder => builder.setDefaultMemberPermissions(null);

const uprankCommand = {
    data: addReason(
        adminOnlyVisible(new SlashCommandBuilder()
            .setName('team-uprank')
            .setDescription('Promotes a team member to a new role')
            .addUserOption(opt => opt.setName('user').setDescription('The member to promote').setRequired(true))
            .addRoleOption(opt => opt.setName('new_role').setDescription('The new role to add').setRequired(true))
            .addRoleOption(opt => opt.setName('old_role').setDescription('The old role to remove').setRequired(true))),
        'uprank', 'Reason for the promotion'),

    async execute(interaction) {
        if (!await guard(interaction, 'uprank')) return;
        const found = await fetchTarget(interaction);
        if (!found) return;

        const newRole = interaction.options.getRole('new_role');
        const oldRole = interaction.options.getRole('old_role');
        const text = interaction.options.getString('reason');

        const added = await found.member.roles.add(newRole).catch(() => null);
        if (!added) {
            await replyEphemeral(interaction, 'I cannot assign this role (role hierarchy or missing permission).');
            return;
        }
        await found.member.roles.remove(oldRole).catch(() => null);

        await replyEphemeral(interaction, `${found.target.tag} was promoted to ${newRole.name}.`);
        await postUpdate(interaction.client, title('uprank', 'Team Uprank'), [
            ...baseLines(interaction, found.target),
            `**New role:** <@&${newRole.id}>`,
            `**Old role:** <@&${oldRole.id}>`,
            `**Reason:** ${text}`,
        ], found.target.id);
    },
};

const joinCommand = {
    data: addReason(
        adminOnlyVisible(new SlashCommandBuilder()
            .setName('team-join')
            .setDescription('Adds a new member to the team')
            .addUserOption(opt => opt.setName('user').setDescription('The new team member').setRequired(true))
            .addRoleOption(opt => opt.setName('role').setDescription('The starting role the user receives').setRequired(true))),
        'join', 'Reason for joining'),

    async execute(interaction) {
        if (!await guard(interaction, 'join')) return;
        const found = await fetchTarget(interaction);
        if (!found) return;

        const role = interaction.options.getRole('role');
        const text = interaction.options.getString('reason');
        const rolesToAdd = [...new Set([role.id, ...baseRoleIds()])];

        const added = await found.member.roles.add(rolesToAdd).catch(() => null);
        if (!added) {
            await replyEphemeral(interaction, 'I cannot assign these role(s) (role hierarchy or missing permission).');
            return;
        }

        await replyEphemeral(interaction, `${found.target.tag} was added to the team.`);
        await postUpdate(interaction.client, title('join', 'Team Join'), [
            ...baseLines(interaction, found.target),
            `**Role:** <@&${role.id}>`,
            `**Reason:** ${text}`,
        ], found.target.id);
    },
};

const derankCommand = {
    data: addReason(
        adminOnlyVisible(new SlashCommandBuilder()
            .setName('team-derank')
            .setDescription('Demotes a team member by removing a role')
            .addUserOption(opt => opt.setName('user').setDescription('The member to demote').setRequired(true))
            .addRoleOption(opt => opt.setName('new_role').setDescription('The new role to add').setRequired(true))
            .addRoleOption(opt => opt.setName('old_role').setDescription('The old role to remove').setRequired(true))),
        'derank', 'Reason for the demotion'),

    async execute(interaction) {
        if (!await guard(interaction, 'derank')) return;
        const found = await fetchTarget(interaction);
        if (!found) return;

        const newRole = interaction.options.getRole('new_role');
        const oldRole = interaction.options.getRole('old_role');
        const text = interaction.options.getString('reason');

        const added = await found.member.roles.add(newRole).catch(() => null);
        if (!added) {
            await replyEphemeral(interaction, 'I cannot assign this role (role hierarchy or missing permission).');
            return;
        }
        await found.member.roles.remove(oldRole).catch(() => null);

        await replyEphemeral(interaction, `${found.target.tag} was demoted to ${newRole.name}.`);
        await postUpdate(interaction.client, title('derank', 'Team Downrank'), [
            ...baseLines(interaction, found.target),
            `**New role:** <@&${newRole.id}>`,
            `**Old role:** <@&${oldRole.id}>`,
            `**Reason:** ${text}`,
        ], found.target.id);
    },
};

const warnCommand = {
    data: addReason(
        adminOnlyVisible(new SlashCommandBuilder()
            .setName('team-warn')
            .setDescription('Warns a team member internally')
            .addUserOption(opt => opt.setName('user').setDescription('The member to warn').setRequired(true))),
        'warn', 'Reason for the warning')
        .addRoleOption(opt => opt.setName('role').setDescription('Role to additionally assign (optional)').setRequired(false)),

    async execute(interaction) {
        if (!await guard(interaction, 'warn')) return;
        const found = await fetchTarget(interaction);
        if (!found) return;

        const text = interaction.options.getString('reason');
        const role = interaction.options.getRole('role');
        const lines = [...baseLines(interaction, found.target), `**Reason:** ${text}`];

        if (role) {
            const added = await found.member.roles.add(role).catch(() => null);
            if (!added) {
                await replyEphemeral(interaction, 'I cannot assign this role (role hierarchy or missing permission).');
                return;
            }
            lines.push(`**Added role:** <@&${role.id}>`);
        }

        await replyEphemeral(interaction, `${found.target.tag} was warned internally.`);
        await postUpdate(interaction.client, title('warn', 'Team Warning'), lines, found.target.id);
    },
};

const warnRemoveCommand = {
    data: addReason(
        adminOnlyVisible(new SlashCommandBuilder()
            .setName('team-warn-remove')
            .setDescription('Warns a team member internally and optionally removes a role')
            .addUserOption(opt => opt.setName('user').setDescription('The member to warn').setRequired(true))),
        'warn', 'Reason for the warning')
        .addRoleOption(opt => opt.setName('role').setDescription('Role to remove (optional)').setRequired(false)),

    async execute(interaction) {
        if (!await guard(interaction, 'warn_remove')) return;
        const found = await fetchTarget(interaction);
        if (!found) return;

        const text = interaction.options.getString('reason');
        const role = interaction.options.getRole('role');
        const lines = [...baseLines(interaction, found.target), `**Reason:** ${text}`];

        if (role) {
            const removed = await found.member.roles.remove(role).catch(() => null);
            if (!removed) {
                await replyEphemeral(interaction, 'I cannot remove this role (role hierarchy or missing permission).');
                return;
            }
            lines.push(`**Removed role:** <@&${role.id}>`);
        }

        await replyEphemeral(interaction, `${found.target.tag} was warned internally.`);
        await postUpdate(interaction.client, title('warn', 'Team Warning'), lines, found.target.id);
    },
};

const kickCommand = {
    data: addReason(
        adminOnlyVisible(new SlashCommandBuilder()
            .setName('team-kick')
            .setDescription('Removes a member from the team (all team roles)')
            .addUserOption(opt => opt.setName('user').setDescription('The member to remove').setRequired(true))),
        'kick', 'Reason for the removal'),

    async execute(interaction) {
        if (!await guard(interaction, 'kick')) return;
        const found = await fetchTarget(interaction);
        if (!found) return;

        const text = interaction.options.getString('reason');
        const teamIds = teamRoleIds();
        const base = baseRoleIds();
        const ofMember = found.member.roles.cache.filter(role => teamIds.includes(role.id));
        const rolesToRemove = [...new Set([...ofMember.keys(), ...base])];

        if (!rolesToRemove.length) {
            await replyEphemeral(interaction, 'This user has no team role.');
            return;
        }

        const removed = await found.member.roles.remove(rolesToRemove).catch(() => null);
        if (!removed) {
            await replyEphemeral(interaction, 'I cannot remove these roles (role hierarchy or missing permission).');
            return;
        }

        const shown = rolesToRemove.filter(id => !base.includes(id));
        await replyEphemeral(interaction, `${found.target.tag} was removed from the team.`);
        await postUpdate(interaction.client, title('kick', 'Team Kick'), [
            ...baseLines(interaction, found.target),
            `**Role(s) removed:** ${shown.length ? shown.map(id => `<@&${id}>`).join(', ') : '—'}`,
            `**Reason:** ${text}`,
        ], found.target.id);
    },
};

module.exports = [joinCommand, uprankCommand, derankCommand, warnCommand, warnRemoveCommand, kickCommand];
