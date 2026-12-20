'use strict';

function renderMarkdown(raw, guild, msg) {
    let text = escapeHtml(raw ?? '');

    const codeBlocks = [];
    text = text.replace(/```(?:[a-zA-Z]*\n)?([\s\S]*?)```/g, (_, code) => {
        codeBlocks.push(`<pre class="dc-codeblock">${code}</pre>`);
        return `\u0000CB${codeBlocks.length - 1}\u0000`;
    });
    const inlineCode = [];
    text = text.replace(/`([^`]+)`/g, (_, code) => {
        inlineCode.push(`<code class="dc-inlinecode">${code}</code>`);
        return `\u0000IC${inlineCode.length - 1}\u0000`;
    });

    text = text.replace(/&lt;@!?(\d+)&gt;/g, (_, id) => {
        const user = msg?.mentions?.users?.get(id) ?? guild?.members.cache.get(id)?.user;
        return `<span class="dc-mention">@${escapeHtml(user?.username ?? 'unknown')}</span>`;
    });
    text = text.replace(/&lt;@&amp;(\d+)&gt;/g, (_, id) => {
        const role = msg?.mentions?.roles?.get(id) ?? guild?.roles.cache.get(id);
        return `<span class="dc-mention" style="${role?.color ? `background:${role.hexColor}22;color:${role.hexColor};` : ''}">@${escapeHtml(role?.name ?? 'Role')}</span>`;
    });
    text = text.replace(/&lt;#(\d+)&gt;/g, (_, id) => {
        const ch = msg?.mentions?.channels?.get(id) ?? guild?.channels.cache.get(id);
        return `<span class="dc-mention">#${escapeHtml(ch?.name ?? 'channel')}</span>`;
    });
    text = text.replace(/&lt;a?:(\w+):(\d+)&gt;/g, (_, name, id) => {
        const ext = raw.includes(`<a:${name}:${id}>`) ? 'gif' : 'png';
        return `<img class="dc-emoji" src="https://cdn.discordapp.com/emojis/${id}.${ext}" alt=":${name}:" title=":${name}:">`;
    });

    text = text.replace(/&lt;t:(-?\d+)(?::([tTdDfFR]))?&gt;/g, (_, unix, style) => {
        return `<span class="dc-timestamp">${formatDiscordTimestamp(Number(unix), style)}</span>`;
    });

    text = text.replace(/^&gt; ?(.*)$/gm, '<span class="dc-quote">$1</span>');

    text = text.replace(/^-# ?(.*)$/gm, '<div class="dc-subtext">$1</div>');

    text = text.replace(/^### (.*)$/gm, '<div class="dc-h3">$1</div>');
    text = text.replace(/^## (.*)$/gm, '<div class="dc-h2">$1</div>');
    text = text.replace(/^# (.*)$/gm, '<div class="dc-h1">$1</div>');

    text = text.replace(/\*\*\*([^*]+)\*\*\*/g, '<b><i>$1</i></b>');
    text = text.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
    text = text.replace(/__([^_]+)__/g, '<u>$1</u>');
    text = text.replace(/~~([^~]+)~~/g, '<s>$1</s>');
    text = text.replace(/\*([^*]+)\*/g, '<i>$1</i>');
    text = text.replace(/(?<!\w)_([^_]+)_(?!\w)/g, '<i>$1</i>');

    text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" class="dc-link">$1</a>');
    text = text.replace(/(^|[^"'>])(https?:\/\/[^\s<]+)/g, '$1<a href="$2" target="_blank" class="dc-link">$2</a>');

    text = text.replace(/\n/g, '<br>');

    text = text.replace(/\u0000CB(\d+)\u0000/g, (_, i) => codeBlocks[i]);
    text = text.replace(/\u0000IC(\d+)\u0000/g, (_, i) => inlineCode[i]);

    return text;
}

function formatDiscordTimestamp(unixSeconds, style) {
    const date = new Date(unixSeconds * 1000);
    if (style === 'R') {
        const diffMs = date.getTime() - Date.now();
        const diffSec = Math.round(diffMs / 1000);
        const abs = Math.abs(diffSec);
        const units = [
            ['year', 'years', 31536000],
            ['month', 'months', 2592000],
            ['day', 'days', 86400],
            ['hour', 'hours', 3600],
            ['minute', 'minutes', 60],
            ['second', 'seconds', 1],
        ];
        for (const [singular, plural, secs] of units) {
            if (abs >= secs || secs === 1) {
                const value = Math.max(1, Math.round(abs / secs));
                const label = value === 1 ? singular : plural;
                return diffSec >= 0 ? `in ${value} ${label}` : `${value} ${label} ago`;
            }
        }
        return 'now';
    }
    if (style === 't') return date.toLocaleTimeString('en-GB', { timeZone: 'UTC', hour: '2-digit', minute: '2-digit' });
    if (style === 'T') return date.toLocaleTimeString('en-GB', { timeZone: 'UTC' });
    if (style === 'd') return date.toLocaleDateString('en-GB', { timeZone: 'UTC' });
    if (style === 'D') return date.toLocaleDateString('en-GB', { timeZone: 'UTC', day: '2-digit', month: 'long', year: 'numeric' });
    if (style === 'F') return date.toLocaleString('en-GB', { timeZone: 'UTC', weekday: 'long', day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    return date.toLocaleString('en-GB', { timeZone: 'UTC', day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function renderEmbed(embed, guild) {
    const color = typeof embed.color === 'number' ? `#${embed.color.toString(16).padStart(6, '0')}` : '#202225';

    const author = embed.author
        ? `<div class="dc-embed-author">
             ${embed.author.iconURL ? `<img src="${embed.author.iconURL}" class="dc-embed-author-icon">` : ''}
             <span>${embed.author.url ? `<a href="${embed.author.url}" target="_blank" class="dc-link">${escapeHtml(embed.author.name)}</a>` : escapeHtml(embed.author.name)}</span>
           </div>`
        : '';

    const title = embed.title
        ? `<div class="dc-embed-title">${embed.url ? `<a href="${embed.url}" target="_blank" class="dc-link">${escapeHtml(embed.title)}</a>` : escapeHtml(embed.title)}</div>`
        : '';

    const description = embed.description
        ? `<div class="dc-embed-description">${renderMarkdown(embed.description, guild)}</div>`
        : '';

    const fields = embed.fields?.length
        ? `<div class="dc-embed-fields">${embed.fields.map(f => `
            <div class="dc-embed-field ${f.inline ? 'dc-embed-field-inline' : ''}">
                <div class="dc-embed-field-name">${escapeHtml(f.name)}</div>
                <div class="dc-embed-field-value">${renderMarkdown(f.value, guild)}</div>
            </div>`).join('')}</div>`
        : '';

    const thumbnail = embed.thumbnail?.url
        ? `<img class="dc-embed-thumbnail" src="${embed.thumbnail.url}">`
        : '';

    const image = embed.image?.url
        ? `<img class="dc-embed-image" src="${embed.image.url}">`
        : '';

    const footer = embed.footer?.text
        ? `<div class="dc-embed-footer">
             ${embed.footer.iconURL ? `<img src="${embed.footer.iconURL}" class="dc-embed-footer-icon">` : ''}
             <span>${escapeHtml(embed.footer.text)}${embed.timestamp ? ` • ${new Date(embed.timestamp).toLocaleString('en-GB', { timeZone: 'UTC' })}` : ''}</span>
           </div>`
        : (embed.timestamp ? `<div class="dc-embed-footer"><span>${new Date(embed.timestamp).toLocaleString('en-GB', { timeZone: 'UTC' })}</span></div>` : '');

    return `
    <div class="dc-embed" style="border-left-color:${color}">
        <div class="dc-embed-body">
            ${author}
            ${title}
            ${description}
            ${fields}
            ${image}
            ${footer}
        </div>
        ${thumbnail}
    </div>`;
}

const BUTTON_STYLE_CLASS = {
    1: 'dc-btn-primary',
    2: 'dc-btn-secondary',
    3: 'dc-btn-success',
    4: 'dc-btn-danger',
    5: 'dc-btn-link',
};

function renderButton(btn) {
    const styleClass = BUTTON_STYLE_CLASS[btn.style] ?? 'dc-btn-secondary';
    const emoji = btn.emoji?.id
        ? `<img class="dc-emoji" src="https://cdn.discordapp.com/emojis/${btn.emoji.id}.png">`
        : (btn.emoji?.name ? `${btn.emoji.name} ` : '');
    return `<div class="dc-button ${styleClass}">${emoji}${escapeHtml(btn.label ?? '')}</div>`;
}

function renderComponent(comp, guild) {
    switch (comp.type) {
        case 1:
            return `<div class="dc-action-row">${comp.components.map(c => renderComponent(c, guild)).join('')}</div>`;
        case 2:
            return renderButton(comp);
        case 9: {
            const accessory = comp.accessory;
            let accessoryHtml = '';
            if (accessory?.type === 2) accessoryHtml = `<div class="dc-section-accessory">${renderButton(accessory)}</div>`;
            else if (accessory?.type === 11) accessoryHtml = `<img class="dc-section-thumbnail" src="${accessory.media?.url ?? ''}">`;
            return `<div class="dc-section">
                        <div class="dc-section-content">${comp.components.map(c => renderComponent(c, guild)).join('')}</div>
                        ${accessoryHtml}
                    </div>`;
        }
        case 10:
            return `<div class="dc-text-display">${renderMarkdown(comp.content, guild)}</div>`;
        case 11:
            return `<img class="dc-standalone-thumbnail" src="${comp.media?.url ?? ''}">`;
        case 12:
            return `<div class="dc-media-gallery">${comp.items.map(i => `<img class="dc-media-gallery-item" src="${i.media?.url ?? ''}">`).join('')}</div>`;
        case 13:
            return `<div class="dc-file-component">📄 ${escapeHtml(comp.file?.url?.split('/').pop() ?? 'File')}</div>`;
        case 14:
            return '<hr class="dc-separator">';
        case 17:
            return `<div class="dc-container" style="${comp.hexAccentColor ? `border-left-color:${comp.hexAccentColor}` : ''}">
                        ${comp.components.map(c => renderComponent(c, guild)).join('')}
                    </div>`;
        default:
            return '';
    }
}

async function buildTranscript(channel, { opener, ticketInfo, closedBy, closedAt, ticketId }) {
    const messages = [];
    let lastId = null;

    try {
        while (true) {
            const options = { limit: 100 };
            if (lastId) options.before = lastId;

            const batch = await channel.messages.fetch(options);
            if (batch.size === 0) break;

            messages.push(...batch.values());
            lastId = batch.last().id;

            if (batch.size < 100) break;
        }
    } catch (err) {
        if (messages.length === 0 && channel.messages?.cache?.size) {
            messages.push(...channel.messages.cache.values());
        }
    }

    messages.sort((a, b) => a.createdTimestamp - b.createdTimestamp);

    const participants = new Map();
    for (const msg of messages) {
        if (!msg.author.bot) {
            participants.set(msg.author.id, msg.author);
        }
    }

    const memberColorCache = new Map();
    for (const msg of messages) {
        if (memberColorCache.has(msg.author.id)) continue;
        const member = msg.member ?? channel.guild?.members.cache.get(msg.author.id) ?? null;
        memberColorCache.set(msg.author.id, member?.displayHexColor && member.displayHexColor !== '#000000'
            ? member.displayHexColor
            : null);
    }

    const guild = channel.guild ?? null;
    const guildIconURL = guild?.iconURL({ extension: 'png', size: 128 }) ?? '';
    const guildName = guild?.name ?? 'Ticket System';

    const allMembers = new Map(guild?.members.cache ?? []);
    if (guild) {
        const candidateIds = new Set();
        if (opener) candidateIds.add(opener.id);
        if (closedBy) candidateIds.add(closedBy.id);
        for (const user of participants.values()) candidateIds.add(user.id);
        for (const [id, overwrite] of channel.permissionOverwrites.cache) {
            if (overwrite.type === 1) candidateIds.add(id);
        }

        const missingIds = [...candidateIds].filter(id => !allMembers.has(id));
        if (missingIds.length) {
            await Promise.all(missingIds.map(async id => {
                const fetched = await guild.members.fetch(id).catch(() => null);
                if (fetched) allMembers.set(id, fetched);
            }));
        }

        for (const member of guild.members.cache.values()) {
            if (!allMembers.has(member.id)) allMembers.set(member.id, member);
        }
    }
    const resolveMember = (id) => allMembers.get(id) ?? guild?.members.cache.get(id) ?? null;

    const openerMember = opener ? resolveMember(opener.id) : null;
    const closedByMember = closedBy ? resolveMember(closedBy.id) : null;
    const openerColor = openerMember?.displayHexColor && openerMember.displayHexColor !== '#000000' ? openerMember.displayHexColor : '#fff';
    const closerColor = closedByMember?.displayHexColor && closedByMember.displayHexColor !== '#000000' ? closedByMember.displayHexColor : '#fff';

    const closedDate = new Date(closedAt).toLocaleString('en-GB', { timeZone: 'UTC' });
    const ticketLabel = ticketInfo?.label ?? '–';
    const openerName = opener ? `${opener.username}` : '–';
    const closerName = closedBy ? `${closedBy.username}` : 'Unknown';

    const ticketUsersMap = new Map();
    if (opener && !opener.bot) ticketUsersMap.set(opener.id, openerMember ?? { id: opener.id, user: opener });
    for (const member of allMembers.values()) {
        if (member.user.bot || ticketUsersMap.has(member.id)) continue;
        try {
            if (channel.permissionsFor(member)?.has('ViewChannel')) {
                ticketUsersMap.set(member.id, member);
            }
        } catch {
        }
    }
    for (const user of participants.values()) {
        if (!ticketUsersMap.has(user.id)) {
            const member = resolveMember(user.id);
            ticketUsersMap.set(user.id, member ?? { id: user.id, user });
        }
    }
    const ticketUsers = [...ticketUsersMap.values()];
    const ticketUsersHtml = ticketUsers.length
        ? ticketUsers.map(member => `
      <div class="dc-info-row">
        <div class="dc-info-value">@${escapeHtml(member.user.username)} <code>${member.id}</code></div>
      </div>`).join('')
        : `<div class="dc-info-row"><div class="dc-info-value">–</div></div>`;

    const messageRows = messages.map(msg => {
        const time = msg.createdAt.toLocaleString('en-GB', { timeZone: 'UTC' });
        const avatar = msg.author.displayAvatarURL({ extension: 'png', size: 64 });
        const color = memberColorCache.get(msg.author.id);

        const replyHtml = msg.reference && msg.mentions?.repliedUser
            ? `<div class="dc-reply">
                 <span class="dc-reply-icon">↪</span>
                 <img class="dc-reply-avatar" src="${msg.mentions.repliedUser.displayAvatarURL({ extension: 'png', size: 32 })}">
                 <span class="dc-reply-author">${escapeHtml(msg.mentions.repliedUser.username)}</span>
               </div>`
            : '';

        const content = msg.content ? `<div class="dc-content">${renderMarkdown(msg.content, guild, msg)}</div>` : '';

        const attachments = msg.attachments.size
            ? msg.attachments.map(a =>
                a.contentType?.startsWith('image/')
                    ? `<img src="${a.url}" alt="attachment" class="dc-attachment-image">`
                    : a.contentType?.startsWith('video/')
                        ? `<video src="${a.url}" controls class="dc-attachment-video"></video>`
                        : `<a href="${a.url}" target="_blank" class="dc-attachment-file">📎 ${escapeHtml(a.name ?? 'File')}</a>`
            ).join('')
            : '';

        const embeds = msg.embeds?.length ? msg.embeds.map(e => renderEmbed(e, guild)).join('') : '';

        const components = msg.components?.length
            ? `<div class="dc-components">${msg.components.map(c => renderComponent(c, guild)).join('')}</div>`
            : '';

        const reactions = msg.reactions?.cache?.size
            ? `<div class="dc-reactions">${[...msg.reactions.cache.values()].map(r => `
                <span class="dc-reaction">
                    ${r.emoji.id ? `<img class="dc-emoji" src="https://cdn.discordapp.com/emojis/${r.emoji.id}.png">` : r.emoji.name}
                    ${r.count}
                </span>`).join('')}</div>`
            : '';

        return `
        <div class="dc-message">
            <img class="dc-avatar" src="${avatar}" alt="">
            <div class="dc-body">
                <div class="dc-header">
                    <span class="dc-author" style="color:${color ?? '#fff'}">${escapeHtml(msg.author.username)}</span>
                    ${msg.author.bot ? '<span class="dc-bot-tag">BOT</span>' : ''}
                    <span class="dc-time">${time}</span>
                </div>
                ${replyHtml}
                ${content}
                ${embeds}
                ${components}
                ${attachments ? `<div class="dc-attachments">${attachments}</div>` : ''}
                ${reactions}
            </div>
        </div>`;
    }).join('\n');

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Transcript – ${escapeHtml(channel.name)}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { height: 100%; overflow: hidden; }
  body {
    background: #090909;
    color: #dbdee1; font-family: 'gg sans', 'Segoe UI', Whitney, sans-serif; font-size: 15px; display: flex; flex-direction: column;
  }

  * { scrollbar-width: thin; scrollbar-color: #777 transparent; }
  *::-webkit-scrollbar { width: 6px; height: 6px; }
  *::-webkit-scrollbar-track { background: transparent; }
  *::-webkit-scrollbar-thumb { background: #777; border-radius: 10px; }
  *::-webkit-scrollbar-thumb:hover { background: #aaa; }

  .dc-topbar { flex-shrink: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 28px 20px 22px;
    background: #050505; border-bottom: 1px solid #333; }
  .dc-topbar-icon { width: 64px; height: 64px; border-radius: 50%; border: 3px solid #2b2d31; box-shadow: 0 2px 10px rgba(0,0,0,0.4); }
  .dc-topbar-title { font-size: 22px; font-weight: 700; color: #fff; }
  .dc-topbar-sub { font-size: 12.5px; color: #949ba4; }

  .dc-layout { display: flex; align-items: flex-start; justify-content: center; gap: 24px; max-width: 1280px; width: 100%; margin: 0 auto; padding: 24px 20px; flex: 1 1 auto; min-height: 0; overflow: hidden; }

  .dc-sidebar { width: 300px; flex-shrink: 0; align-self: stretch; overflow-y: auto; }
  .dc-info-card { background: #171717; border-radius: 10px; border-left: 4px solid #aaa; padding: 18px; box-shadow: 0 2px 12px rgba(0,0,0,0.25); }
  .dc-info-card-title { font-size: 13px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.03em; color: #949ba4; margin-bottom: 14px; }
  .dc-info-row { padding: 8px 0; border-bottom: 1px solid #3f414714; }
  .dc-info-row:last-child { border-bottom: none; }
  .dc-info-label { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.02em; color: #949ba4; margin-bottom: 3px; }
  .dc-info-value { font-size: 14px; font-weight: 500; color: #f2f3f5; }
  .dc-info-value code { background: #1e1f22; border-radius: 3px; padding: 1px 5px; font-family: Consolas, monospace; font-size: 12.5px; }

  .dc-chat { flex: 1; min-width: 0; max-width: 780px; height: 100%; display: flex; flex-direction: column;
    background: #111; border: 1px solid #333; border-radius: 10px; box-shadow: 0 8px 32px rgba(0,0,0,0.4); overflow: hidden; }
  .dc-chat-header { flex-shrink: 0; padding: 14px 12px 12px; border-bottom: 1px solid #26272b; }
  .dc-chat-header-title { font-size: 16px; font-weight: 700; color: #fff; }
  .dc-chat-header-sub { font-size: 12px; color: #949ba4; margin-top: 2px; }
  .messages { flex: 1; min-height: 0; overflow-y: auto; padding: 8px 12px 20px; }

  .dc-message { display: flex; align-items: flex-start; gap: 16px; padding: 8px 8px; border-radius: 4px; }
  .dc-message:hover { background: #2b2d31; }
  .dc-avatar { width: 40px; height: 40px; border-radius: 50%; flex-shrink: 0; margin-top: 2px; }
  .dc-body { flex: 1; min-width: 0; }
  .dc-header { display: flex; align-items: baseline; gap: 8px; }
  .dc-author { font-weight: 600; font-size: 15.5px; }
  .dc-bot-tag { background: #5865f2; color: #fff; font-size: 10px; font-weight: 600; padding: 1px 5px; border-radius: 3px; line-height: 1.4; }
  .dc-time { font-size: 11.5px; color: #949ba4; }
  .dc-content { line-height: 1.45; word-break: break-word; white-space: pre-wrap; margin-top: 1px; }
  .dc-mention { color: #c9cdfb; background: #5865f224; border-radius: 3px; padding: 0 2px; font-weight: 500; }
  .dc-link { color: #00aff4; text-decoration: none; }
  .dc-link:hover { text-decoration: underline; }
  .dc-quote { display: block; border-left: 3px solid #4e5058; padding-left: 8px; color: #b5bac1; margin: 2px 0; }  .dc-subtext { font-size: 12px; color: #949ba4; margin: 2px 0; }
  .dc-timestamp { background: #2b2d3170; border-radius: 3px; padding: 0 3px; color: #dbdee1; }  .dc-h1 { font-size: 22px; font-weight: 700; color: #fff; margin: 4px 0; }
  .dc-h2 { font-size: 18px; font-weight: 700; color: #fff; margin: 4px 0; }
  .dc-h3 { font-size: 15.5px; font-weight: 700; color: #fff; margin: 4px 0; }
  .dc-inlinecode { background: #2b2d31; border: 1px solid #1e1f22; border-radius: 3px; padding: 0 3px; font-family: Consolas, monospace; font-size: 13px; }
  .dc-codeblock { background: #2b2d31; border: 1px solid #1e1f22; border-radius: 4px; padding: 8px 10px; font-family: Consolas, monospace; font-size: 13px; white-space: pre-wrap; margin: 4px 0; display: block; }
  .dc-emoji { width: 22px; height: 22px; vertical-align: middle; }

  .dc-reply { display: flex; align-items: center; gap: 6px; font-size: 12.5px; color: #949ba4; margin-bottom: 2px; padding-left: 8px; }
  .dc-reply-icon { transform: scaleX(-1); }
  .dc-reply-avatar { width: 16px; height: 16px; border-radius: 50%; }
  .dc-reply-author { font-weight: 600; color: #dbdee1; }

  .dc-attachments { margin-top: 6px; display: flex; flex-wrap: wrap; gap: 6px; }
  .dc-attachment-image { max-width: 320px; max-height: 260px; border-radius: 6px; display: block; }
  .dc-attachment-video { max-width: 360px; border-radius: 6px; display: block; }
  .dc-attachment-file { color: #00aff4; text-decoration: none; background: #2b2d31; padding: 8px 12px; border-radius: 4px; display: inline-block; }

  .dc-embed { display: flex; gap: 12px; background: #2b2d31; border-left: 4px solid #202225; border-radius: 4px; padding: 10px 12px; margin-top: 6px; max-width: 520px; }
  .dc-embed-body { flex: 1; min-width: 0; }
  .dc-embed-author { display: flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 600; margin-bottom: 4px; }
  .dc-embed-author-icon { width: 20px; height: 20px; border-radius: 50%; }
  .dc-embed-title { font-weight: 700; color: #fff; margin-bottom: 4px; }
  .dc-embed-description { font-size: 13.5px; line-height: 1.4; color: #dbdee1; }
  .dc-embed-fields { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
  .dc-embed-field { font-size: 13px; flex: 1 1 100%; }
  .dc-embed-field-inline { flex: 1 1 calc(33% - 8px); }
  .dc-embed-field-name { font-weight: 700; color: #fff; margin-bottom: 2px; }
  .dc-embed-field-value { color: #dbdee1; }
  .dc-embed-thumbnail { width: 80px; height: 80px; object-fit: cover; border-radius: 4px; flex-shrink: 0; }
  .dc-embed-image { max-width: 100%; border-radius: 4px; margin-top: 8px; display: block; }
  .dc-embed-footer { display: flex; align-items: center; gap: 6px; font-size: 11.5px; color: #949ba4; margin-top: 8px; }
  .dc-embed-footer-icon { width: 18px; height: 18px; border-radius: 50%; }

  .dc-components { margin-top: 6px; max-width: 520px; }
  .dc-container { background: #2b2d31; border-left: 4px solid #1e1f22; border-radius: 4px; padding: 10px 12px; }
  .dc-text-display { font-size: 13.5px; line-height: 1.5; }
  .dc-separator { border: none; border-top: 1px solid #3f4147; margin: 8px 0; }
  .dc-section { display: flex; align-items: center; gap: 12px; }
  .dc-section-content { flex: 1; min-width: 0; }
  .dc-section-thumbnail, .dc-standalone-thumbnail { width: 64px; height: 64px; object-fit: cover; border-radius: 4px; flex-shrink: 0; }
  .dc-media-gallery { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 4px; }
  .dc-media-gallery-item { width: 140px; height: 140px; object-fit: cover; border-radius: 4px; }
  .dc-file-component { background: #1e1f22; border-radius: 4px; padding: 6px 10px; font-size: 13px; }

  .dc-action-row { display: flex; gap: 8px; margin-top: 6px; flex-wrap: wrap; }
  .dc-button { padding: 6px 14px; border-radius: 4px; font-size: 13.5px; font-weight: 500; text-align: center; cursor: default; }
  .dc-btn-primary { background: #5865f2; color: #fff; }
  .dc-btn-secondary { background: #4e5058; color: #fff; }
  .dc-btn-success { background: #248046; color: #fff; }
  .dc-btn-danger { background: #da373c; color: #fff; }
  .dc-btn-link { background: #4e5058; color: #fff; text-decoration: underline; }

  .dc-reactions { display: flex; gap: 6px; margin-top: 6px; flex-wrap: wrap; }
  .dc-reaction { background: #2b2d3140; border: 1px solid #46484e; border-radius: 8px; padding: 2px 8px; font-size: 13px; display: flex; align-items: center; gap: 4px; }

  footer { flex-shrink: 0; text-align: center; font-size: 11px; color: #72767d; padding: 10px 24px; }

  .dc-chat-header, .dc-info-row, .dc-separator { border-color: #383838; }
  .dc-message:hover, .dc-inlinecode, .dc-codeblock, .dc-attachment-file,
  .dc-embed, .dc-container, .dc-file-component { background: #1d1d1d; }
  .dc-mention { color: #fff; background: #383838; }
  .dc-link, .dc-attachment-file { color: #f2f2f2; }
  .dc-btn-primary, .dc-btn-secondary, .dc-btn-success, .dc-btn-danger,
  .dc-btn-link, .dc-bot-tag { background: #3a3a3a; color: #fff; }
  .dc-reaction { background: #1d1d1d; border-color: #555; }

  @media (max-width: 700px) {
    html, body { height: auto; min-height: 100%; overflow: auto; }
    body { min-height: 100vh; min-height: 100dvh; overflow-x: hidden; }
    .dc-topbar { padding: 18px 14px 16px; gap: 6px; }
    .dc-topbar-icon { width: 52px; height: 52px; }
    .dc-topbar-title { font-size: 19px; }
    .dc-layout { flex-direction: column; align-items: stretch; gap: 12px; padding: 12px; overflow: visible; }
    .dc-sidebar { width: 100%; overflow: visible; }
    .dc-info-card { padding: 14px; }
    .dc-chat { width: 100%; max-width: none; height: auto; min-height: 0; overflow: visible; }
    .dc-chat-header { padding: 12px; }
    .messages { flex: initial; min-height: 0; overflow: visible; padding: 8px 6px 14px; }
    .dc-message { gap: 10px; padding: 8px 6px; }
    .dc-avatar { width: 34px; height: 34px; }
    .dc-header { flex-wrap: wrap; gap: 4px 7px; }
    .dc-author { overflow-wrap: anywhere; }
    .dc-time { font-size: 11px; }
    .dc-content, .dc-embed, .dc-components { max-width: 100%; overflow-wrap: anywhere; }
    .dc-embed { flex-wrap: wrap; }
    .dc-embed-thumbnail { width: 56px; height: 56px; }
    .dc-embed-field-inline { flex-basis: 100%; }
    .dc-attachment-image, .dc-attachment-video, .dc-embed-image { max-width: 100%; height: auto; }
    .dc-section { align-items: flex-start; }
    .dc-section-thumbnail, .dc-standalone-thumbnail { width: 48px; height: 48px; }
    .dc-media-gallery-item { width: min(140px, 100%); height: auto; aspect-ratio: 1; }
    footer { padding: 12px; }
  }
</style>
</head>
<body>
<div class="dc-topbar">
  ${guildIconURL ? `<img class="dc-topbar-icon" src="${guildIconURL}">` : ''}
  <div class="dc-topbar-title">${escapeHtml(guildName)}</div>
  <div class="dc-topbar-sub">Ticket Transcript</div>
</div>
<div class="dc-layout">
  <aside class="dc-sidebar">
    <div class="dc-info-card">
      <div class="dc-info-card-title">Ticket Information</div>
      <div class="dc-info-row">
        <div class="dc-info-label">Closed by</div>
        <div class="dc-info-value" style="color:${closerColor}">${escapeHtml(closerName)}</div>
      </div>
      <div class="dc-info-row">
        <div class="dc-info-label">Ticket owner</div>
        <div class="dc-info-value" style="color:${openerColor}">${escapeHtml(openerName)}</div>
      </div>
      <div class="dc-info-row">
        <div class="dc-info-label">Ticket name</div>
        <div class="dc-info-value"><code>${escapeHtml(channel.name)}</code></div>
      </div>
      <div class="dc-info-row">
        <div class="dc-info-label">Category</div>
        <div class="dc-info-value"><code>${escapeHtml(ticketLabel)}</code></div>
      </div>
      <div class="dc-info-row">
        <div class="dc-info-label">Ticket ID</div>
        <div class="dc-info-value"><code>${escapeHtml(ticketId ?? '–')}</code></div>
      </div>
      <div class="dc-info-row">
        <div class="dc-info-label">Closed at</div>
        <div class="dc-info-value">${closedDate}</div>
      </div>
      <div class="dc-info-row">
        <div class="dc-info-label">Messages</div>
        <div class="dc-info-value">${messages.length}</div>
      </div>
    </div>
    <div class="dc-info-card" style="margin-top:16px">
      <div class="dc-info-card-title">Ticket users</div>
      ${ticketUsersHtml}
    </div>
  </aside>
  <main class="dc-chat">
    <div class="dc-chat-header">
      <div class="dc-chat-header-title">#${escapeHtml(channel.name)}</div>
      <div class="dc-chat-header-sub">Start of the ticket</div>
    </div>
    <div class="messages">
${messageRows}
    </div>
  </main>
</div>
<footer>Generated at ${new Date().toLocaleString('en-GB', { timeZone: 'UTC' })}</footer>
</body>
</html>`;

    return { html, participants, messageCount: messages.length, fileCount: messages.reduce((sum, msg) => sum + msg.attachments.size, 0) };
}

module.exports = { buildTranscript };