'use strict';

const { list } = require('../utils');

const LINK_REGEX = /(?:https?:\/\/|www\.)[^\s<>]+/gi;
const INVITE_REGEX = /(?:discord\.gg|discord(?:app)?\.com\/invite|dsc\.gg)\/[a-z0-9-]+/i;

function check(message, rule) {
    const content = message.content ?? '';

    if (INVITE_REGEX.test(content) && rule.block_invites !== false) {
        return 'Discord invites are not allowed here';
    }

    const allowed = list(rule.allow_domains).map((d) => d.toLowerCase());
    for (const raw of content.match(LINK_REGEX) ?? []) {
        let host;
        try {
            host = new URL(raw.startsWith('www.') ? `https://${raw}` : raw).hostname.toLowerCase();
        } catch {
            continue;
        }
        host = host.replace(/^www\./, '');
        const ok = allowed.some((d) => host === d || host.endsWith(`.${d}`));
        if (!ok) return 'Links are not allowed here';
    }
    return null;
}

module.exports = { name: 'blocked_links', check };
