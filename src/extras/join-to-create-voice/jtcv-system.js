'use strict';

const fs = require('fs');
const path = require('path');
const {
    ChannelType,
    PermissionFlagsBits,
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    MessageFlags,
    Events,
} = require('discord.js');

const config = require('../../../config.json');

const DATA_FILE = path.join(__dirname, '..', '..', '..', 'data', 'jtcv.json');

const OWNER_PERMISSIONS = {
    stream: PermissionFlagsBits.Stream,
    manage_channel: PermissionFlagsBits.ManageChannels,
    manage_permissions: PermissionFlagsBits.ManageRoles,
    move_members: PermissionFlagsBits.MoveMembers,
    mute_members: PermissionFlagsBits.MuteMembers,
    deafen_members: PermissionFlagsBits.DeafenMembers,
};

const tempChannels = new Map();
const lastCreated = new Map();
const creating = new Set();

function settings() {
    return config.extras?.join_to_create_voice ?? {};
}

function isEnabled() {
    return settings().enabled === true;
}

function text(value, fallback) {
    return typeof value === 'string' && value.trim() ? value : fallback;
}

function number(value, fallback, min = 0, max = Infinity) {
    const n = Number(value);
    return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : fallback;
}

function fill(template, values) {
    return template.replace(/\{(\w+)\}/g, (match, key) => (key in values ? values[key] : match));
}

function hubs() {
    const list = Array.isArray(settings().hubs) ? settings().hubs : [];
    return list.filter(hub => hub && typeof hub.channel_id === 'string' && hub.channel_id.trim());
}

function findHub(channelId) {
    return hubs().find(hub => hub.channel_id.trim() === channelId);
}

function loadData() {
    try {
        const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
}

function saveData() {
    try {
        fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
        const tmp = `${DATA_FILE}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(tempChannels), null, 2));
        fs.renameSync(tmp, DATA_FILE);
    } catch (error) {
        console.error('[JoinToCreate] Data could not be saved:', error.message);
    }
}

function ownerAllow() {
    const configured = settings().owner_permissions ?? {};
    const allow = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak];
    for (const [key, flag] of Object.entries(OWNER_PERMISSIONS)) {
        if (configured[key] !== false) allow.push(flag);
    }
    return allow;
}

function ownerEditOverrides(grant) {
    const configured = settings().owner_permissions ?? {};
    const overrides = { ViewChannel: true, Connect: true, Speak: true };
    const names = {
        stream: 'Stream',
        manage_channel: 'ManageChannels',
        manage_permissions: 'ManageRoles',
        move_members: 'MoveMembers',
        mute_members: 'MuteMembers',
        deafen_members: 'DeafenMembers',
    };
    for (const [key, name] of Object.entries(names)) {
        if (configured[key] !== false) overrides[name] = grant ? true : null;
    }
    return overrides;
}

function getTempChannel(channelId) {
    return tempChannels.get(channelId);
}

function isOwner(channelId, userId) {
    return tempChannels.get(channelId)?.ownerId === userId;
}

async function requireOwnedTempChannel(interaction, commandName) {
    if (!isEnabled() || settings().commands?.[commandName] === false) {
        await interaction.reply({ content: 'This command is currently disabled.', flags: MessageFlags.Ephemeral });
        return null;
    }

    const data = tempChannels.get(interaction.channelId);

    if (!data) {
        await interaction.reply({
            content: 'This command only works in the chat of your private voice channel.',
            flags: MessageFlags.Ephemeral,
        });
        return null;
    }

    if (data.ownerId !== interaction.user.id) {
        await interaction.reply({
            content: 'Only the owner of the channel can use this command.',
            flags: MessageFlags.Ephemeral,
        });
        return null;
    }

    return data;
}

function sanitizeName(name) {
    const cleaned = name.replace(/[`*_~|@]/g, '').trim();
    return (cleaned || 'user').slice(0, 60);
}

