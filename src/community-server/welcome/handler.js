'use strict';

const { Events, MessageFlags } = require('discord.js');
const config = require('../../../config.json');
const welcomeCfg = config['community-server']?.welcome ?? config.welcome ?? {};
const { buildWelcomeContainer } = require('./welcome');
const { buildLeaveContainer } = require('./leave');
const { isTooYoung } = require('../account_age/handler');

async function sendToConfiguredChannel(guild, channelId, container, label) {
    const cleanId = typeof channelId === 'string' ? channelId.trim() : '';
    if (!cleanId || !guild) return;

    const channel = guild.channels.cache.get(cleanId)
        ?? await guild.channels.fetch(cleanId).catch(() => null);
    if (!channel?.isTextBased() || channel.isDMBased() || !channel.send) {
        console.warn(`[${label}] Channel ${cleanId} was not found or is not a text channel.`);
        return;
    }

    await channel.send({
        components: [container],
        flags: MessageFlags.IsComponentsV2,
    }).catch((error) => {
        console.error(`[${label}] Message could not be sent:`, error);
    });
}

function setupWelcomeLeave(client) {
    client.on(Events.GuildMemberAdd, async (member) => {
        if (welcomeCfg.enabled === false) return;
        if (isTooYoung(member.user)) return;
        const container = buildWelcomeContainer(member.guild, member.user, member);
        await sendToConfiguredChannel(
            member.guild,
            welcomeCfg?.welcome_channel_id,
            container,
            'Welcome',
        );
    });

    client.on(Events.GuildMemberRemove, async (member) => {
        if (welcomeCfg.enabled === false) return;
        if (isTooYoung(member.user)) return;
        const leaveChannelId = welcomeCfg?.leave_channel_id || welcomeCfg?.welcome_channel_id;
        const container = buildLeaveContainer(member.guild, member.user, member);
        await sendToConfiguredChannel(
            member.guild,
            leaveChannelId,
            container,
            'Leave',
        );
    });
}

module.exports = { setupWelcomeLeave };