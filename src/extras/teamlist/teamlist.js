'use strict';

const fs = require('fs');
const path = require('path');
const {
    SlashCommandBuilder,
    PermissionFlagsBits,
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    MediaGalleryBuilder,
    MediaGalleryItemBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    MessageFlags,
    Events,
} = require('discord.js');

const config = require('../../../config.json');

const DATA_FILE = path.join(__dirname, '..', '..', '..', 'data', 'teamlist.json');
const MAX_ROLES = 16;
const TEXT_BUDGET = 3600;
const NO_PINGS = { parse: [] };

const trackedMessages = new Map();
const lastRefresh = new Map();
let memberFetchPromise = null;
let timer = null;

function settings() {
    return config.extras?.teamlist ?? {};
}

function isEnabled() {
    return settings().enabled === true;
}

function str(value) {
    return typeof value === 'string' ? value.trim() : '';
}

function roleIds() {
    const list = Array.isArray(settings().roles) ? settings().roles : [];
    return [...new Set(list.map(id => str(String(id ?? ''))).filter(Boolean))].slice(0, MAX_ROLES);
}

function loadTracked() {
    try {
        const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
        for (const [messageId, channelId] of Object.entries(parsed ?? {})) trackedMessages.set(messageId, channelId);
    } catch { }
}

