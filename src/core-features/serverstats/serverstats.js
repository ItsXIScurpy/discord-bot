const fs = require('fs');
const path = require('path');
const {
    SlashCommandBuilder,
    PermissionFlagsBits,
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    SectionBuilder,
    ButtonBuilder,
    ButtonStyle,
    ChannelType,
    MessageFlags,
} = require('discord.js');

const { version: BOT_VERSION } = require('../../../package.json');
const { version: DJS_VERSION } = require('discord.js');

const UPDATE_INTERVAL_MS = 60 * 60 * 1000;
const PROJECT_ROOT = path.join(__dirname, '..', '..', '..');
const CODE_SCAN_EXCLUDE_DIRS = new Set(['node_modules', '.git', 'data', '.vscode']);
const CODE_SCAN_EXTENSIONS = new Set(['.js', '.json', '.md', '.html', '.css', '.ts']);
const TRACK_FILE = path.join(PROJECT_ROOT, 'data', 'serverstats.json');
const CODE_SCAN_EXCLUDE_FILES = new Set(['package.json', 'package-lock.json']);

function countCodeStats(dir) {
    let lines = 0;
    let files = 0;

    if (!fs.existsSync(dir)) return { lines, files };

    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (CODE_SCAN_EXCLUDE_DIRS.has(entry.name)) continue;

        const fullPath = path.join(dir, entry.name);

        if (entry.isDirectory()) {
            const sub = countCodeStats(fullPath);
            lines += sub.lines;
            files += sub.files;
        } else if (entry.isFile()) {
            if (CODE_SCAN_EXCLUDE_FILES.has(entry.name)) continue;
            if (!CODE_SCAN_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) continue;
            const content = fs.readFileSync(fullPath, 'utf8');
            lines += content.split(/\r\n|\r|\n/).length;
            files += 1;
        }
    }

    return { lines, files };
}

function buildServerStatsContainer(guild) {
    const memberCount = guild.memberCount;
    const botCount = guild.members.cache.filter(m => m.user.bot).size;
    const humanCount = memberCount - botCount;

    const textChannels = guild.channels.cache.filter(c => c.type === ChannelType.GuildText).size;
    const voiceChannels = guild.channels.cache.filter(c => c.type === ChannelType.GuildVoice).size;

    const boostCount = guild.premiumSubscriptionCount ?? 0;
    const boostTier = guild.premiumTier ?? 0;

    const codeStats = countCodeStats(PROJECT_ROOT);

    const createdTimestamp = Math.floor(guild.createdTimestamp / 1000);
    const now = Math.floor(Date.now() / 1000);

    const container = new ContainerBuilder()
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(`## **${guild.name} - Server Stats**`)
        )
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                `- **Community:**\n> **Total members:** \`${memberCount}\`\n> **Humans:** \`${humanCount}\`\n> **Bots:** \`${botCount}\``
            )
        )
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                `- **Channels:**\n> **Text channels:** \`${textChannels}\`\n> **Voice channels:** \`${voiceChannels}\``
            )
        )
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                `- **Boosts:**\n> **Active boosts:** \`${boostCount}\`\n> **Server level:** \`${boostTier}\``
            )
        )
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                `- **Bot Information:**\n> **Version:** \`v${BOT_VERSION}\`\n> **discord.js:** \`v${DJS_VERSION}\`\n> **Node.js:** \`${process.version}\`\n> **Lines of code:** \`${codeStats.lines.toLocaleString('en-US')}\` in \`${codeStats.files}\` files`
            )
        )
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                `- **Server created:**\n> <t:${createdTimestamp}:F>`
            )
        )
        .addSeparatorComponents(new SeparatorBuilder())
        .addSectionComponents(
            new SectionBuilder()
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(`-# Last updated • <t:${now}:R>`)
                )
                .setButtonAccessory(
                    new ButtonBuilder()
                        .setCustomId('serverstats_refresh')
                        .setLabel('Refresh')
                        .setStyle(ButtonStyle.Secondary)
                )
        );

    return container;
}

