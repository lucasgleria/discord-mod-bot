# Phase 3 — Release Implementation Plan

> **How to read this plan:** do the tasks in the order shown. Each step is a checkbox (`- [ ]`) you tick as you go. Every task names its owner, P1 or P2. Read [01-design-spec.md](01-design-spec.md) and [02-roadmap.md](02-roadmap.md) first.

**Goal:** The bot runs 24/7 on the VPS against the real server, with backups, complete documentation and a passed QA checklist.

**Architecture:** Docker Compose on a Linux VPS (Oracle Cloud Always Free, zero cost; spec §10.1), deployed by a script that pulls `main` and rebuilds. A cron job backs up the SQLite file daily. A test makes sure every registered command is documented.

**Tech Stack:** As in Phase 0, plus Ubuntu 24.04 LTS, Docker Engine, cron, `sqlite3` CLI.

**Spec:** [01-design-spec.md](01-design-spec.md) (§10, §11)

## Global Constraints

- All docs and scripts are in English.
- The production token exists only in `/opt/modbot/.env` on the VPS (mode `600`), never in the repo or CI.
- The container runs as the non-root `node` user; the VPS accepts SSH keys only and the firewall allows SSH only (the bot needs no inbound ports).
- Zero cost: only resources marked "Always Free" in Oracle Cloud are created; a budget alert warns about any charge.
- Backups: daily at 03:00 server time, `sqlite3 .backup` (safe with WAL), 14 days kept.
- Deploys happen only from `main` with green CI.

## Review Focus

- A deploy while the bot is mid-action: the container must stop gracefully (SIGTERM handled in F6) → D1 manual check.
- Disk fills up with old images or backups → D1 script prunes images, backup script deletes files older than 14 days.
- A restore from backup actually works → D1 restore drill.
- A command added later but never documented → D2 test fails.
- Oracle stops the instance as idle, or the region has no A1 capacity → spec §10.1 fallbacks; the backups make a rebuild cheap.
- First start on the real server with no settings → bot runs with defaults and logs nothing to unset channels → D3 checklist item.

---

### Task D1 [P1]: VPS deployment and backups

**Files:**
- Create: `scripts/deploy.sh`, `scripts/backup.sh`, `docs/deployment.md`

**Interfaces:**
- Produces:
  - `scripts/deploy.sh` — `set -euo pipefail`; `cd /opt/modbot`; `git fetch origin main && git checkout main && git pull --ff-only`; `docker compose up -d --build`; `docker image prune -f`; `docker compose logs --tail 50 bot`.
  - `scripts/backup.sh` — `set -euo pipefail`; `mkdir -p /opt/modbot/backups`; `sqlite3 /opt/modbot/data/bot.db ".backup '/opt/modbot/backups/bot-$(date +%F).db'"`; `find /opt/modbot/backups -name 'bot-*.db' -mtime +14 -delete`.

- [ ] **Step 1: Write the scripts** and check syntax: `bash -n scripts/deploy.sh scripts/backup.sh` → Expected: no output.
- [ ] **Step 2a: Create the Oracle Cloud instance** (spec §10.1; record every choice in `docs/deployment.md`): create the OCI account and pick the home region; create a budget alert; create a `VM.Standard.A1.Flex` instance (1 OCPU, 6 GB, Ubuntu 24.04, "Always Free eligible") with your SSH public key; make sure the subnet's security list allows inbound TCP 22 only. If A1 is out of capacity, use `VM.Standard.E2.1.Micro` and add a 2 GB swap file.
- [ ] **Step 2b: Provision the VPS** (record every command in `docs/deployment.md`): Ubuntu 24.04; create user `modbot` in the `docker` group; SSH keys only (`PasswordAuthentication no`); keep Oracle's default `iptables` rules (SSH only) instead of `ufw`; install Docker Engine + Compose plugin and `sqlite3`; enable unattended security upgrades.
- [ ] **Step 3: Install the bot:** read-only GitHub deploy key for `modbot`; clone to `/opt/modbot`; create `.env` from `.env.example` with the **production** application's token/IDs (`NODE_ENV=production`); `chmod 600 .env`; run `scripts/deploy.sh`.
- [ ] **Step 4: Verify** `docker compose ps` → Expected: `bot` is `running`; logs show `ready`; `/ping` answers on the real server.
- [ ] **Step 5: Graceful stop check:** `docker compose restart bot` → Expected: logs show shutdown then `ready`, no stack trace.
- [ ] **Step 6: Backups:** crontab for `modbot`: `0 3 * * * /opt/modbot/scripts/backup.sh >> /opt/modbot/backups/backup.log 2>&1`; run it once by hand → Expected: `backups/bot-<today>.db` exists.
- [ ] **Step 7: Restore drill** (documented): stop the bot, copy a backup over `data/bot.db`, delete `bot.db-wal`/`bot.db-shm`, start, `/config view` shows the backed-up settings.
- [ ] **Step 8: Finish `docs/deployment.md`:** Oracle Cloud setup, provisioning, install, deploy, logs (`docker compose logs -f bot`), backup/restore, rotating the token.
- [ ] **Step 9: Commit** `chore: add deploy and backup scripts with deployment guide`.

