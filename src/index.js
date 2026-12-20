'use strict';

const fs = require('fs');
const path = require('path');
const {
    Client,
    Collection,
    Events,
    GatewayIntentBits,
    MessageFlags,
    REST,
    Routes,
} = require('discord.js');

const CONFIG_PATH = path.join(__dirname, '..', 'config.json');

function stripComments(text) {
    let out = '';
    let inString = false;
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        const next = text[i + 1];

        if (inString) {
            out += ch;
            if (ch === '\\') {
                out += next ?? '';
                i++;
            } else if (ch === '"') {
                inString = false;
            }
            continue;
        }

        if (ch === '"') {
            inString = true;
            out += ch;
        } else if (ch === '/' && next === '/') {
            while (i < text.length && text[i] !== '\n') i++;
            out += '\n';
        } else if (ch === '/' && next === '*') {
            i += 2;
            while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++;
            i++;
        } else {
            out += ch;
        }
    }
    return out;
}

const defaultJsonLoader = require.extensions['.json'];
require.extensions['.json'] = (module, filename) => {
    if (path.resolve(filename) !== CONFIG_PATH) return defaultJsonLoader(module, filename);
    try {
        const raw = fs.readFileSync(filename, 'utf-8').replace(/^\uFEFF/, '');
        module.exports = JSON.parse(stripComments(raw));
    } catch (error) {
        console.error(`[Config] config.json is not valid JSON: ${error.message}`);
        process.exit(1);
    }
};

const config = require('../config.json');
const {
    handleTicketButton,
    handleTicketSelect,
    handleTicketRatingModal,
    handleExternalTicketDeletion,
} = require('./core-features/tickets/handler');
const { handleVerifyButton, setupVerify } = require('./core-features/verify/handler');
const { setupWelcomeLeave } = require('./community-server/welcome/handler');
const { setupAutomod } = require('./core-features/automod/handler');
const { setupAntinuke } = require('./core-features/antinuke/handler');
const { setupBotBio } = require('./core-features/bot_bio/handler');
const { setupSuggestion, handleSuggestionVote } = require('./community-server/suggestion/suggestion');
const { setupLevelSystem } = require('./community-server/level_system/handler');
const { setupStickyRoles } = require('./community-server/sticky_roles/handler');
const { setupAutoSlowmode } = require('./community-server/auto_slowmode/handler');
const { setupVoiceRoles } = require('./community-server/voice_roles/handler');
const { setupAccountAge } = require('./community-server/account_age/handler');
const { setupHoneypot } = require('./core-features/honeypot/handler');
const { setupInviteTracker, handleInviteButton } = require('./community-server/invite_tracker/handler');
const { setupServerBackup, handleBackupInteraction } = require('./extras/server_backup/handler');
const { setupTeamlist, handleTeamlistButton } = require('./extras/teamlist/teamlist');
const { setupJoinToCreate } = require('./extras/join-to-create-voice/jtcv-system');
const { setupGiveaway, handleGiveawayJoin, handleGiveawayTicketButton } = require('./extras/giveaways/commands/giveaway');
const { setupServerStats, isServerStatsRefreshButton, handleServerStatsRefreshButton } = require('./core-features/serverstats/serverstats');
const { setupStickyMessage } = require('./community-server/sticky_message/handler');

const token = (config.token ?? config.Token ?? '').trim();
const clientId = (config.clientId ?? '').trim();
const guildId = (config.guildId ?? config.GuildId ?? '').trim();

const missingConfigKeys = [
    !token && 'token',
    !clientId && 'clientId',
    !guildId && 'guildId',
].filter(Boolean);

if (missingConfigKeys.length > 0) {
    console.error(`[Config] Missing entries in config.json: ${missingConfigKeys.join(', ')}`);
    process.exit(1);
}

const commandGroups = new Map();
const commandRoots = new Map();

function commandModuleEnabled(commandName) {
    const group = commandGroups.get(commandName);
    const root = commandRoots.get(commandName);
    if (!group || !root) return true;
    return config[root]?.[group.replace(/-/g, '_')]?.enabled !== false;
}