function saveTracked() {
    try {
        fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
        const tmp = `${DATA_FILE}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(trackedMessages), null, 2));
        fs.renameSync(tmp, DATA_FILE);
    } catch (error) {
        console.error('[Teamlist] Data could not be saved:', error.message);
    }
}

function track(message) {
    trackedMessages.set(message.id, message.channelId);
    saveTracked();
}

function untrack(messageId) {
    if (trackedMessages.delete(messageId)) saveTracked();
}

async function ensureMembersFetched(guild) {
    if (guild.members.cache.size >= guild.memberCount) return;
    if (!memberFetchPromise) {
        memberFetchPromise = guild.members.fetch()
            .catch(() => { })
            .finally(() => { memberFetchPromise = null; });
    }
    await memberFetchPromise;
}

function memberLine(member, showIds) {
    return showIds ? `> <@${member.id}> | \`${member.id}\`` : `> <@${member.id}>`;
}

function buildSections(guild) {
    const cfg = settings();
    const showIds = cfg.show_ids !== false;
    const showEmpty = cfg.show_empty_roles !== false;
    const uniqueMembers = cfg.list_member_only_once === true;
    const maxPerRole = Math.max(0, Math.floor(Number(cfg.max_members_per_role) || 0));
    const seen = new Set();
    const sections = [];

    for (const roleId of roleIds()) {
        const role = guild.roles.cache.get(roleId);
        if (!role) continue;

        let members = [...guild.members.cache.filter(member => member.roles.cache.has(roleId)).values()];
        if (uniqueMembers) {
            members = members.filter(member => !seen.has(member.id));
            members.forEach(member => seen.add(member.id));
        }
        if (!members.length && !showEmpty) continue;

        sections.push({ roleId, members });
    }

    const render = (limit, ids) => sections.map(({ roleId, members }) => {
        const shown = limit > 0 ? members.slice(0, limit) : members;
        const lines = shown.map(member => memberLine(member, ids));
        if (members.length > shown.length) lines.push(`> *… and ${members.length - shown.length} more*`);
        if (!lines.length) lines.push('> *No members*');
        return `- <@&${roleId}> (${members.length})\n${lines.join('\n')}`;
    });

    let texts = render(maxPerRole, showIds);
    const total = list => list.reduce((sum, t) => sum + t.length, 0);
    if (total(texts) > TEXT_BUDGET && showIds) texts = render(maxPerRole, false);
    for (let limit = maxPerRole || 50; total(texts) > TEXT_BUDGET && limit > 1; limit = Math.floor(limit / 2)) {
        texts = render(limit, false);
    }
    return texts;
}

async function buildTeamlistContainer(guild) {
    await ensureMembersFetched(guild);
    const cfg = settings();
    const container = new ContainerBuilder();

    const image = str(cfg.image_url);
    if (image) {
        container.addMediaGalleryComponents(
            new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(image))
        );
        container.addSeparatorComponents(new SeparatorBuilder());
    }

    const title = str(cfg.title);
    if (title) {
        container.addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${title}`));
        container.addSeparatorComponents(new SeparatorBuilder());
    }

    for (const text of buildSections(guild)) {
        container.addTextDisplayComponents(new TextDisplayBuilder().setContent(text));
        container.addSeparatorComponents(new SeparatorBuilder());
    }

    if (cfg.refresh_button !== false) {
        container.addActionRowComponents(
            new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId('teamlist_refresh')
                    .setLabel(str(cfg.refresh_label) || 'Refresh')
                    .setStyle(ButtonStyle.Secondary)
            )
        );
    }

    return container;
}

async function payload(guild) {
    return {
        components: [await buildTeamlistContainer(guild)],
        flags: MessageFlags.IsComponentsV2,
        allowedMentions: NO_PINGS,
    };
}

async function refreshMessage(client, messageId, channelId) {
    try {
        const channel = await client.channels.fetch(channelId);
        const message = await channel.messages.fetch(messageId);
        await message.edit(await payload(message.guild));
    } catch (error) {
        if (error?.code === 10008 || error?.code === 10003 || error?.code === 50001) untrack(messageId);
    }
}

async function refreshAllMessages(client) {
    if (!isEnabled()) return;
    for (const [messageId, channelId] of [...trackedMessages]) {
        await refreshMessage(client, messageId, channelId);
    }
}

async function ensureConfiguredMessage(client) {
    const channelId = str(settings().channel_id);
    if (!channelId) return;

    const channel = await client.channels.fetch(channelId).catch(() => null);
    if (!channel?.isTextBased?.() || !channel.guild) {
        console.warn(`[Teamlist] Channel ${channelId} was not found or is not a text channel.`);
        return;
    }

    for (const [messageId, trackedChannel] of trackedMessages) {
        if (trackedChannel !== channelId) continue;
        const existing = await channel.messages.fetch(messageId).catch(() => null);
        if (existing) {
            await existing.edit(await payload(channel.guild)).catch(() => { });
            return;
        }
        untrack(messageId);
    }

    try {
        const message = await channel.send(await payload(channel.guild));
        track(message);
    } catch (error) {
        console.error(`[Teamlist] Team list could not be posted in ${channelId}:`, error.message);
    }
}

function setupTeamlist(client) {
    loadTracked();

    client.on(Events.GuildMemberUpdate, (oldMember, newMember) => {
        if (!isEnabled() || !trackedMessages.size) return;
        const watched = new Set(roleIds());
        const before = new Set(oldMember.roles.cache.keys());
        const after = new Set(newMember.roles.cache.keys());
        const changed = [...before, ...after].some(id => watched.has(id) && before.has(id) !== after.has(id));
        if (changed) refreshAllMessages(client).catch(() => { });
    });

    client.once(Events.ClientReady, async () => {
        if (!isEnabled()) return;
        await ensureConfiguredMessage(client);

        const minutes = Math.max(1, Number(settings().update_interval_minutes) || 60);
        timer = setInterval(() => refreshAllMessages(client).catch(() => { }), minutes * 60 * 1000);
        timer.unref?.();
    });
}

async function handleTeamlistButton(interaction) {
    if (!interaction.isButton() || interaction.customId !== 'teamlist_refresh') return false;
    if (!isEnabled()) {
        await interaction.reply({ content: 'The team list is currently disabled.', flags: MessageFlags.Ephemeral }).catch(() => { });
        return true;
    }

    const wait = Math.max(0, Number(settings().refresh_cooldown_seconds) || 10) * 1000;
    const last = lastRefresh.get(interaction.message.id) ?? 0;
    if (Date.now() - last < wait) {
        await interaction.deferUpdate().catch(() => { });
        return true;
    }
    lastRefresh.set(interaction.message.id, Date.now());

    await interaction.update(await payload(interaction.guild));
    if (!trackedMessages.has(interaction.message.id)) track(interaction.message);
    return true;
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('teamlist')
        .setDescription('Posts the team list in this channel')
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

    async execute(interaction) {
        if (!isEnabled()) {
            await interaction.reply({
                content: 'The team list is disabled (extras.teamlist.enabled in config.json).',
                flags: MessageFlags.Ephemeral,
            });
            return;
        }
        if (!roleIds().length) {
            await interaction.reply({
                content: 'No roles have been entered under extras.teamlist.roles in config.json yet.',
                flags: MessageFlags.Ephemeral,
            });
            return;
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const message = await interaction.channel.send(await payload(interaction.guild));
        track(message);
        await interaction.editReply({ content: 'Team list was posted.' });
    },

    setupTeamlist,
    handleTeamlistButton,
};
