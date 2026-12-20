'use strict';

const { list } = require('../utils');

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function check(message, rule) {
    const words = list(rule.words);
    if (words.length === 0) return null;

    const text = (message.content ?? '').toLowerCase();
    for (const word of words) {
        const re = new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegex(word.toLowerCase())}(?=$|[^\\p{L}\\p{N}])`, 'u');
        if (re.test(text)) return 'Blocked word';
    }
    return null;
}

module.exports = { name: 'blocked_words', check };
