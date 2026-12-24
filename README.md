# Discord Moderation Bot

A self-hosted Discord bot that handles all moderation for a single private server: moderation commands with a full case history, automatic message filtering, logging, raid protection, member verification, automatic warning escalation, modmail tickets, ban appeals and self-assignable role menus.

> **Status: Phase 0 (foundation) in progress.** The design and the step-by-step implementation plans are in [`docs/planning/`](docs/planning/). Start with the [documentation index](docs/README.md).

## Features

| Area | What it does |
|---|---|
| **Moderation commands** | `/warn`, `/timeout`, `/untimeout`, `/kick`, `/ban` (permanent or temporary), `/unban`, `/note`, `/purge`, `/slowmode` |
| **Cases** | Every action is stored as a numbered case; `/cases` and `/case` to browse, edit reasons and void warnings |
| **Role hierarchy safety** | Nobody can act on themselves, the owner, the bot or anyone with an equal or higher role |
| **Automod** | Banned words (resistant to accents, leetspeak and hidden characters), invites, links, mass mentions, caps, duplicates and spam, with a configurable action per filter |
| **Logging** | Separate channels for moderation, messages, members, automod and tickets |
| **Anti-raid** | Detects join floods, locks the server, kicks raiders and gates new accounts; `/lock`, `/unlock`, `/lockdown` |
| **Verification** | A button that grants access to new members |
| **Warning escalation** | For example: 3 warnings → 1-hour timeout, 5 → kick, 7 → ban (configurable) |
| **Modmail** | Members DM the bot to open a private ticket with staff; transcripts on close |
| **Ban appeals** | Banned users appeal through DMs; staff accept or deny with buttons |
| **Role menus** | Buttons for self-assignable roles, with protection against dangerous roles |
| **Configuration** | Everything is set from Discord with slash commands (`/config`, `/automod`, `/antiraid`, ...) |

## Tech stack

- **Runtime:** Node.js 24 LTS, TypeScript (strict)
- **Discord:** discord.js v14 (slash commands, buttons, modals)
- **Data:** SQLite with better-sqlite3 and drizzle-orm
- **Quality:** Vitest (test-driven development), Biome (lint and format), GitHub Actions CI
- **Hosting:** [Wispbyte](https://wispbyte.com) free plan (512 MB RAM, 1 GB disk, zero cost); releases are zip files built by GitHub Actions

## Team and workflow

The project is built by two developers working in parallel:

- **P1**: the experienced developer. Owns the framework and architecture, moderation, logging, escalation and appeals.
- **P2**: the newer developer. Owns persistence, configuration, automod, anti-raid, verification, modmail and role menus. P2's tasks carry extra guidance.

Work happens on one branch per task (`p1/<task-id>-<slug>` or `p2/<task-id>-<slug>`), with Conventional Commits and pull requests. The other person reviews every PR, and CI must pass before merge. Details are in the [roadmap](docs/planning/02-roadmap.md).

## Roadmap

| Phase | P1 | P2 | Release |
|---|---|---|---|
| **0. Foundation** | Scaffold, CI, framework, permissions, scheduler, Wispbyte smoke deploy | Database, settings, cases, `/config` | `v0.1.0` |
| **1. Core features** | Moderation commands, cases, temp bans, logging | Automod, channel lock, anti-raid, verification | `v0.2.0` |
| **2. Extras** | Warning escalation, ban appeals | Modmail tickets, role menus, database backups | `v0.3.0` |
| **3. Release** | Production deploy on Wispbyte | Setup and command docs | `v1.0.0` |

## Getting started

You need [Node.js 24](https://nodejs.org) and Git.

```bash
git clone https://github.com/lucasgleria/discord-mod-bot.git
cd discord-mod-bot
npm ci
npm run check
npm run dev
```

For now `npm run dev` only prints `bot starting`; the bot connects to Discord from task F6 on. Before that task, copy `.env.example` to `.env` and fill in your own dev bot's token and IDs.

Read [CONTRIBUTING.md](CONTRIBUTING.md) for the commands and the pull request workflow, then pick up your next task in [Phase 0](docs/planning/03-phase-0-foundation.md).

## Documentation

All documentation is in English and indexed in [`docs/README.md`](docs/README.md).

---

<div align="center">

<a href="https://buymeacoffee.com/lucasleria"><img src="https://readme-typing-svg.demolab.com?font=Fira+Code&weight=600&size=20&pause=1200&color=F59E0B&center=true&vCenter=true&width=420&lines=Enjoying+the+project%3F;Buy+me+a+coffee+%E2%98%95" alt="Enjoying the project? Buy me a coffee"></a>

<a href="https://buymeacoffee.com/lucasleria" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" height="50"></a>

</div>
