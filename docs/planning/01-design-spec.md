# Discord Moderation Bot — Design Spec

**Date:** 2026-12-05
**Status:** Approved for planning
**Team:** P1 (experienced developer), P2 (beginner developer), working in parallel

## 1. Purpose

A self-hosted Discord bot that handles all moderation for one private Discord server:
manual moderation commands with a case history, automatic message filtering, logging,
anti-raid protection, member verification, automatic warning escalation, modmail
tickets, ban appeals and self-assignable role menus.

Everything in the repository (code, comments, commit messages, docs, user-facing bot
text) is written in English.

## 2. Non-goals (v1)

- Multi-server support. The bot serves exactly one guild, set by `DISCORD_GUILD_ID`.
- A web dashboard. All configuration happens through slash commands.
- Prefix (text) commands. Slash commands, buttons, modals and DMs only.
- Music, economy, levelling or any non-moderation feature other than role menus.
- CAPTCHA images. Verification is a button plus an account-age gate.

## 3. Tech stack

| Concern | Choice |
|---|---|
| Runtime | Node.js 24 LTS |
| Language | TypeScript 5, `strict: true`, ES modules |
| Discord library | discord.js v14 (latest 14.x at project start) |
| Database | SQLite through `better-sqlite3` (synchronous) |
| ORM / migrations | `drizzle-orm` + `drizzle-kit` |
| Validation | `zod` |
| Logging | `pino` (JSON in production, `pino-pretty` in development) |
| Tests | `vitest` |
| Lint + format | `@biomejs/biome` |
| Package manager | npm |
| Hosting | Wispbyte free plan, Node.js server (see §10.1) |
| Source control | Private GitHub repo, PRs, GitHub Actions CI |

## 4. Architecture

```
src/
  index.ts                 entry: load env, open DB, build context, start client
  config/env.ts            env validation (zod)
  core/                    framework owned by P1
    client.ts              discord.js Client factory (intents, partials, allowedMentions)
    contracts.ts           shared service interfaces (ModerationService, LogService, AppealsGateway)
    context.ts             BotContext type + builder
    command.ts             SlashCommand / ComponentHandler / EventHandler types
    router.ts              interaction routing, access checks, error replies
    permissions.ts         access levels and role-hierarchy checks (pure)
    scheduler.ts           interval jobs
    errors.ts              UserFacingError
    embeds.ts              standard embed builders and colours
    logger.ts              pino factory
  db/                      persistence owned by P2
    client.ts              createDatabase(path) + migrations
    schema.ts              every table
    repositories/*.ts      one repository per table group
  services/config.ts       ConfigService (settings cache)
  utils/duration.ts        parseDuration / formatDuration
  features/<feature>/      one folder per feature: commands, handlers, services, pure logic
drizzle/                   generated SQL migrations
tests/                     mirrors src/
```

Rules:
- **Pure logic lives in plain functions** that take plain data and return plain data
  (filters, hierarchy checks, escalation, duration parsing, formatting). Those carry
  the unit tests.
- **Discord access goes through thin adapters** (`GuildGateway`) so services are tested
  with fakes.
- Features talk to each other **only through `BotContext.services`**, typed by
  `src/core/contracts.ts`.
- Repositories are synchronous (better-sqlite3).

## 5. Discord setup

- **Gateway intents:** `Guilds`, `GuildMembers` (privileged), `GuildModeration`,
  `GuildMessages`, `MessageContent` (privileged), `DirectMessages`.
- **Partials:** `Channel`, `Message`, `GuildMember`, `User` (needed for DMs and for logging
  uncached message deletes/edits).
- **Default `allowedMentions`: `{ parse: [] }`** on the client. The bot never pings
  `@everyone`, `@here`, roles or users unless a call explicitly opts in (raid alerts
  ping the configured moderator roles).
- **Bot permissions** in the invite: View Channels, Send Messages, Embed Links, Attach
  Files, Read Message History, Manage Messages, Manage Channels, Manage Roles, Kick
  Members, Ban Members, Moderate Members, View Audit Log, Create Instant Invite.
