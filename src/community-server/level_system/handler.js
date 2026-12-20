'use strict';

const {
    Events, MessageFlags, ContainerBuilder, TextDisplayBuilder, SeparatorBuilder,
} = require('discord.js');
const u = require('./utils');

function isExempt(member) {
    if (!member) return true;
    const ignoredRoles = u.idList(u.settings().ignored_roles);
    return ignoredRoles.some(id => member.roles.cache.has(id));
}

function randomBetween(min, max) {
    const lo = Math.min(min, max);
    const hi = Math.max(min, max);
    return Math.floor(lo + Math.random() * (hi - lo + 1));
}

async function syncRewardRoles(member, level) {
    const rewards = u.roleRewards();
    if (!rewards.length) return [];
    const earned = rewards.filter(r => r.level <= level);
    const given = [];
    const removeOld = u.settings().remove_previous_rewards === true;
    const highest = earned[earned.length - 1];

    for (const reward of earned) {
        const keep = !removeOld || reward === highest;
        const has = member.roles.cache.has(reward.roleId);
        try {
            if (keep && !has) {
                await member.roles.add(reward.roleId, `Level reward (level ${reward.level})`);
                given.push(reward.roleId);
            } else if (!keep && has) {
                await member.roles.remove(reward.roleId, 'Higher level reward reached');
            }
        } catch (err) {
            console.error(`[Level] Role ${reward.roleId} could not be assigned:`, err.message);
        }
    }
    return given;
}

async function announce(member, channelFallback, level, givenRoles) {
    const s = u.settings();
    if (s.announce_level_up === false) return;

    const configured = typeof s.level_up_channel_id === 'string' ? s.level_up_channel_id.trim() : '';
    const channel = configured
        ? await member.client.channels.fetch(configured).catch(() => null)
        : channelFallback;
    if (!channel?.isTextBased?.() || !channel.send) return;

    let text = `${member} reached **level ${level}**! 🎉`;
    if (givenRoles.length) text += `\nNew reward: ${givenRoles.map(id => `<@&${id}>`).join(', ')}`;

    const container = new ContainerBuilder()
        .addTextDisplayComponents(new TextDisplayBuilder().setContent('## ⬆️ Level Up'))
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(text));

    const sent = await channel.send({
        components: [container],
        flags: MessageFlags.IsComponentsV2,
        allowedMentions: { users: [member.id], roles: [] },
    }).catch(() => null);

    const seconds = u.num(s.level_up_delete_seconds, 0);
    if (sent && seconds > 0) setTimeout(() => sent.delete().catch(() => {}), seconds * 1000);
}

async function grant(member, channel, amount, kind) {
    const result = u.addXp(member.id, amount, kind);
    if (result.after > result.before) {
        const given = await syncRewardRoles(member, result.after);
        await announce(member, channel, result.after, given);
    }
}

function setupLevelSystem(client) {
    const cooldowns = new Map();

    client.on(Events.MessageCreate, async message => {
        const s = u.settings();
        if (!s.enabled || !message.guild || message.author.bot || !message.member) return;
        if (u.idList(s.ignored_channels).includes(message.channelId)) return;
        if (isExempt(message.member)) return;

        const now = Date.now();
        const cooldown = u.num(s.message_cooldown_seconds, 60) * 1000;
        if (now - (cooldowns.get(message.author.id) ?? 0) < cooldown) return;
        cooldowns.set(message.author.id, now);

        const amount = randomBetween(u.num(s.xp_per_message_min, 15), u.num(s.xp_per_message_max, 25));
        if (amount <= 0) return;
        try {
            await grant(message.member, message.channel, amount, 'message');
        } catch (err) {
            console.error('[Level] Error in message XP:', err.message);
        }
    });

    const timer = setInterval(async () => {
        const s = u.settings();
        const perMinute = u.num(s.voice_xp_per_minute, 10);
        if (!s.enabled || perMinute <= 0) return;

        for (const guild of client.guilds.cache.values()) {
            for (const channel of guild.channels.cache.values()) {
                if (!channel.isVoiceBased() || channel.id === guild.afkChannelId) continue;
                if (u.idList(s.ignored_channels).includes(channel.id)) continue;

                const humans = channel.members.filter(m => !m.user.bot);
                if (s.voice_require_company !== false && humans.size < 2) continue;

                for (const member of humans.values()) {
                    const voice = member.voice;
                    if (s.voice_ignore_muted !== false && (voice.selfMute || voice.selfDeaf || voice.serverMute || voice.serverDeaf)) continue;
                    if (isExempt(member)) continue;
                    try {
                        await grant(member, null, perMinute, 'voice');
                    } catch (err) {
                        console.error('[Level] Error in voice XP:', err.message);
                    }
                }
            }
        }
    }, 60 * 1000);
    timer.unref?.();
}

module.exports = { setupLevelSystem, syncRewardRoles };