function loadCommands() {
    const commands = new Collection();
    const roots = ['core-features', 'community-server', 'extras'].map(name => path.join(__dirname, name));

    const loadFromDir = (dir, group, root) => {
        if (!fs.existsSync(dir)) return;
        for (const file of fs.readdirSync(dir)) {
            if (!file.endsWith('.js')) continue;
            const filePath = path.join(dir, file);
            const loaded = require(filePath);
            for (const command of Array.isArray(loaded) ? loaded : [loaded]) {
                if (command?.data?.name && typeof command.execute === 'function') {
                    commands.set(command.data.name, command);
                    commandGroups.set(command.data.name, group);
                    commandRoots.set(command.data.name, root);
                }
            }
        }
    };

    for (const featuresRoot of roots) {
        if (!fs.existsSync(featuresRoot)) continue;
        for (const moduleDir of fs.readdirSync(featuresRoot, { withFileTypes: true })) {
            if (!moduleDir.isDirectory()) continue;
            const modulePath = path.join(featuresRoot, moduleDir.name);
            loadFromDir(path.join(modulePath, 'commands'), moduleDir.name, path.basename(featuresRoot));
            loadFromDir(modulePath, moduleDir.name, path.basename(featuresRoot));
        }
    }

    return commands;
}

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildModeration,
        GatewayIntentBits.GuildWebhooks,
        GatewayIntentBits.GuildVoiceStates,
        GatewayIntentBits.GuildInvites,
    ],
});

client.setMaxListeners(30);
client.commands = loadCommands();

client.on(Events.Error, (error) => console.error('[Discord] Client error:', error));
client.on(Events.ShardError, (error) => console.error('[Discord] Connection error:', error));
client.rest.on('rateLimited', (info) => {
    console.warn(`[RateLimit] ${info.method} ${info.route} – wait ${(info.timeToReset / 1000).toFixed(1)} s${info.global ? ' (global)' : ''}`);
});

async function registerSlashCommands(readyClient) {
    const rest = new REST({ version: '10' }).setToken(token);
    const payload = [...client.commands.values()].map((command) => command.data.toJSON());

    if (readyClient.user.id !== clientId) {
        console.warn(`[Config] Note: clientId (${clientId}) does not match the logged-in bot ID (${readyClient.user.id}).`);
    }
    if (!readyClient.guilds.cache.has(guildId)) {
        console.warn(`[Config] Note: The bot is not on any server with the guildId "${guildId}" (currently on ${readyClient.guilds.cache.size} server(s)).`);
    }

    await rest.put(Routes.applicationGuildCommands(clientId, guildId), { body: payload });
}

const C = { r: '\x1b[0m', b: '\x1b[1m', d: '\x1b[2m', red: '\x1b[31m', grn: '\x1b[32m', yel: '\x1b[33m', cyn: '\x1b[36m', mag: '\x1b[35m' };

function activeFeatures() {
    const names = [];
    for (const group of ['core-features', 'community-server', 'extras']) {
        for (const [name, value] of Object.entries(config[group] ?? {})) {
            if (value && typeof value === 'object' && value.enabled === true) names.push(name.replace(/_/g, ' '));
        }
    }
    return names;
}

function printBanner(readyClient, startedAt) {
    const guild = readyClient.guilds.cache.get(guildId);
    const ping = readyClient.ws.ping > 0 ? `${Math.round(readyClient.ws.ping)} ms` : '–';
    const title = [...readyClient.user.username.toUpperCase()].join(' ');
    const rule = `${C.d}${'─'.repeat(44)}${C.r}`;
    const out = ['', `  ${C.b}${C.cyn}${title}${C.r}`, `  ${rule}`];

    const info = [
        ['Bot', readyClient.user.tag],
        ['Server', guild ? `${guild.name} ${C.d}(${guild.memberCount} members)${C.r}` : `not found (${guildId})`],
        ['Ping', ping],
        ['Start', `${((Date.now() - startedAt) / 1000).toFixed(1)} s`],
    ];
    for (const [label, value] of info) out.push(`  ${C.d}${label.padEnd(9)}${C.r}${value}`);

    const groups = new Map();
    for (const [name, group] of [...commandGroups.entries()].sort()) {
        if (!client.commands.has(name)) continue;
        if (!groups.has(group)) groups.set(group, []);
        groups.get(group).push(`/${name}`);
    }
    out.push('', `  ${C.grn}✔${C.r} ${C.b}${client.commands.size} slash commands${C.r}`);
    const pad = Math.max(...[...groups.keys()].map(g => g.length));
    for (const [group, names] of groups) out.push(`    ${C.d}${group.padEnd(pad)}${C.r}  ${C.cyn}${names.join(' ')}${C.r}`);

    const features = activeFeatures();
    if (features.length) {
        out.push('', `  ${C.grn}✔${C.r} ${C.b}${features.length} ${features.length === 1 ? 'feature' : 'features'} active${C.r}`);
        out.push(`    ${C.yel}${features.join(' · ')}${C.r}`);
    }
    out.push('');
    console.log(out.join('\n'));
}

