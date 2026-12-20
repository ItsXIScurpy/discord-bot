'use strict';

function check(message, rule) {
    const minLength = Number(rule.min_length) || 10;
    const maxPercent = Number(rule.max_percent) || 70;

    const letters = (message.content ?? '').replace(/<[^>]+>|https?:\/\/\S+|[^\p{L}]/gu, '');
    if (letters.length < minLength) return null;

    const upper = letters.replace(/[^\p{Lu}]/gu, '').length;
    const percent = Math.round((upper / letters.length) * 100);
    return percent > maxPercent ? `Too many capital letters (${percent}%)` : null;
}

module.exports = { name: 'caps', check };
