# Discord Moderation Bot — Roadmap and P1/P2 Split

**Spec:** [01-design-spec.md](01-design-spec.md)

This is the index of all implementation plans. Each phase plan is self-contained and
ends with working, tested software. **P1** is the experienced developer and owns the
framework and architecture. **P2** is the beginner, and P2's tasks carry more guidance.

## Phases

| Phase | Plan file | P1 | P2 |
|---|---|---|---|
| 0 Foundation | [03-phase-0-foundation.md](03-phase-0-foundation.md) | Scaffold, CI, env, logger, permissions, framework, client, scheduler, release workflow, Wispbyte smoke deploy (F12) | Duration utils, database + schema, settings + ConfigService, cases repository, `/config` |
| 1 Core moderation | [04-phase-1-p1-moderation-logging.md](04-phase-1-p1-moderation-logging.md) | Moderation service + commands, cases, purge/slowmode, tempbans, logging | — |
| 1 Protection | [05-phase-1-p2-automod-antiraid.md](05-phase-1-p2-automod-antiraid.md) | — | Automod filters + service, `/automod`, channel lock, anti-raid, verification |
| 2 Escalation + appeals | [06-phase-2-p1-escalation-appeals.md](06-phase-2-p1-escalation-appeals.md) | Warning escalation, ban appeals | — |
| 2 Modmail + roles | [07-phase-2-p2-modmail-rolemenus.md](07-phase-2-p2-modmail-rolemenus.md) | — | Modmail tickets, role menus, database backups |
| 3 Release | [08-phase-3-release.md](08-phase-3-release.md) | Production deploy on Wispbyte (free plan) | Setup docs, commands docs, QA checklist (both run it) |

## Dependency graph (what blocks what)

```
F1 scaffold (P1) ─┬─> F2..F6 (P1) ──> F12 Wispbyte smoke deploy (P1, needs F11)
                  └─> F7..F10 (P2) ──> F11 /config (P2, also needs F5)
F5 contracts + router (P1) ──> every command/handler task in phases 1–2
F8 schema (P2) ──> every repository task in phases 1–2
Phase 0 merged and F12 passed ──> Phase 1 (P1 and P2 in parallel)
P1 M1 ModerationService (real) ── not blocking: P2 codes against the F5 interface + fakes
Phase 1 merged ──> Phase 2 (P1 and P2 in parallel)
Phase 2 merged ──> Phase 3
```

Sync points (short call, both people):
1. **After F1 merges** (day 1): walk through the repo layout, scripts, and PR flow together.
2. **After F5 merges**: P1 explains `contracts.ts`, `BotContext`, how to write a command and a test with fakes.
3. **End of Phase 0, 1 and 2**: demo on the test server, merge, tag `v0.1.0`, `v0.2.0`, `v0.3.0`.

While waiting for F1, P2 does **F0** (below) and reads the discord.js guide sections on
slash commands, buttons and modals.

## F0 — Developer setup (both, before any code)

- [ ] Each person creates a personal **dev bot application** at https://discord.com/developers/applications, enables the **Server Members** and **Message Content** privileged intents, and keeps the token private.
- [ ] P1 creates a private **test server**, invites both dev bots with the permissions listed in spec §5, and creates roles `Admin`, `Moderator`, `Member`, `Muted-Test`, plus a second account or friend to act as a target.
- [ ] P1 creates the public GitHub repo `discord-mod-bot` (branch protection is free only on public repos) and adds P2 as collaborator.
- [ ] Both install Node.js 24 LTS, Git, and VS Code with the Biome extension. No Docker is needed: production runs on Wispbyte as a plain Node.js app (spec §10).

## Git workflow (applies to every task)

- Branch per task from `main`: `p1/<task-id>-<slug>` or `p2/<task-id>-<slug>`, e.g. `p2/f7-duration-utils`.
- Conventional Commits: `feat:`, `fix:`, `test:`, `docs:`, `chore:`, `refactor:`.
- Open a PR when the task's tests pass locally (`npm run check`). The **other person** reviews. CI must be green.
- Squash-merge. Delete the branch.
- **Migrations:** all tables are created in F8. If a later task changes `src/db/schema.ts`, run `npm run db:generate` in that branch. If both people changed the schema at once, whoever merges second deletes their generated migration, rebases on `main`, and regenerates.
- Never commit `.env`, `data/`, or tokens.

## Ownership map (who edits which folders)

| Path | Owner | Notes |
|---|---|---|
| `src/core/**`, `src/index.ts` | P1 | P2 may add one line to register a feature in `src/features/index.ts` |
| `src/db/**`, `src/services/config.ts`, `src/utils/**` | P2 | |
| `src/features/config`, `automod`, `locks`, `antiraid`, `verification`, `modmail`, `rolemenus`, `backups` | P2 | |
| `src/features/moderation`, `logging`, `escalation`, `appeals` | P1 | |
| `src/features/index.ts` | both | append-only list of features; trivial conflicts |
| `docs/commands.md` | both | each person edits only their own sections |
| `.github/workflows/**`, `docs/deployment.md`, the Wispbyte account | P1 | P2 gets panel access as a sub-user if Wispbyte allows it |