- The bot's role must sit **above** every role it moderates or assigns.
- Commands are registered **guild-scoped** on every startup (idempotent bulk overwrite).
- Each developer has a personal **dev bot application** and token; both share a
  private **test server**. The production token exists only on the Wispbyte server.

## 6. Configuration

### 6.1 Environment (`.env`)

| Key | Rule | Default |
|---|---|---|
| `DISCORD_TOKEN` | non-empty | — |
| `DISCORD_CLIENT_ID` | snowflake (17–20 digits) | — |
| `DISCORD_GUILD_ID` | snowflake | — |
| `DATABASE_PATH` | string | `./data/bot.db` |
| `LOG_LEVEL` | `fatal`/`error`/`warn`/`info`/`debug`/`trace` | `info` |
| `NODE_ENV` | `development`/`production`/`test` | `development` |

The process exits with code 1 and lists every invalid key if validation fails.

### 6.2 Settings (stored in SQLite, edited with slash commands)

One JSON document validated by a zod schema; every field has a default so a missing
or partial document is always valid.

```
modRoleIds: string[]                     default []
adminRoleIds: string[]                   default []
dmOnPunish: boolean                      default true
logChannels:
  moderation | messages | members | automod | tickets: string | null   default null each
automod:
  enabled: true
  exemptRoleIds: [] ; exemptChannelIds: []
  timeoutMs: 600000 (10 min)             used by the "timeout" action
  spam:        { enabled: true,  maxMessages: 5, perSeconds: 5,  action: "timeout" }
  duplicates:  { enabled: true,  maxDuplicates: 3, perSeconds: 30, action: "delete" }
  bannedWords: { enabled: true,  words: [] (max 500), action: "warn" }
  invites:     { enabled: true,  allowOwnGuild: true, action: "warn" }
  links:       { enabled: false, allowedDomains: [], action: "delete" }
  mentions:    { enabled: true,  maxMentions: 5, action: "timeout" }
  caps:        { enabled: true,  minLength: 10, maxRatio: 0.7, action: "delete" }
antiRaid:
  enabled: true
  joinThreshold: 10 ; joinWindowSeconds: 10
  kickDuringRaid: true
  autoEndMinutes: 15
  minAccountAgeDays: 0                    0 disables the account-age gate
verification: { enabled: false, channelId: null, verifiedRoleId: null }
escalation:
  enabled: true
  warnDecayDays: 30
  rules: [ {threshold: 3, action: "timeout", durationMs: 3600000},
           {threshold: 5, action: "kick"},
           {threshold: 7, action: "ban"} ]
modmail: { enabled: false, categoryId: null, anonymousReplies: true }
appeals: { enabled: false, channelId: null, cooldownDays: 30 }
backups: { channelId: null }              private staff channel for the weekly off-site copy
```

Automod `action` is one of `"delete" | "warn" | "timeout"`. The offending message is
deleted for every action; `warn` also creates a warn case; `timeout` also times the
author out for `automod.timeoutMs`.

## 7. Access control

Access levels: `everyone`, `moderator`, `admin`.

- **admin**: guild owner, or `Administrator` / `ManageGuild` permission, or any role in
  `adminRoleIds`.
- **moderator**: admin, or `ModerateMembers` permission, or any role in `modRoleIds`.

Every moderation action on a member also passes a **hierarchy check**, refused with
a specific message when:
- the target is the actor (`self`),
- the target is the guild owner (`owner`),
- the target is the bot (`bot`),
- the actor's highest role position is ≤ the target's and the actor is not the owner (`actor_too_low`),
- the bot's highest role position is ≤ the target's (`bot_too_low`).

A target who is not a guild member (ban/unban by user ID) skips the role comparison.

## 8. Features

### 8.1 Cases

Every moderation action creates a **case**: `id` (auto-increment, shown as `#id`),
`type` (`warn | timeout | untimeout | kick | ban | unban | note`), `targetId`,
`moderatorId` (the bot's ID for automatic actions), `reason` (max 512 chars, default
`"No reason provided"`), `durationMs`, `expiresAt`, `active`, `createdAt`.