---

### Task D2 [P2]: Setup and command documentation

**Files:**
- Create: `docs/setup.md`, `tests/docs/commands-doc.test.ts`
- Modify: `docs/commands.md`, `README.md`

**Interfaces:**
- Consumes: `features` (F5) — every `SlashCommand.data.toJSON()`.

- [ ] **Step 1: Write the failing test**

```ts
test("every command and subcommand is documented", () => {
  const doc = readFileSync("docs/commands.md", "utf8");
  const missing: string[] = [];
  for (const f of features) for (const c of f.commands ?? []) {
    const json = c.data.toJSON();
    const names = [`/${json.name}`];
    for (const o of json.options ?? []) {
      if (o.type === ApplicationCommandOptionType.Subcommand) names.push(`/${json.name} ${o.name}`);
      if (o.type === ApplicationCommandOptionType.SubcommandGroup) for (const s of o.options ?? []) names.push(`/${json.name} ${o.name} ${s.name}`);
    }
    for (const n of names) if (!doc.includes(`\`${n}`)) missing.push(n);
  }
  expect(missing).toEqual([]);
});
```

- [ ] **Step 2: Run** `npx vitest run tests/docs` → Expected: FAIL listing any undocumented commands (or PASS if every section was kept up to date).
- [ ] **Step 3: Complete `docs/commands.md`:** one section per feature; each command as `` `/name sub` `` heading, who can use it, options, example.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Write `docs/setup.md`:** create the Discord application and bot; enable Server Members and Message Content intents; invite URL with the permissions from spec §5 (`https://discord.com/oauth2/authorize?client_id=<id>&scope=bot%20applications.commands&permissions=<integer>`, with the integer computed and written down); move the bot role above moderated roles; recommended first commands (`/config logs`, `/config roles`, `/automod words add`, `/verification setup`, `/modmail setup`, `/appeals setup`); how to hide channels from unverified members.
- [ ] **Step 6: Finish `README.md`:** features list, quick start for developers, links to every doc.
- [ ] **Step 7: Commit** `docs: complete setup and command documentation`.

---

### Task D3 [P1 + P2]: QA checklist and v1.0.0

**Files:**
- Create: `docs/qa-checklist.md`

- [ ] **Step 1: Write `docs/qa-checklist.md`** (P2 drafts, P1 reviews): one checkbox per manual-check step from every phase plan, grouped by feature, plus:
  - Fresh database on the real server: bot starts, `/config view` shows defaults, no errors about unset log channels.
  - A moderator cannot act on an admin; nobody can act on the owner or the bot.
  - Reason text `@everyone test` in `/warn` pings nobody.
  - Restart during a temp ban and during raid mode: both resume.
- [ ] **Step 2: Run the checklist on the test server** against the Docker build (`docker compose up --build` locally). P1 runs the P2 features and P2 runs the P1 features, so each person tests code they did not write. File an issue per failure; fix on branches as usual.
- [ ] **Step 3: Run the checklist items marked "real server"** after D1.
- [ ] **Step 4: Tag the release:** `git tag v1.0.0 && git push origin v1.0.0`.
- [ ] **Step 5: Commit** `docs: add QA checklist`.

---

## Phase 3 exit criteria

- [ ] Bot online 24/7 on the Oracle Cloud Always Free VPS against the real server, at zero cost.
- [ ] Backups run nightly and a restore was tested.
- [ ] All docs complete; the commands-doc test passes.
- [ ] QA checklist passed; `v1.0.0` tagged.