async function sendWelcome(channel, member) {
    const welcome = settings().welcome_message ?? {};
    if (welcome.enabled === false) return;

    const body = fill(
        text(
            welcome.text,
            'This channel belongs to you. Use `/vc-invite`, `/vc-kick`, `/vc-ban` and `/vc-mute` to manage who is in it.\n-# These commands only work in the chat of this channel.'
        ),
        { owner: `<@${member.id}>`, user: member.displayName }
    );

    const container = new ContainerBuilder()
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${text(welcome.title, 'Your private channel')}`))
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(body));

    if (settings().delete_when_empty !== false) {
        container
            .addSeparatorComponents(new SeparatorBuilder())
            .addTextDisplayComponents(new TextDisplayBuilder().setContent('-# The channel is deleted automatically as soon as it is empty.'));
    }

    await channel.send({ components: [container], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } }).catch(() => null);
}

async function createTempChannel(member, hubChannel, hub) {
    const guild = member.guild;
    const cfg = settings();

    const template = text(hub.name, text(cfg.default_name, '🔊・{user}'));
    const name = fill(template, { user: sanitizeName(member.displayName) }).slice(0, 100);

    const categoryId = text(hub.category_id, text(cfg.category_id, ''));
    const parent = categoryId || hubChannel.parentId || undefined;

    const permissionOverwrites = [
        { id: member.id, allow: ownerAllow() },
    ];
    if (cfg.locked !== false) {
        permissionOverwrites.unshift({
            id: guild.roles.everyone.id,
            allow: [PermissionFlagsBits.ViewChannel],
            deny: [PermissionFlagsBits.Connect, PermissionFlagsBits.Speak],
        });
    }

    const options = {
        name,
        type: ChannelType.GuildVoice,
        parent,
        permissionOverwrites,
        userLimit: number(hub.user_limit, number(cfg.user_limit, 0, 0, 99), 0, 99),
        reason: `Join-to-Create: channel for ${member.user.tag}`,
    };
    const bitrate = number(hub.bitrate ?? cfg.bitrate, 0, 0, 384000);
    if (bitrate >= 8000) options.bitrate = bitrate;

    let channel;
    try {
        channel = await guild.channels.create(options);
    } catch {
        channel = await guild.channels.create({
            name,
            type: ChannelType.GuildVoice,
            parent,
            permissionOverwrites,
            reason: options.reason,
        });
    }

    tempChannels.set(channel.id, { ownerId: member.id, guildId: guild.id, hubChannelId: hubChannel.id });
    saveData();

    await member.voice.setChannel(channel).catch(err =>
        console.error('[JoinToCreate] Member could not be moved:', err.message)
    );
    await sendWelcome(channel, member);
    return channel;
}

async function sendVoiceActionDM(target, owner, actionText) {
    if (settings().dm_notifications === false) return;
    const now = Math.floor(Date.now() / 1000);

    const container = new ContainerBuilder()
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${target} - Voice channel`))
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                `**Voice channel owner:** ${owner}\n**Voice channel owner ID:** \`${owner.id}\``
            )
        )
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(actionText))
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(`<t:${now}:R>`));

    await target.send({ components: [container], flags: MessageFlags.IsComponentsV2 }).catch(() => null);
}

async function deleteIfEmpty(channel) {
    if (!channel || !tempChannels.has(channel.id)) return;
    if (settings().delete_when_empty === false) return;

    const fresh = await channel.guild.channels.fetch(channel.id).catch(() => null);
    if (!fresh) {
        tempChannels.delete(channel.id);
        saveData();
        return;
    }

    if (fresh.members.size === 0) {
        tempChannels.delete(channel.id);
        saveData();
        await fresh.delete('Join-to-Create: channel is empty').catch(err =>
            console.error('[JoinToCreate] Empty channel could not be deleted:', err.message)
        );
    }
}

async function handleVoiceStateUpdate(oldState, newState) {
    if (!isEnabled()) return;
    const member = newState.member ?? oldState.member;
    if (!member || member.user.bot) return;

    if (newState.channelId && newState.channelId !== oldState.channelId) {
        const hub = findHub(newState.channelId);
        if (hub && newState.channel) {
            const cooldown = number(settings().create_cooldown_seconds, 5, 0, 600) * 1000;
            const last = lastCreated.get(member.id) ?? 0;
            if (!creating.has(member.id) && Date.now() - last >= cooldown) {
                creating.add(member.id);
                lastCreated.set(member.id, Date.now());
                try {
                    await createTempChannel(member, newState.channel, hub);
                } catch (err) {
                    console.error('[JoinToCreate] Channel could not be created:', err.message);
                } finally {
                    creating.delete(member.id);
                }
            } else {
                await member.voice.disconnect('Join-to-Create: too many requests in a row').catch(() => null);
            }
        }
    }

    if (newState.channelId && tempChannels.has(newState.channelId)) {
        const data = tempChannels.get(newState.channelId);
        if (data.ownerId === member.id && settings().owner_loses_rights_when_leaving !== false) {
            await newState.channel.permissionOverwrites.edit(data.ownerId, ownerEditOverrides(true)).catch(() => null);
        }
    }

    if (oldState.channelId && oldState.channelId !== newState.channelId && tempChannels.has(oldState.channelId)) {
        const data = tempChannels.get(oldState.channelId);
        const oldChannel = oldState.channel;

        if (oldChannel && data.ownerId === member.id && settings().owner_loses_rights_when_leaving !== false) {
            await oldChannel.permissionOverwrites.edit(data.ownerId, ownerEditOverrides(false)).catch(() => null);
        }
        if (oldChannel) await deleteIfEmpty(oldChannel);
    }
}

async function restoreFromDisk(client) {
    const saved = loadData();
    for (const [channelId, data] of Object.entries(saved)) {
        const channel = await client.channels.fetch(channelId).catch(() => null);
        if (!channel) continue;
        tempChannels.set(channelId, data);
        if (channel.members?.size === 0) await deleteIfEmpty(channel);
    }
    saveData();
}

function setupJoinToCreate(client) {
    client.on(Events.VoiceStateUpdate, (oldState, newState) => {
        handleVoiceStateUpdate(oldState, newState).catch(err =>
            console.error('[JoinToCreate] Error:', err.message)
        );
    });

    client.once(Events.ClientReady, async () => {
        if (!isEnabled()) return;
        await restoreFromDisk(client);

        for (const hub of hubs()) {
            const channel = await client.channels.fetch(hub.channel_id.trim()).catch(() => null);
            if (!channel || channel.type !== ChannelType.GuildVoice) {
                console.warn(`[JoinToCreate] Hub channel ${hub.channel_id} was not found or is not a voice channel.`);
            }
        }
    });
}

module.exports = {
    setupJoinToCreate,
    handleVoiceStateUpdate,
    getTempChannel,
    isOwner,
    requireOwnedTempChannel,
    sendVoiceActionDM,
    settings,
    number,
};