- A warn is **active** until voided with `/case void`. Only active warns created within
  the last `escalation.warnDecayDays` count toward escalation.
- A temporary ban stays active until its expiry job unbans the user.

### 8.2 Moderation commands (moderator level)

| Command | Options | Behaviour |
|---|---|---|
| `/warn` | user, reason? | warn case |
| `/timeout` | user, duration, reason? | duration 1 min – 28 days |
| `/untimeout` | user, reason? | removes timeout |
| `/kick` | user, reason? | DM first (if `dmOnPunish`), then kick |
| `/ban` | user, reason?, duration?, delete_messages? | permanent unless duration (1 min – 365 days); delete_messages choices: none, 1 hour, 1 day, 7 days; works on non-members by ID |
| `/unban` | user_id, reason? | |
| `/note` | user, text | staff-only note case, not shown to the user |
| `/purge` | amount (1–100), user? | bulk delete, skips messages older than 14 days |
| `/slowmode` | duration (`0` disables, max 6 h), channel? | |
| `/cases` | user, page? | 10 cases per page, newest first |
| `/case view` | id | |
| `/case reason` | id, reason | edit a case reason |
| `/case void` | id | admin only; sets a warn inactive |

Duration strings use units `s m h d w`, combinable (`1h30m`), case-insensitive.

The DM to a punished user says what happened, in which server, the reason and the
duration. A ban DM carries an **Appeal** button when appeals are enabled. A closed DM
never blocks the action.

Bans and unbans done outside the bot (Discord UI) are recorded as cases, with the
moderator read from the audit log (`moderatorId` = `"unknown"` if unavailable).

### 8.3 Logging

| Log channel | Events |
|---|---|
| moderation | every case (created, reason edited, voided) |
| messages | message deleted, bulk deleted (as `.txt`), edited (before/after); bot authors ignored |
| members | join (account age, flagged if < 7 days), leave, nickname change, role added/removed |
| automod | every automod violation, raid start/end, account-age kicks |
| tickets | ticket opened/closed with transcript `.txt` |

Embed field values are truncated to 1024 chars with `…`. An unset log channel means
that log is silently skipped.

### 8.4 Automod

Runs on `messageCreate` **and** `messageUpdate` in guild text channels. Skips bots,
members with moderator access, `exemptRoleIds` and `exemptChannelIds`. The first
matching filter wins, checked in this order: bannedWords, invites, links, mentions,
caps, duplicates, spam.

- **Normalisation** (for bannedWords): Unicode NFKD, strip diacritics, lowercase, remove
  zero-width characters, map leetspeak `0→o 1→i 3→e 4→a 5→s 7→t @→a $→s`.
  Matching is on whole words (`ass` does not match `class`); a configured word
  containing a space matches as a phrase.
- **Invites**: `discord.gg/…`, `discord.com/invite/…`, `discordapp.com/invite/…`;
  invites to the own guild pass when `allowOwnGuild` is true.
- **Links**: any `http(s)://` URL whose host is not in `allowedDomains` (subdomains of an
  allowed domain pass).
- **Mentions**: unique user + role mentions > `maxMentions`; `@everyone`/`@here` by a
  non-exempt member always counts as a violation.
- **Caps**: only messages with ≥ `minLength` letters; violation when uppercase letters
  / letters > `maxRatio`.
- **Duplicates**: the same normalised content more than `maxDuplicates` times within
  `perSeconds` by one user.
- **Spam**: more than `maxMessages` messages within `perSeconds` by one user.

`/automod` (admin) toggles filters, sets actions and thresholds, manages banned
words and exemptions, and shows the current state.

### 8.5 Channel lock and anti-raid

- `/lock [channel] [reason]` and `/unlock [channel]` (moderator) deny/restore
  `SendMessages` for `@everyone` on one channel. The previous overwrite state
  (`allow`/`deny`/`neutral`) is stored and restored exactly.
- `/lockdown start [reason]` / `/lockdown end` (admin) lock/unlock every text channel
  the bot can manage.
