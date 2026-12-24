# Phase 3 — Release Implementation Plan

> **How to read this plan:** do the tasks in the order shown. Each step is a checkbox (`- [ ]`) you tick as you go. Every task names its owner, P1 or P2. Read [01-design-spec.md](01-design-spec.md) and [02-roadmap.md](02-roadmap.md) first.

**Goal:** The bot runs 24/7 on the Wispbyte free plan against the real server, with daily backups, complete documentation and a passed QA checklist.

**Architecture:** One Wispbyte free Node.js server (spec §10.1), already proven in Phase 0 task F12. Releases are zip files built by GitHub Actions and uploaded through the Wispbyte panel. The bot backs up its own database (Phase 2 task B1). A test makes sure every registered command is documented.

**Tech Stack:** As in Phase 0, plus the Wispbyte client panel and GitHub Releases.

**Spec:** [01-design-spec.md](01-design-spec.md) (§10, §11)

## Global Constraints

- All docs are in English.
- The production token exists only on the Wispbyte server (`.env` file or panel environment variables), never in the repo or CI.
- The Wispbyte account belongs to P1, has 2FA, and is never shared by password; P2 gets sub-user access if the panel allows it.
- Zero cost: free plan only. Never buy an upgrade without both people agreeing first.
- Someone with access logs in to Wispbyte at least every 14 days (P1 keeps a recurring 13-day reminder), or the server stops.
- Memory under 350 MB of the 512 MB; disk well under 1 GB.
- Only tagged releases from `main` with green CI are deployed.

## Review Focus

- Nobody logs in for 14 days and the server stops → recurring reminder, and staff report the bot offline → D1 step 6.
- The Wispbyte account or free tier disappears → weekly off-site backup in the staff channel (B1) and the release zip make a move to another host quick → D1 restore drill.
- A deploy overwrites the database → the release zip never contains `data/` or `.env` → D1 step 3 check.
- A command added later but never documented → D2 test fails.
- First start on the real server with no settings → bot runs with defaults and logs nothing to unset channels → D3 checklist item.

---

### Task D1 [P1]: Production deploy on Wispbyte

**Files:**
- Modify: `docs/deployment.md` (first version written in F12)

- [ ] **Step 1: Create the production Discord application** (separate from both dev bots), enable the two privileged intents, and invite it to the real server with the permissions from spec §5.
- [ ] **Step 2: Reuse the F12 server for production** (the free plan runs one bot per server): stop it, delete the `data/` folder left over from the smoke test, and replace `.env` with the production token and the real server's IDs (`NODE_ENV=production`).
- [ ] **Step 3: Deploy the latest release:** push a tag (for example `v0.4.0`) → download `modbot-<tag>.zip` from the GitHub Release → upload and extract it on the server → confirm the zip has no `data/` or `.env` → `npm ci --omit=dev --ignore-scripts` → start.
- [ ] **Step 4: Verify:** the console shows `ready`; `/ping` answers on the real server; after 10 minutes the panel shows memory under 350 MB.
- [ ] **Step 5: Backups:** `/config backups #staff-backups` (a channel only admins can see) → within the hour `data/backups/bot-<today>.db` exists in the file manager and the first weekly copy is posted to the channel.
- [ ] **Step 6: Keep it online:** P1 confirms the 13-day login reminder; if the panel supports sub-users, add P2. Agree in the staff channel that anyone who sees the bot offline pings P1.
- [ ] **Step 7: Restore drill** (documented): download the latest backup, stop the server, upload it as `data/bot.db`, delete `data/bot.db-wal` and `data/bot.db-shm`, start, `/config view` shows the backed-up settings.
- [ ] **Step 8: Finish `docs/deployment.md`:** account and 2FA, the login rule, deploying a release, logs (panel console), backups and restore, rotating the token, and moving to another host (plan B in spec §10.1: any Linux machine with Node.js 24, the same release zip, `.env` and latest backup).
- [ ] **Step 9: Commit** `docs: complete the Wispbyte deployment guide`.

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
- [ ] **Step 2: Run the checklist on the test server** against the production build (`npm run build && npm start` locally). P1 runs the P2 features and P2 runs the P1 features, so each person tests code they did not write. File an issue per failure; fix on branches as usual.
- [ ] **Step 3: Run the checklist items marked "real server"** after D1.
- [ ] **Step 4: Tag the release:** `git tag v1.0.0 && git push origin v1.0.0`.
- [ ] **Step 5: Commit** `docs: add QA checklist`.

---

## Phase 3 exit criteria

- [ ] Bot online 24/7 on the Wispbyte free plan against the real server, at zero cost.
- [ ] Daily backups run, the weekly off-site copy arrives, and a restore was tested.
- [ ] All docs complete; the commands-doc test passes.
- [ ] QA checklist passed; `v1.0.0` tagged.
