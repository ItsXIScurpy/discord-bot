'use strict';

function check(message, rule) {
    const max = Number(rule.max_mentions) || 5;
    const count = message.mentions.users.size
        + message.mentions.roles.size
        + (message.mentions.everyone ? 1 : 0);
    return count > max ? `Too many mentions (${count}, allowed: ${max})` : null;
}

module.exports = { name: 'mass_mentions', check };