- **Raid detection**: when `joinThreshold` members join within `joinWindowSeconds`,
  raid mode starts: lockdown, alert in the automod log that pings the moderator roles,
  and (if `kickDuringRaid`) each new joiner is DMed and kicked. Raid mode ends after
  `autoEndMinutes` or with `/lockdown end`.
- **Account-age gate**: when `minAccountAgeDays > 0`, joiners whose account is younger
  are DMed and kicked.
- Raid mode and locks survive a restart (stored in the database).
- `/antiraid` (admin) views and edits these settings.

### 8.6 Verification

`/verification setup channel role` (admin) posts a panel with a **Verify** button.
Clicking grants `verifiedRoleId` (ephemeral confirmation). Already verified → ephemeral
notice. Server permissions (hide channels from unverified members) are configured by
the server owner and documented in `docs/setup.md`.

### 8.7 Warning escalation

After any warn case (manual or automod), count the target's active warns within
`warnDecayDays`; when the count **equals** a rule's `threshold`, apply that rule's
action (`timeout` with `durationMs`, `kick`, or `ban`) as the bot, reason
`Automatic escalation: reached N warnings`. `/escalation` (admin) lists, adds,
removes rules and sets the decay. Thresholds are unique integers 1–50.

### 8.8 Modmail tickets

- A member DMs the bot. With no open ticket, the bot replies with **Open ticket** /
  **Cancel** buttons. Opening creates a private channel `ticket-<id>` in
  `modmail.categoryId`, visible to moderator/admin roles and the bot, and posts a
  header (user, account age, join date, number of cases) followed by the first message.
- While a ticket is open, the user's DMs are relayed to the channel, and staff messages
  in the channel are relayed to the user, unless they start with `//` (internal note).
  With `anonymousReplies`, relayed staff messages are signed "Staff Team".
  Attachments are relayed as links.
- `/ticket close [reason]` (moderator, inside a ticket channel) posts a transcript to the
  tickets log, DMs the user, and deletes the channel after 5 seconds.
- One open ticket per user.
- A DM from a user who is **not** a member is handed to appeals (8.9) and gets no ticket.

### 8.9 Ban appeals

- Entry points: the **Appeal** button in the ban DM, or a DM to the bot from a banned user.
- The bot checks the user is currently banned, has no pending appeal, and was not
  denied within `cooldownDays`; otherwise it explains why not.
- A modal asks two paragraphs (max 1000 chars each): "Why were you banned?" and
  "Why should the ban be lifted?".
- The appeal is posted to `appeals.channelId` with **Accept** / **Deny** buttons
  (moderator level).
- Accept: unban through the moderation service (creates an unban case), DM the user
  with a single-use invite valid 7 days.
- Deny: modal for a reason, DM the user with it.
- `/appeals setup channel`, `/appeals toggle` and `/appeals cooldown days` (admin).

### 8.10 Role menus

- `/rolemenu create title description? channel`, `/rolemenu add menu role label emoji?`,
  `/rolemenu remove menu role`, `/rolemenu publish menu`, `/rolemenu delete menu`,
  `/rolemenu list` (admin).
- Max 25 roles per menu (5 rows × 5 buttons). Clicking toggles the role and confirms
  ephemerally.
- A role is assignable only if it is not `@everyone`, not managed by an integration,
  below the bot's highest role, and has none of: Administrator, ManageGuild,
  ManageRoles, ManageChannels, BanMembers, KickMembers, ModerateMembers,
  ManageMessages, MentionEveryone, ManageWebhooks. Checked when added **and** on click.

### 8.11 Config command

`/config view` shows all settings; `/config logs <type> <channel|none>`;
`/config roles <mod|admin> <add|remove> <role>`; `/config dm-on-punish <on|off>`;
`/config backups <channel|none>` (admin).

## 9. Error handling

- `UserFacingError(message)` → ephemeral reply with that message.
- Any other error → logged with a reference ID; the user sees
  `Something went wrong. Reference: <id>` ephemerally.
- Replies use `editReply` when the interaction was deferred.
- Unhandled rejections are logged; the process does not crash on a single failed handler.

