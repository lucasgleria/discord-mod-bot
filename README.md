# Discord Moderation Bot

A self-hosted Discord bot that handles all moderation for a single private server: moderation commands with a full case history, automatic message filtering, logging, raid protection, member verification, automatic warning escalation, modmail tickets, ban appeals and self-assignable role menus.

> **Status: planning complete, development not started.** The design and the step-by-step implementation plans are in [`docs/planning/`](docs/planning/). Start with the [documentation index](docs/README.md).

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

- **Runtime:** Node.js 22 LTS, TypeScript (strict)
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

Development has not started yet. Task F1 replaces this section with the real setup commands. Until then:

1. Read the [design spec](docs/planning/01-design-spec.md) and the [roadmap](docs/planning/02-roadmap.md).
2. Complete **F0: Developer setup** in the roadmap: create your own dev bot application, join the shared test server, install Node.js 22 and Git.
3. Pick up your first task in [Phase 0](docs/planning/03-phase-0-foundation.md): P1 starts with **F1**; P2 starts with **F7** once F1 is merged.

## Documentation

All documentation is in English and indexed in [`docs/README.md`](docs/README.md).

---

<div align="center">

<a href="https://buymeacoffee.com/lucasleria"><img src="https://readme-typing-svg.demolab.com?font=Fira+Code&weight=600&size=20&pause=1200&color=F59E0B&center=true&vCenter=true&width=420&lines=Gostou+do+projeto%3F;Me+pague+um+caf%C3%A9+%E2%98%95" alt="Gostou do projeto? Me pague um café"></a>

<a href="https://buymeacoffee.com/lucasleria" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" height="50"></a>

</div>