const startedAt = Date.now();
client.once(Events.ClientReady, async (readyClient) => {
    try {
        await registerSlashCommands(readyClient);
        printBanner(readyClient, startedAt);
    } catch (error) {
        if (error?.code === 50001) {
            console.error(
                '[Commands] Missing Access (50001): Check that the bot is on this server, that guildId/clientId in config.json are correct and that the bot was invited with the scopes "bot" + "applications.commands" .'
            );
        } else {
            console.error('[Commands] Error while registering slash commands:', error);
        }
    }
});

setupVerify(client);
setupWelcomeLeave(client);
setupAutomod(client);
setupAntinuke(client);
setupBotBio(client);
setupStickyMessage(client);
setupLevelSystem(client);
setupStickyRoles(client);
setupAutoSlowmode(client);
setupVoiceRoles(client);
setupAccountAge(client);
setupHoneypot(client);
setupInviteTracker(client);
setupServerBackup(client);
client.once(Events.ClientReady, () => setupGiveaway(client));
setupServerStats(client);
setupJoinToCreate(client);
setupTeamlist(client);
setupSuggestion(client);

client.on(Events.ChannelDelete, async (channel) => {
    await handleExternalTicketDeletion(channel);
});

client.on(Events.InteractionCreate, async (interaction) => {
    try {
        if (interaction.isChatInputCommand()) {
            const command = client.commands.get(interaction.commandName);
            if (!command) return;
            if (!commandModuleEnabled(interaction.commandName)) {
                await interaction.reply({ content: 'This module is currently disabled.', flags: MessageFlags.Ephemeral });
                return;
            }
            await command.execute(interaction);
            return;
        }

        if (interaction.isAutocomplete()) {
            const command = client.commands.get(interaction.commandName);
            if (command?.autocomplete && commandModuleEnabled(interaction.commandName)) {
                await command.autocomplete(interaction);
            }
            return;
        }

        if (interaction.isStringSelectMenu()) {
            if (await handleBackupInteraction(interaction)) return;
            await handleTicketSelect(interaction);
            return;
        }

        if (interaction.isButton()) {
            if (isServerStatsRefreshButton(interaction.customId)) {
                await handleServerStatsRefreshButton(interaction);
                return;
            }
            if (await handleInviteButton(interaction)) return;
            if (await handleBackupInteraction(interaction)) return;
            if (await handleTeamlistButton(interaction)) return;
            if (await handleGiveawayJoin(interaction)) return;
            if (await handleGiveawayTicketButton(interaction)) return;
            if (interaction.customId === 'verify_start') {
                await handleVerifyButton(interaction);
                return;
            }
            if (interaction.customId.startsWith('suggestion_vote:')) {
                await handleSuggestionVote(interaction);
                return;
            }
            await handleTicketButton(interaction);
            return;
        }

        if (interaction.isModalSubmit() && interaction.customId.startsWith('ticket_rating|')) {
            await handleTicketRatingModal(interaction);
        }
    } catch (error) {
        console.error('[Interaction] Error while processing:', error);
        if (interaction.isRepliable()) {
            const replyPayload = {
                content: 'An unexpected error occurred while running this.',
                flags: MessageFlags.Ephemeral,
            };
            if (interaction.replied || interaction.deferred) {
                await interaction.followUp(replyPayload).catch(() => {});
            } else {
                await interaction.reply(replyPayload).catch(() => {});
            }
        }
    }
});

client.on('error', (error) => {
    console.error('[Client] Discord client error:', error);
});

client.login(token).catch((error) => {
    console.error('[Bot] Login failed:', error.message);
    process.exit(1);
});