## 10. Operations

- **Production host:** one Wispbyte free server running Node.js (see §10.1). No Docker.
- **Build:** `npm run build` bundles `src/` into `dist/index.js` (dependencies stay external).
- **Release package:** pushing a tag `v*` runs `.github/workflows/release.yml`, which runs
  `npm run check`, builds, and attaches `modbot-<tag>.zip` (`dist/`, `drizzle/`,
  `package.json`, `package-lock.json`) to a GitHub Release.
- **Deploy:** stop the server in the Wispbyte panel, upload the release zip and extract it
  over the old files (`data/` and `.env` are never in the zip, so they are kept), run
  `npm ci --omit=dev --ignore-scripts`, start the server. Startup command: `node dist/index.js`.
- **Secrets:** the bot calls `process.loadEnvFile()` at startup when a `.env` file exists, so
  the token can live in a `.env` file on the server or in the panel's environment variables.
- **Memory budget:** the free plan has 512 MB; the bot's memory use must stay under 350 MB.
- Migrations run automatically at startup.
- **Backups** (no cron on the host, so the bot does it itself): a scheduled job writes
  `data/backups/bot-YYYY-MM-DD.db` once a day with SQLite's online backup API and keeps the 7
  newest files. Once a week it also uploads the newest backup to `backups.channelId` (a
  private staff channel) as an off-site copy, when it is 8 MB or smaller.
- CI on every PR: `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`.
- `main` is protected: one approval from the other person and green CI required.

### 10.1 Hosting choice: zero cost

The project has no budget: it must run for free until there is a reason to pay. Production
runs on the **Wispbyte free plan** (https://wispbyte.com).

What the free plan offers (from wispbyte.com, checked 2026-12-10; re-check before deploying,
terms can change):
- 512 MB RAM and 1 GB disk for €0, no credit card.
- Online 24/7, no hibernation. **The account owner must log in at least once every 14 days**,
  or the server is stopped.
- Each project runs in its own container; Node.js is supported; 2FA is available.
- Free servers run in Bacău, Romania. Latency does not matter for a moderation bot.
- Fair use: one free account per person, no extra accounts to get more resources, and **one
  Discord bot per server**. Our single production bot fits. Developers run their dev bots on
  their own machines, never on the Wispbyte server.
- Since 2026-10-31 servers are managed in Wispbyte's own client panel (they left Pterodactyl).

Not confirmed yet; checked in Phase 0 task F12 before any feature work depends on it:
- Node.js 24 can be selected.
- `better-sqlite3` installs (it needs a prebuilt native binary or build tools).
- Files written to `data/` survive a stop/start and a redeploy.
- How files are uploaded (file manager, SFTP or Git), whether the panel restarts the bot after
  a crash, and whether the stop button sends SIGTERM.
- Whether the panel lets the owner add the second developer as a sub-user.

If `better-sqlite3` cannot be installed or `data/` is not persistent, stop and revisit this
section before building more features.

Rules that follow from the plan:
- The Wispbyte account belongs to P1, has 2FA on, and is never shared by password. If the
  panel supports sub-users, P2 is added as one. P1 keeps a recurring reminder to log in every
  13 days; P2 reminds P1 if the bot goes offline.
- Disk budget: `node_modules`, `dist/`, the database and 7 backups must stay well under 1 GB.
- Risks: a missed login stops the bot (the reminder and staff noticing it offline mitigate
  this); the free tier could change or end (the weekly off-site backup plus the release zip
  make moving cheap).
- **Plan B:** Oracle Cloud Always Free or a paid VPS later. Moving needs no code change: any
  Linux machine with Node.js 24 runs the same release zip with the same `.env` and the latest
  backup.

## 11. Documentation

`README.md`, `CONTRIBUTING.md`, `docs/setup.md` (Discord application, intents, invite,
server permissions), `docs/commands.md`, `docs/architecture.md`, `docs/deployment.md`,
`docs/qa-checklist.md`. All in English.

Planning documents (this spec, the roadmap and the phase plans) live in `docs/planning/`.
`docs/README.md` is the index of all documentation.
