'use strict';

const {
    Events, MessageFlags, ContainerBuilder, TextDisplayBuilder, SeparatorBuilder,
} = require('discord.js');
const config = require('../../../config.json');

const DAY_MS = 24 * 60 * 60 * 1000;

function settings() {
    return config['community-server']?.account_age ?? {};
}

function minAgeMs() {
    const days = Number(settings().min_age_days);
    return (Number.isFinite(days) && days > 0 ? days : 7) * DAY_MS;
}

function whitelist() {
    const list = Array.isArray(settings().whitelist_users) ? settings().whitelist_users : [];
    return new Set(list.filter(v => typeof v === 'string' && v.trim()).map(v => v.trim()));
}

function isTooYoung(user) {
    if (!settings().enabled || !user || user.bot) return false;
    if (whitelist().has(user.id)) return false;
    return Date.now() - user.createdTimestamp < minAgeMs();
}

function formatAge(ms) {
    const days = Math.floor(ms / DAY_MS);
    if (days >= 1) return `${days} day${days === 1 ? '' : 's'}`;
    const hours = Math.floor(ms / (60 * 60 * 1000));
    return `${hours} hour${hours === 1 ? '' : 's'}`;
}

function replaceText(text, member, age) {
    return text
        .replaceAll('{server}', member.guild.name)
        .replaceAll('{min_days}', String(settings().min_age_days ?? 7))
        .replaceAll('{age}', age);
}

async function sendLog(client, member, action, age, result) {
    const id = typeof settings().log_channel_id === 'string' ? settings().log_channel_id.trim() : '';
    if (!id) return;
    const channel = await client.channels.fetch(id).catch(() => null);
    if (!channel?.isTextBased?.() || !channel.send) return;

    const label = action === 'ban' ? 'banned' : 'kicked';
    const container = new ContainerBuilder()
        .addTextDisplayComponents(new TextDisplayBuilder().setContent('## 🕒 Account Age'))
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(
            `**User:** ${member.user.tag} (\`${member.id}\`)\n` +
            `**Account created:** <t:${Math.floor(member.user.createdTimestamp / 1000)}:R> (${age} old)\n` +
            `**Minimum age:** ${settings().min_age_days ?? 7} days\n` +
            `**Result:** ${result === 'ok' ? `automatically ${label}` : `could not be ${label} (${result})`}`,
        ));
    await channel.send({ components: [container], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } }).catch(() => {});
}

function setupAccountAge(client) {
    client.on(Events.GuildMemberAdd, async member => {
        if (!isTooYoung(member.user)) return;

        const s = settings();
        const action = s.action === 'ban' ? 'ban' : 'kick';
        const age = formatAge(Date.now() - member.user.createdTimestamp);
        const reason = `Account age: account is only ${age} old (minimum: ${s.min_age_days ?? 7} days)`;

        if (s.notify_user !== false) {
            const template = typeof s.dm_message === 'string' && s.dm_message.trim()
                ? s.dm_message
                : 'Your Discord account is too new for **{server}** (at least {min_days} days required, yours is {age} old). Please try again later.';
            await member.send(replaceText(template, member, age)).catch(() => {});
        }

        let result = 'ok';
        try {
            if (action === 'ban') {
                if (!member.bannable) throw new Error('missing permissions or role too high');
                await member.ban({ reason });
            } else {
                if (!member.kickable) throw new Error('missing permissions or role too high');
                await member.kick(reason);
            }
            console.log(`[AccountAge] ${member.user.tag}: ${action === 'ban' ? 'banned' : 'kicked'} (${age} old).`);
        } catch (err) {
            result = err.message;
            console.error(`[AccountAge] ${member.user.tag} could not be removed:`, err.message);
        }
        await sendLog(client, member, action, age, result);
    });
}

module.exports = { setupAccountAge, isTooYoung };
