'use strict';

function inspect(message, rule = {}) {
    if (!message.mentions) return null;

    const users = [...message.mentions.users.values()].filter((user) => {
        if (rule.ignore_self_mentions !== false && user.id === message.author?.id) return false;
        if (rule.ignore_bot_mentions === true && user.bot) return false;
        return true;
    });
    const roles = [...message.mentions.roles.values()];
    const everyone = Boolean(message.mentions.everyone);

    if (!users.length && !roles.length && !everyone) return null;
    return { users, roles, everyone };
}

module.exports = { name: 'ghost_ping', inspect };
