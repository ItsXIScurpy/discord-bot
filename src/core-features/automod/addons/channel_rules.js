'use strict';

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp|avif)$/i;

function isImageAttachment(att) {
    return (att.contentType ?? '').startsWith('image/') || IMAGE_EXT.test(att.name ?? '');
}

function checkRule(message, rule) {
    const mode = String(rule.mode ?? '').toLowerCase();

    if (mode === 'images_only') {
        const ok = message.attachments.size > 0 && message.attachments.every(isImageAttachment);
        return ok ? null : 'Only images are allowed in this channel';
    }

    if (mode === 'commands_only') {
        const prefix = String(rule.command_prefix ?? '').trim();
        if (prefix && (message.content ?? '').trim().startsWith(prefix)) return null;
        return 'Only bot commands are allowed in this channel';
    }
    return null;
}

function check(message, rules) {
    for (const rule of Array.isArray(rules) ? rules : []) {
        if (String(rule.channel_id ?? '').trim() !== message.channelId) continue;
        const reason = checkRule(message, rule);
        if (reason) return reason;
    }
    return null;
}

module.exports = { name: 'channel_rules', check };