const trackedMessages = new Map();
let intervalStarted = false;
let refreshInProgress = false;

function loadTracked() {
    try {
        const saved = JSON.parse(fs.readFileSync(TRACK_FILE, 'utf8'));
        for (const [messageId, channelId] of Object.entries(saved)) trackedMessages.set(messageId, channelId);
    } catch { }
}

function saveTracked() {
    try {
        fs.mkdirSync(path.dirname(TRACK_FILE), { recursive: true });
        const tmp = `${TRACK_FILE}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(trackedMessages), null, 2));
        fs.renameSync(tmp, TRACK_FILE);
    } catch (err) {
        console.error('[ServerStats] Saving failed:', err.message);
    }
}

function trackMessage(message) {
    if (trackedMessages.get(message.id) === message.channelId) return;
    trackedMessages.set(message.id, message.channelId);
    saveTracked();
}

async function refreshMessage(client, messageId, channelId) {
    try {
        const channel = client.channels.cache.get(channelId) ?? await client.channels.fetch(channelId);
        const message = channel.messages.cache.get(messageId) ?? await channel.messages.fetch(messageId);

        const guild = message.guild ?? client.guilds.cache.get(channel.guildId) ?? await client.guilds.fetch(channel.guildId);

        await guild.members.fetch().catch(() => {});
        await message.edit({
            components: [buildServerStatsContainer(guild)],
            flags: MessageFlags.IsComponentsV2,
        });
    } catch (error) {
        if (error?.status === 429 || error?.retryAfter) {
            console.warn(`[ServerStats] Rate limited on ${messageId}, skipping…`);
            return;
        }
        if (error?.code === 10008 || error?.status === 404) {
            trackedMessages.delete(messageId);
            saveTracked();
            return;
        }
        console.error(`[ServerStats] Could not update message ${messageId}:`, error?.message || error);
    }
}

async function refreshAllMessages(client) {
    if (refreshInProgress) return;
    refreshInProgress = true;

    try {
    for (const [messageId, channelId] of trackedMessages) {
        await refreshMessage(client, messageId, channelId);
    }
    } finally {
        refreshInProgress = false;
    }
}

function setupServerStats(client) {
    if (intervalStarted) return;
    intervalStarted = true;
    loadTracked();

    const timer = setInterval(() => {
        refreshAllMessages(client).catch((err) =>
            console.error('[ServerStats] Error during auto update:', err)
        );
    }, UPDATE_INTERVAL_MS);
    timer.unref?.();

    console.log(`[ServerStats] Auto update active (every ${UPDATE_INTERVAL_MS / 60000} minutes)`);
}

async function handleServerStatsButton(interaction) {
    if (!interaction.isButton()) return;
    if (interaction.customId !== 'serverstats_refresh') return;

    try {
        await interaction.deferUpdate();
        await interaction.guild.members.fetch().catch(() => {});
        await interaction.message.edit({
            components: [buildServerStatsContainer(interaction.guild)],
            flags: MessageFlags.IsComponentsV2,
        });
    } catch (error) {
        if (error?.code === 10062) return;
        throw error;
    }

    trackMessage(interaction.message);
}

function isServerStatsRefreshButton(customId) {
    return customId === 'serverstats_refresh';
}

async function handleServerStatsRefreshButton(interaction) {
    return handleServerStatsButton(interaction);
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('serverstats')
        .setDescription('Posts live server statistics in this channel')
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

    async execute(interaction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        await interaction.guild.members.fetch().catch(() => {});
        const message = await interaction.channel.send({
            components: [buildServerStatsContainer(interaction.guild)],
            flags: MessageFlags.IsComponentsV2,
        });

        trackMessage(message);

        await interaction.editReply({ content: 'Server statistics were posted.' });
    },

    isServerStatsRefreshButton,
    handleServerStatsRefreshButton,
    handleServerStatsButton,
    setupServerStats,
};
