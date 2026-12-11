# Documentation

This folder holds all project documentation. Everything is written in English.

## Planning

Read these in order. The number in each file name is the reading order.

| # | Document | What it is | Who should read it |
|---|---|---|---|
| 01 | [Design spec](planning/01-design-spec.md) | What the bot does: features, settings and defaults, permissions, architecture | Both, first |
| 02 | [Roadmap](planning/02-roadmap.md) | Phases, P1/P2 split, dependencies, Git workflow, folder ownership | Both, second |
| 03 | [Phase 0 — Foundation](planning/03-phase-0-foundation.md) | Project skeleton, framework, database, settings, `/config`, test deploy to Wispbyte | Both |
| 04 | [Phase 1 — Moderation and logging](planning/04-phase-1-p1-moderation-logging.md) | Moderation commands, cases, temp bans, logs | P1 |
| 05 | [Phase 1 — Automod and anti-raid](planning/05-phase-1-p2-automod-antiraid.md) | Message filters, channel lock, raid protection, verification | P2 |
| 06 | [Phase 2 — Escalation and appeals](planning/06-phase-2-p1-escalation-appeals.md) | Automatic warning punishments, ban appeals | P1 |
| 07 | [Phase 2 — Modmail and role menus](planning/07-phase-2-p2-modmail-rolemenus.md) | Ticket system through DMs, self-assignable roles, database backups | P2 |
| 08 | [Phase 3 — Release](planning/08-phase-3-release.md) | Production deploy on Wispbyte, final docs, QA, v1.0.0 | Both |

### How a phase plan is organised

- **Global Constraints**: rules that apply to every task in the plan.
- **Review Focus**: the risky situations a reviewer should check in each PR.
- **Tasks**: each task lists the files to create or modify, the **interfaces** it uses and provides (names and signatures other tasks depend on), and checkbox steps. The steps follow test-driven development: write the failing test, see it fail, implement, see it pass, commit.

## Project guides (written during development)

These files are created by tasks in the plans. Until then, the links will not work.

| Document | Created in | Content |
|---|---|---|
| [architecture.md](architecture.md) | Phase 0, task F5 | Code layout, request flow, how to add a feature, how to test |
| [commands.md](commands.md) | Every feature task | Reference for every slash command |
| [setup.md](setup.md) | Phase 3, task D2 | Creating the Discord application, intents, invite link, server setup |
| [deployment.md](deployment.md) | Phase 0 task F12, finished in D1 | Wispbyte account and server, deploying a release, logs, backup and restore |
| [qa-checklist.md](qa-checklist.md) | Phase 3, task D3 | Manual test checklist before release |

`CONTRIBUTING.md` (branching, commits, pull requests) lives at the repository root and is created in task F1.
