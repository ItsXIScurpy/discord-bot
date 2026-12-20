# Discord Bot

A modular, all-in-one Discord bot built with [discord.js](https://discord.js.org) v14. It covers tickets, moderation, AutoMod, raid protection, levels, giveaways, backups and more. Every module is configured in one file (`config.json`) and can be switched on or off individually, so you only run what you need.

- [Quick start](#quick-start)
- [How it works](#how-it-works)
- [Configuration basics](#configuration-basics)
- [Modules](#modules)
  - [Core](#core-modules): [Tickets](#tickets) · [Verification](#verification) · [Moderation](#moderation) · [AutoMod](#automod) · [AntiNuke](#antinuke) · [Honeypot](#honeypot) · [Bot bio](#bot-bio) · [Server stats](#server-stats)
  - [Community](#community-modules): [Welcome / Leave](#welcome--leave) · [Sticky messages](#sticky-messages) · [Suggestions](#suggestions) · [Level system](#level-system) · [Sticky roles](#sticky-roles) · [Auto slowmode](#auto-slowmode) · [Voice roles](#voice-roles) · [Account age](#account-age) · [Invite tracker](#invite-tracker)
  - [Extras](#extra-modules): [Server backups](#server-backups) · [Giveaways](#giveaways) · [Join to Create Voice](#join-to-create-voice) · [Team list](#team-list) · [Team updates](#team-updates)
- [All slash commands](#all-slash-commands)
- [Data files](#data-files)
- [Project structure](#project-structure)
- [Adding your own module or command](#adding-your-own-module-or-command)
- [Troubleshooting](#troubleshooting)
- [License](#license)

---

## Quick start

**Requirements**

- Node.js 18 or newer
- A Discord application with a bot user ([Developer Portal](https://discord.com/developers/applications))

**1. Create the bot**

1. In the Developer Portal create an application and add a **Bot**.
2. Under *Bot → Privileged Gateway Intents* enable **Server Members Intent** and **Message Content Intent**. Without them the bot cannot start or cannot read messages.
3. Copy the **bot token** (*Bot → Reset Token*) and the **Application ID** (*General Information*).
4. Invite the bot with the scopes `bot` and `applications.commands` (*OAuth2 → URL Generator*). The simplest choice for the permissions is **Administrator**. If you prefer least privilege, see [Permissions](#permissions-the-bot-needs).
5. Make sure the bot's role is **above** every role it should manage (verification, level rewards, quarantine, voice roles, ...). Discord does not let a bot manage roles higher than its own.

**2. Install and configure**

```bash
git clone https://github.com/ItsXIScurpy/discord-bot.git
cd discord-bot
npm install
cp config.example.json config.json      # Windows: copy config.example.json config.json
```

Open `config.json` and fill in:

| Key | Meaning |
| --- | --- |
| `token` | Bot token |
| `clientId` | Application ID of the bot |
| `guildId` | ID of your server (enable *Developer Mode* in Discord, then right-click the server → *Copy Server ID*) |

> **Tip: edit `config.json` with [Visual Studio Code](https://code.visualstudio.com).** The config contains `//` comments, which are not valid in strict JSON, so many editors mark the whole file red. This repo ships a `.vscode/settings.json` that tells VS Code to treat `config.json` as "JSON with Comments", so the file shows no errors there. If you use another editor, set the file type of `config.json` to JSONC manually.

Then set `"enabled": true` for every module you want and fill in its channel and role IDs. Every option has a comment in the file.

**3. Run**

```bash
npm start
```

On startup the bot logs in, registers its slash commands for your server and prints a banner with the bot name, ping, number of commands and the list of active features. If the config is invalid or a required value is missing, it prints the reason and exits.

> `config.json` contains your bot token and is excluded from git (see `.gitignore`). Never commit or share it. If the token ever leaks, reset it immediately in the Developer Portal.

---

## How it works

- `index.js` starts `src/index.js`.
- `src/index.js` reads `config.json` (with `//` comments allowed), creates the Discord client with the needed intents, loads every slash command, registers them for your guild, and wires up the event handlers of all modules.
- Each module checks its own `enabled` flag. A disabled module does nothing, and its slash commands answer with "This module is currently disabled."
- Slash commands are **guild commands**: they are registered for the server in `guildId` on every start, so changes appear immediately.
- Runtime state (levels, tickets, invites, backups, ...) is stored as JSON files in `data/`, which is created automatically.
- The bot is designed for **one server** (`guildId`).

### Gateway intents used

`Guilds`, `GuildMembers`, `GuildMessages`, `MessageContent`, `GuildModeration`, `GuildWebhooks`, `GuildVoiceStates`, `GuildInvites`.

### Permissions the bot needs

Administrator covers everything. For least privilege, grant what your enabled modules use:

| Permission | Used by |
| --- | --- |
| Manage Roles | verification, level rewards, sticky roles, voice roles, AntiNuke quarantine, team updates, backups |
| Manage Channels | tickets, auto slowmode, join-to-create voice, AntiNuke restore, backups |
| Manage Messages | sticky messages, suggestions, AutoMod, `/clear`, honeypot cleanup |
| Kick Members / Ban Members | moderation, account age, honeypot, AntiNuke |
| Moderate Members | `/mute`, spam timeout, honeypot timeout, quarantine timeout |
| Manage Server | invite tracker (reads invites) |
| View Audit Log | AntiNuke (finds who did a dangerous action), ticket transcripts of manually deleted channels |
| Manage Webhooks | AntiNuke (reverting webhooks) |
| Manage Emojis and Stickers | server backups (emoji restore) |
| Move Members, Mute Members, Deafen Members, Connect | join-to-create voice |
| Create Instant Invite | `/vc-invite` |
| Send Messages, Embed Links, Read Message History, View Channel | everything |

---

## Configuration basics

`config.json` is JSON with `//` comments (editors such as VS Code should treat it as "JSON with Comments"; this repo's `.vscode/settings.json` already does). Structure:

```
token, clientId, guildId
community-server   { welcome, sticky_message, suggestion, level_system, sticky_roles,
                     auto_slowmode, voice_roles, account_age, invite_tracker }
extras             { server_backup, giveaways, join_to_create_voice, teamlist, team_update }
core-features      { verify, moderation, automod, honeypot, bot_bio, antinuke, tickets }
```

General rules that apply everywhere:

- **IDs are strings**, e.g. `"123456789012345678"`. Copy them with Developer Mode enabled (right-click → *Copy ID*).
- **Empty string = off / default.** Most channel IDs are optional; the comment says what happens when empty.
- **Lists** (`[]`) take several IDs: `["111...", "222..."]`.
- **Restart the bot** after changing the config. Config values are read at startup (a few modules re-read some values live, but a restart is always safe).
- `config.example.json` is the documented template. Compare it with your `config.json` after updating the bot to see new options.

---

## Modules

### Core modules

#### Tickets
Support ticket system with a category panel.

- `/ticket-panel` posts the panel (a select menu with the categories **General**, **Giveaway**, **Purchase**, **Partnership**) into `ticket_send_channel` (or the current channel if empty).
- Choosing a category creates a private channel named `<type>-<username>`, visible only to the creator and the category's `support_roles`. Each user may have **one open ticket** at a time.
- Inside a ticket: **Close** archives it (moves it to `ticket_closed_category`, removes the opener's access) and offers **Reopen** / **Delete**. **Delete** counts down 3 seconds, builds a transcript, then deletes the channel.
- **Transcripts** are generated as a styled HTML file, uploaded to `ticket_transcript_channel` and sent to the ticket creator by DM, together with a **Rate** button. `/ticket-log <id>` re-sends a stored transcript.
- **Ratings** (1 to 5 stars + optional feedback) are posted into `ticket_rating_channel`.
- If a ticket channel is deleted manually, the bot still creates the transcript (using the audit log to find who deleted it).
- Commands usable inside tickets by administrators and the type's `support_roles`: `/ticket-add`, `/ticket-remove`, `/ticket-rename`, `/ticket-close`.

Config (`core-features.tickets`): `enabled`, `ticket_send_channel`, `ticket_closed_category`, `ticket_transcript_channel`, `ticket_rating_channel`, `panel_image_url`, `panel_thumbnail_url`, `rating_image_url`, and per type (`general`, `giveaway`, `purchase`, `partnership`) a `category_id` and `support_roles`. When `enabled` is `false` no new tickets can be opened, existing ones can still be closed.

#### Verification
A rules panel with a **Verify** button.

- `/verify` posts the panel (to `rules_send_channel` or the current channel). It shows your rules, a **Verify** button and a live counter of verified members.
- Clicking **Verify** gives the member `verified_role_id` and removes `unverified_role_id`.
- New members automatically get `unverified_role_id` when they join.
- `count_role_id` selects which role the counter counts (default: the verified role).
- The rules are configurable with `rules` (a list of `{ "title": "...", "body": "..." }`). Empty = three generic default rules.

#### Moderation
Standard moderation commands with an optional log channel (`log_channel_id`).

| Command | What it does | Who can use it |
| --- | --- | --- |
| `/warn user reason` | Warns a user (stored, DM sent) | Administrators and `roles.warn` |
| `/warnings user [remove]` | Lists warnings, or deletes warning number N | `roles.warn` |
| `/mute user duration [reason]` | Timeout (1 min up to 28 days) | `roles.mute` |
| `/unmute user` | Lifts a timeout | `roles.mute` |
| `/kick user [reason]` | Kicks a user | `roles.kick` |
| `/ban user [reason] [delete_days]` | Bans a user, optionally deleting 0-7 days of messages | `roles.ban` |
| `/unban user [reason]` | Unbans (autocomplete from the ban list) | `roles.ban` |
| `/clear amount [user]` | Deletes 1-100 recent messages, optionally only from one user | `roles.clear` |

Administrators can always use everything. The bot checks role hierarchy (you cannot moderate the owner, yourself, the bot, or someone with an equal/higher role) and DMs the affected user where possible.

#### AutoMod
Automatic message filtering. Messages from administrators and `ignored_roles`, and messages in `ignored_channels`, are never checked. Violations are deleted, optionally announced to the user for 5 seconds (`notify_user`) and logged to `log_channel_id`.

| Filter | What it does |
| --- | --- |
| `blocked_links` | Deletes Discord invites (`block_invites`) and all links except `allow_domains` |
| `blocked_words` | Deletes messages containing any listed **whole word** (case-insensitive). Replace the default list with words for your community |
| `mass_mentions` | Deletes messages with more than `max_mentions` mentions (users + roles + @everyone) |
| `caps` | Deletes messages with more than `max_percent` % capital letters (only from `min_length` letters on) |
| `spam` | More than `max_messages` messages within `interval_seconds` → deletes them and times the user out for `timeout_minutes` (0 = delete only) |
| `ghost_ping` | Logs deleted/edited messages that mentioned a user, a role or @everyone/@here |
| `channel_rules` | Per channel: `images_only` (only messages with an image) or `commands_only` (user messages are deleted, optional `command_prefix` stays allowed) |

#### AntiNuke
Protection against server destruction by a compromised admin or a rogue bot.

- Every dangerous action (deleting/creating channels or roles, giving dangerous permissions, bans, kicks, webhooks, adding bots) gives the executing user **threat points** (`weights`). Points fade with time (`half_life_seconds`).
- At `threshold` the user is **quarantined**: all roles are removed and saved, a quarantine role is assigned, optionally a 28-day timeout is set. Bots are kicked.
- The bot then **reverts** what was done within `restore_window_seconds` (recreates deleted channels/roles, deletes created ones, resets permissions, unbans, removes the added bot or webhook).
- The server owner and the bot itself are never scored. `ignore_admins`, `whitelist_users` and `whitelist_roles` exempt others.
- `/antinuke status user` shows a user's current threat score; `/antinuke release user` lifts a quarantine and gives the roles back (administrators only).
- The server owner gets a DM on a quarantine (`notify_owner`), and everything is logged to `log_channel_id`.

#### Honeypot
Trap channels for hacked accounts and spam bots, which write into every channel they can see.

- Create one or more channels (visible to everyone) and put their IDs into `channel_ids`.
- Anyone who writes there is punished automatically: `action` = `ban`, `kick` or `timeout` (`timeout_minutes`). Optionally the user's recent messages server-wide are deleted (`delete_message_seconds`) and the user gets a DM (`dm_message`, `{server}` placeholder).
- With `post_notice` the bot posts (and keeps updated) a notice in each trap channel explaining the rule, with a counter of how many accounts were caught.
- `ignore_admins`, `whitelist_roles` and `whitelist_users` are never punished. Hits are logged to `log_channel_id`.

#### Bot bio
Sets the bot's profile "About me" and a rotating status.

- `description` (max. 400 characters) is applied at startup.
- `status`: `online`, `idle`, `dnd` or `invisible`.
- `activities`: list of `{ "type": "playing | watching | listening | competing | custom", "text": "..." }`, rotated every `rotate_seconds` (min. 15).
- Placeholders in all texts: `{server}`, `{members}`, `{channels}`, `{bot}`.

#### Server stats
`/serverstats` (no config section) posts a live statistics message: members/humans/bots, text and voice channels, boosts, bot version, discord.js and Node.js versions, lines of code, server creation date. It refreshes automatically and has a **Refresh** button. Posted messages are remembered in `data/serverstats.json`.

### Community modules

#### Welcome / Leave
Posts a welcome message when someone joins and a goodbye message when they leave. Options: `welcome_channel_id`, `leave_channel_id` (empty = welcome channel), images (`welcome_img_url`, `leave_img_url`; empty = server icon) and `welcome_button_channel_id` for a button linking to your rules channel. Accounts removed by the [account age](#account-age) filter get no message.

#### Sticky messages
Keeps a message at the bottom of a channel. When someone writes there, the bot waits `delay_seconds`, deletes its old sticky message and reposts it. Configure a list of `messages`, each with `channel_id`, optional `gallery_url` (image), `title`, `content` (Markdown, max. 2000 characters) and `footer`.

#### Suggestions
Turns a channel into a suggestion board.

- Every message in `channel_id` is deleted and reposted as a suggestion with **Yes / No** vote buttons (one vote per member, changeable) and a discussion thread.
- `/suggestion accept id` and `/suggestion deny id` close a suggestion (the IDs autocomplete). Allowed: administrators and `mod_role_id` roles.

#### Level system
XP for chatting and for time in voice channels.

- Chat: random XP between `xp_per_message_min` and `_max`, at most once per `message_cooldown_seconds`.
- Voice: `voice_xp_per_minute`, optionally only with company (`voice_require_company`) and not while muted/deafened (`voice_ignore_muted`).
- XP needed from level n to n+1: `level_xp_base + level_xp_step * n + level_xp_curve * n²`.
- Level-up messages go to `level_up_channel_id` (empty = the channel where the user wrote) and can auto-delete (`level_up_delete_seconds`).
- `role_rewards` give roles from certain levels; `remove_previous_rewards` keeps only the highest.
- `ignored_channels` and `ignored_roles` earn no XP.
- Commands: `/rank [user]`, `/profile`, `/leaderboard` (top 10).

#### Sticky roles
Remembers each member's roles and gives them back when they rejoin. Roles the bot cannot assign (above its own role, managed/bot roles, deleted roles) are skipped. `ignored_roles` are never saved or restored (e.g. booster or mute roles).

#### Auto slowmode
Raises a channel's slowmode step by step when many people write at once, and lowers it again when it calms down.

- Overloaded = at least `messages_trigger` messages from at least `min_users` different members within `window_seconds`.
- Steps are taken from `steps` (seconds). The original slowmode is the lowest level. Calm = at most `calm_messages` messages for `calm_seconds`.
- `change_cooldown_seconds` limits how often a channel is changed. `only_channels` / `ignored_channels` select the channels; changes can be logged to `log_channel_id`.

#### Voice roles
Gives roles while a member is in a voice channel: a general role, a camera role, a stream role, a role per voice channel (`channel_roles`) and a role per category (`category_roles`). Roles are removed on leaving. **The configured roles are fully managed by the bot**, so do not assign them by hand. The AFK channel can be ignored.

#### Account age
Kicks (`action: "kick"`) or bans (`"ban"`) accounts younger than `min_age_days` when they join. Optionally DMs the reason first (`notify_user`, `dm_message` with `{server}`, `{min_days}`, `{age}`), logs removals and exempts `whitelist_users`. Bots are exempt.

#### Invite tracker
Tracks who invited whom by comparing invite usage counts (needs *Manage Server*). Only joins after the module was enabled are tracked, and members who leave no longer count.

- `/invites` shows how many members you invited.
- `/invites-admin` (administrators) lists all inviters with pagination (`inviters_per_page`, `max_listed_users`).
- Each join can be logged to `log_channel_id` with the inviter.

### Extra modules

#### Server backups
Snapshots of your server structure.

- Backed up: server settings, roles (permissions and order), categories and channels (with permission overwrites), emojis, and members' roles.
- **Not** backed up: messages, bans, webhooks, bots and integrations.
- `/backup create [name]` creates a backup; `/backup panel` lists backups with options to **restore** (*missing only*: recreates what was deleted; *full*: also deletes channels and roles that are not in the backup, with a confirmation step) or **delete** them. Administrators only.
- `auto_backup_hours` creates backups automatically (0 = off); `max_backups` (max. 25) deletes the oldest automatic ones first. Files are stored in `data/backups/`.
- Test a restore on a copy of your server first. A full restore deletes things.

#### Giveaways
- `/giveaway start prize duration winners [ping_role] [required_role]`: duration like `30s`, `10m`, `1h`, `1d`, `1w`. Members join with a button (clicking again leaves). The host cannot join their own giveaway.
- `/giveaway end id` ends it early, `/giveaway reroll id` redraws a winner (IDs autocomplete).
- After it ends, winners can open a ticket with a button (uses the *General* ticket type).
- Who may manage giveaways: administrators, members with *Manage Server* and `role_ids`. `max_duration_days` limits the length, `image_url` sets the thumbnail. Running giveaways survive restarts (`data/giveaways.json`).

#### Join to Create Voice
Join a hub voice channel and the bot creates a private voice channel for you and moves you in.

- Hubs are configured in `hubs` (own `name`, `category_id`, `user_limit`, `bitrate` per hub; `{user}` placeholder in names). Defaults for unset values are `default_name`, `category_id`, `user_limit`, `bitrate`.
- The owner manages the channel from its text chat: `/vc-invite user`, `/vc-kick user`, `/vc-ban user`, `/vc-mute user`. Each can be disabled in `commands`. `owner_permissions` controls extra Discord permissions of the owner.
- `locked` hides the join button for others (they need an invite), `delete_when_empty` removes empty channels, `create_cooldown_seconds` prevents spamming, `owner_loses_rights_when_leaving` removes control while the owner is away, `dm_notifications` DMs affected users.
- `welcome_message` is posted in the new channel (`{owner}` and `{user}` placeholders).

#### Team list
`/teamlist` (administrators) posts a list of your team roles and their members. It updates itself when someone gains or loses a listed role and periodically (`update_interval_minutes`), and can have a **Refresh** button (with `refresh_cooldown_seconds`). Options: `roles` (in display order, max. 16), `title`, `image_url`, `show_ids`, `show_empty_roles`, `list_member_only_once`, `max_members_per_role`. With `channel_id` set, the bot posts and maintains the list itself at startup.

#### Team updates
Internal staff management that also posts a public update message into `channel_id`.

| Command | Effect |
| --- | --- |
| `/team-join user role reason` | Gives the start role plus all `base_role_ids` |
| `/team-uprank user new_role old_role reason` | Adds the new role, removes the old one |
| `/team-derank user new_role old_role reason` | Same, for demotions |
| `/team-warn user reason [role]` | Internal warning, optionally adds a role |
| `/team-warn-remove user reason [role]` | Internal warning, optionally removes a role |
| `/team-kick user reason` | Removes all team roles (`team_role_ids`, or the roles of the team list) and the base roles |

`reasons` defines the choice list per command (max. 25; an empty list means free text). **Restart after changing `reasons`**, because commands are registered at startup. `titles` sets the heading per action, `footer` the small text, `ping_member` whether the user is pinged. Allowed: administrators and `allowed_role_ids` (empty = anyone with *Manage Roles*). You cannot use these commands on yourself.

---

## All slash commands

| Command | Module |
| --- | --- |
| `/ticket-panel`, `/ticket-add`, `/ticket-remove`, `/ticket-rename`, `/ticket-close`, `/ticket-log` | Tickets |
| `/verify` | Verification |
| `/warn`, `/warnings`, `/mute`, `/unmute`, `/kick`, `/ban`, `/unban`, `/clear` | Moderation |
| `/antinuke status`, `/antinuke release` | AntiNuke |
| `/serverstats` | Server stats |
| `/suggestion accept`, `/suggestion deny` | Suggestions |
| `/rank`, `/profile`, `/leaderboard` | Level system |
| `/invites`, `/invites-admin` | Invite tracker |
| `/backup create`, `/backup panel` | Server backups |
| `/giveaway start`, `/giveaway end`, `/giveaway reroll` | Giveaways |
| `/vc-invite`, `/vc-kick`, `/vc-ban`, `/vc-mute` | Join to Create Voice |
| `/teamlist` | Team list |
| `/team-join`, `/team-uprank`, `/team-derank`, `/team-warn`, `/team-warn-remove`, `/team-kick` | Team updates |

Commands whose module is disabled stay registered but reply that the module is disabled.

---

## Data files

Created automatically in `data/` (not committed to git). You can delete a file to reset that module; the bot recreates it.

| File | Content |
| --- | --- |
| `tickets.json` | Open/closed tickets, ratings, transcript links |
| `levels.json` | XP and levels |
| `suggestion.json` | Suggestions and votes |
| `giveaways.json` | Giveaways and participants |
| `invites.json` | Invite counts and who invited whom |
| `sticky.json`, `sticky_roles.json` | Sticky message IDs, remembered roles |
| `auto_slowmode.json` | Original slowmode values |
| `jtcv.json` | Active join-to-create channels |
| `teamlist.json`, `serverstats.json` | IDs of posted, auto-updating messages |
| `honeypot.json` | Honeypot notice messages and counter |
| `backups/` | Server backups |

Several modules also write a `.bak` copy and recover from it if the main file is corrupted. Back up `data/` if you care about levels, tickets or invites.

---

## Project structure

```
index.js                        entry point
src/index.js                    config loader, command loader/registration, event routing
src/core-features/              tickets, verify, moderation, automod, antinuke, honeypot, bot_bio, serverstats
src/community-server/           welcome, sticky_message, suggestion, level_system, sticky_roles,
                                auto_slowmode, voice_roles, account_age, invite_tracker
src/extras/                     server_backup, giveaways, join-to-create-voice, teamlist, team-update
data/                           runtime data (generated)
config.example.json             documented configuration template
```

A module folder normally contains a `handler.js` (event listeners and a `setupXyz(client)` function) and optionally a `commands/` folder.

---

## Adding your own module or command

1. Create a folder under `src/core-features/`, `src/community-server/` or `src/extras/`, for example `src/extras/hello/`.
2. Add a command file. Every `.js` file in the module folder or its `commands/` folder that exports `{ data, execute }` (or an array of such objects) is registered automatically:

```js
const { SlashCommandBuilder } = require('discord.js');

module.exports = {
    data: new SlashCommandBuilder().setName('hello').setDescription('Says hello'),
    async execute(interaction) {
        await interaction.reply('Hello!');
    },
};
```

3. The module's `enabled` flag is looked up as `config.<root>.<folder_name_with_underscores>.enabled`. For the folder `src/extras/hello` that is `extras.hello.enabled`. If the key is missing the command stays active; set it to `false` to disable it.
4. For event handlers, export a `setupHello(client)` function and call it in `src/index.js` next to the other `setup...` calls.
5. Restart the bot.

---

## Troubleshooting

| Problem | Fix |
| --- | --- |
| `Missing entries in config.json: token, ...` | Fill in `token`, `clientId` and `guildId` |
| `config.json is not valid JSON` | Check commas and quotes. Only `//` comments are allowed, no trailing commas |
| `Login failed: Used disallowed intents` | Enable *Server Members* and *Message Content* intents in the Developer Portal |
| `Missing Access (50001)` | The bot is not on that server, `guildId`/`clientId` is wrong, or it was invited without the `applications.commands` scope |
| Slash commands do not show up | Check the console for registration errors, wait a few seconds, reload Discord (Ctrl+R) |
| A role is not assigned | Move the bot's role above that role in *Server Settings → Roles* |
| Nothing happens in a module | Check `"enabled": true` and the IDs, then restart |
| Invite tracker shows nothing | The bot needs *Manage Server*; only joins after enabling are counted |
| Ticket transcripts are not saved | Set `ticket_transcript_channel` and give the bot access to that channel |
| Duplicate teamlist/stats messages | The old message is no longer in `data/`. Delete the old message by hand |

---

## License

[MIT](LICENSE) © XIScurpy
