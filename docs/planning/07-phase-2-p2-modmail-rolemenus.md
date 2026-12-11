# Phase 2 (P2) — Modmail Tickets, Role Menus and Database Backups Implementation Plan

> **How to read this plan:** do the tasks in the order shown. Each step is a checkbox (`- [ ]`) you tick as you go. Every task names its owner, P1 or P2. Read [01-design-spec.md](01-design-spec.md) and [02-roadmap.md](02-roadmap.md) first.

**Goal:** Members can talk privately to staff by DMing the bot (each conversation becomes a ticket channel), and admins can publish button menus for self-assignable roles. The bot also backs up its own database every day, because the Wispbyte host has no cron (spec §10).

**Architecture:** Two features, each with a repository, pure message builders (tested) and thin Discord handlers, plus a scheduled backup job. Modmail hands DMs from non-members to `ctx.services.appeals.offerAppeal` (F5 contract; P1 implements it in E2, the stub returns `false` until then). Role menus reuse `checkAssignableRole` from A7.

**Tech Stack:** As in Phase 0.

**Spec:** [01-design-spec.md](01-design-spec.md) (§8.8, §8.10, §10)

**Owner:** P2 for every task. Runs in parallel with the Phase 2 P1 plan.

## Global Constraints

- All code, docs and bot-visible text are in English.
- One open ticket per user. The ticket row is created **synchronously before** any `await` that creates the channel, so a double click cannot open two tickets.
- Staff messages starting with `//` are internal and never relayed.
- Ticket channel name `ticket-<id>`; visible only to `modRoleIds`, `adminRoleIds` and the bot.
- Max 25 roles per menu, 5 buttons per row; role-menu button custom ID `rolemenu:<menuId>:<roleId>`.
- Role assignability is checked when a role is added **and** on every click.
- Replies to members are ephemeral, except relayed modmail messages.
- Backups: one file per UTC day named `bot-YYYY-MM-DD.db` in `<folder of DATABASE_PATH>/backups`, 7 kept, weekly off-site upload only when the file is ≤ 8 MB.

## Review Focus

- The user DMs the bot after staff deleted the ticket channel by hand → ticket closed, user told to send a new message → MM1 test.
- A banned user (not a member) DMs the bot → handed to appeals, no ticket → MM1 test.
- A staff message starting with `//` is not relayed; a user with closed DMs makes the bot tell staff → MM2 tests.
- A role in a published menu later gains dangerous permissions or is moved above the bot → click refused → R1 test.
- Clicking "Open ticket" twice → one ticket → MM1 test.
- The bot restarts several times in one day: still exactly one backup for that day, and a day missed while offline is backed up at the next check → B1 tests.

---

### Task MM1: Tickets repository, DM intake and ticket opening

**Files:**
- Create: `src/db/repositories/tickets.ts`, `src/features/modmail/messages.ts`, `src/features/modmail/intake.ts`, `src/features/modmail/open-ticket.ts`, `src/features/modmail/modmail-command.ts`, `src/features/modmail/index.ts`
- Modify: `src/features/index.ts`, `docs/commands.md` (section "Modmail")
- Test: `tests/db/tickets.test.ts`, `tests/features/modmail/messages.test.ts`, `tests/features/modmail/intake.test.ts`

**Interfaces:**
- Consumes: `tickets` table (F8), `ctx.services.appeals.offerAppeal` / `ctx.services.logs` (F5), `ctx.cases.countByTarget` (F10), `customId` (F5), `truncate` (F3).
- Produces:

```ts
export interface Ticket { id: number; userId: string; channelId: string | null; status: "open" | "closed"; openedAt: Date; closedAt: Date | null; closedBy: string | null; closeReason: string | null }
export class TicketsRepository {
  constructor(db: AppDatabase);
  create(userId: string, now?: Date): Ticket;                 // status open, channelId null
  setChannel(id: number, channelId: string): void;
  findOpenByUser(userId: string): Ticket | null;
  findOpenByChannel(channelId: string): Ticket | null;
  close(id: number, c: { closedBy: string; reason: string; now?: Date }): Ticket | null;  // null when already closed
}

export function ticketChannelName(id: number): string;        // "ticket-<id>"
export function buildOpenPrompt(): MessageCreateOptions;      // text + buttons customId("modmail","open") "Open ticket" (primary), customId("modmail","cancel") "Cancel" (secondary)
export function buildTicketHeader(i: { ticketId: number; userId: string; accountCreatedAt: Date; joinedAt: Date | null; caseCount: number }): EmbedBuilder;
export function buildUserRelayEmbed(i: { userTag: string; avatarUrl: string; content: string; attachmentUrls: string[] }): EmbedBuilder;

export type IntakeOutcome = "appeal_offered" | "not_member" | "disabled" | "relayed" | "ticket_gone" | "prompted";
export interface IntakeDeps {
  isMember(userId: string): Promise<boolean>;
  offerAppeal(user: User): Promise<boolean>;
  relayToChannel(channelId: string, embed: EmbedBuilder): Promise<boolean>;   // false when the channel no longer exists
  reply(text: string | MessageCreateOptions): Promise<void>;
}
export function handleDirectMessage(ctx: BotContext, msg: { author: User; content: string; attachmentUrls: string[] }, deps: IntakeDeps, pending: PendingMessages): Promise<IntakeOutcome>;
export class PendingMessages { set(userId: string, m: { content: string; attachmentUrls: string[] }, now?: number): void; take(userId: string, now?: number): { content: string; attachmentUrls: string[] } | null } // 10-minute TTL
```

- `handleDirectMessage` order: not a member → `offerAppeal` true → `"appeal_offered"`, false → reply `You are not a member of the server.` → `"not_member"`; modmail disabled → reply `Modmail is not enabled on this server.` → `"disabled"`; open ticket → relay; relay false → close it (`closedBy: "system"`, reason `Channel deleted`) and reply `Your previous ticket was closed. Send a new message to open a new one.` → `"ticket_gone"`; relayed → `"relayed"`; no ticket → store in `pending`, send `buildOpenPrompt()` → `"prompted"`.
- Prompt text: `Do you want to open a ticket with the staff team? Your message will be sent once the ticket is open.`
- `modmail:open` (DM button): open ticket exists → `You already have an open ticket.`; create the row first, then create the channel in `modmail.categoryId` with overwrites (deny `@everyone` ViewChannel; allow mod/admin roles and the bot ViewChannel, SendMessages, ReadMessageHistory, AttachFiles), `setChannel`, post the header and the pending message, log `Ticket #<id> opened` to the tickets log, and update the prompt to `Your ticket has been opened. Staff will reply here.` with no buttons. Missing/invalid category → close the row (reason `Setup error`) and reply `Modmail is not set up correctly. Please contact a moderator.`
- `modmail:cancel` → update the prompt to `No ticket was opened.` with no buttons.
- `/modmail setup category` (admin, category channel only) → `modmail.categoryId`, `enabled: true`; `/modmail disable`; `/modmail anonymous enabled`.

- [ ] **Step 1: Write failing repository tests** — `create` then `findOpenByUser` finds it; after `close` it is gone from both `findOpenBy…`; `close` twice → `null` the second time; `setChannel` then `findOpenByChannel` finds it.
- [ ] **Step 2: Write failing message tests** — `ticketChannelName(12)` → `"ticket-12"`; prompt has two buttons with IDs `modmail:open` / `modmail:cancel`; header has fields `User`, `Account created`, `Joined server`, `Previous cases`; relay embed description truncated to 4096 and an `Attachments` field only when URLs exist.
- [ ] **Step 3: Write failing intake tests**

```ts
function deps(o: Partial<IntakeDeps> = {}): IntakeDeps & { replies: unknown[] } {
  const replies: unknown[] = [];
  return { replies, isMember: async () => true, offerAppeal: async () => false, relayToChannel: async () => true, reply: async (t) => { replies.push(t); }, ...o };
}
const user = { id: "u", tag: "user#0001", displayAvatarURL: () => "" } as unknown as User;
const enabledCtx = () => { const ctx = createTestContext(); ctx.config.update((s) => { s.modmail.enabled = true; s.modmail.categoryId = "cat"; }); return ctx; };

test("banned non-member is offered an appeal", async () => {
  const d = deps({ isMember: async () => false, offerAppeal: async () => true });
  expect(await handleDirectMessage(enabledCtx(), { author: user, content: "hi", attachmentUrls: [] }, d, new PendingMessages())).toBe("appeal_offered");
});
test("first message prompts and is kept", async () => {
  const pending = new PendingMessages();
  expect(await handleDirectMessage(enabledCtx(), { author: user, content: "help", attachmentUrls: [] }, deps(), pending)).toBe("prompted");
  expect(pending.take("u")?.content).toBe("help");
});
test("deleted ticket channel closes the ticket", async () => {
  const ctx = enabledCtx(); const repo = new TicketsRepository(ctx.db);
  const t = repo.create("u"); repo.setChannel(t.id, "gone");
  const d = deps({ relayToChannel: async () => false });
  expect(await handleDirectMessage(ctx, { author: user, content: "hello?", attachmentUrls: [] }, d, new PendingMessages())).toBe("ticket_gone");
  expect(repo.findOpenByUser("u")).toBeNull();
});
test("disabled modmail", async () => {
  expect(await handleDirectMessage(createTestContext(), { author: user, content: "x", attachmentUrls: [] }, deps(), new PendingMessages())).toBe("disabled");
});
test("pending message expires after 10 minutes", () => {
  const p = new PendingMessages(); p.set("u", { content: "a", attachmentUrls: [] }, 0);
  expect(p.take("u", 600_001)).toBeNull();
});
```

Also test the open-ticket guard: export `reserveTicket(repo: TicketsRepository, userId: string): Ticket | null` (returns `null` when one is already open) and assert calling it twice returns a ticket then `null`.

- [ ] **Step 4: Run** → FAIL.
- [ ] **Step 5: Implement** repository, builders, intake, `reserveTicket`, open/cancel button handler (component prefix `modmail`, access `everyone`), the `messageCreate` DM handler (only `channel.type === ChannelType.DM`, skip bots) and `/modmail`; register `modmailFeature`.
- [ ] **Step 6: Run** `npm run check` → PASS.
- [ ] **Step 7: Manual check:** `/modmail setup <category>`; DM the bot from the target account → prompt → Open ticket → channel appears with header and the first message; a second DM appears in the channel.
- [ ] **Step 8: Commit** `feat: add modmail intake and ticket opening`.

---

### Task MM2: Staff relay, closing and transcripts

**Files:**
- Create: `src/features/modmail/staff-relay.ts`, `src/features/modmail/transcript.ts`, `src/features/modmail/ticket-command.ts`
- Modify: `src/features/modmail/index.ts`, `src/features/modmail/messages.ts`, `docs/commands.md`
- Test: `tests/features/modmail/staff-relay.test.ts`, `tests/features/modmail/transcript.test.ts`

**Interfaces:**
- Consumes: `TicketsRepository` (MM1), `ctx.services.logs.send("tickets", …)` (F5).
- Produces:
  - `isInternalNote(content: string): boolean` — trimmed content starts with `//`.
  - `buildStaffRelayPayload(i: { content: string; staffName: string; anonymous: boolean; attachmentUrls: string[] }): MessageCreateOptions` — embed author `Staff Team` when anonymous, else `staffName`; description = content (truncated 4096); `Attachments` field when present.
  - `relayStaffMessage(ctx: BotContext, msg: { channelId: string; authorIsBot: boolean; content: string; staffName: string; attachmentUrls: string[] }, deps: { sendDm(userId: string, p: MessageCreateOptions): Promise<boolean>; react(emoji: string): Promise<void>; notice(text: string): Promise<void> }): Promise<"ignored" | "internal" | "delivered" | "failed">` — not a ticket channel or bot author → `"ignored"`; internal note → `"internal"`; DM ok → react `✅` → `"delivered"`; DM failed → react `❌` and notice `Could not deliver the message: the user has DMs closed or has blocked the bot.` → `"failed"`.
  - `buildTranscript(t: { ticket: Ticket; userTag: string; closedByTag: string; reason: string }, messages: { createdAt: Date; authorTag: string; authorId: string; content: string; attachmentUrls: string[] }[]): string` — header lines `Ticket #<id> with <userTag> (<userId>)`, `Opened: <ISO>`, `Closed: <ISO> by <closedByTag>`, `Reason: <reason>`, a blank line, then one line per message oldest first: `[<ISO>] <tag> (<id>): <content>` with ` [attachments: <url>, <url>]` appended when present.
  - `/ticket close reason?` (moderator) — outside a ticket channel → `UserFacingError("This command can only be used in a ticket channel.")`; fetches up to 1000 messages (pages of 100), builds the transcript, sends a tickets-log embed `Ticket #<id> closed` (user, closed by, reason) with `ticket-<id>.txt`, DMs the user `Your ticket has been closed. Reason: <reason>. Send a new message if you need more help.`, closes the row, replies `Closing this ticket in 5 seconds.`, deletes the channel after 5 s. Default reason `No reason provided`.

- [ ] **Step 1: Write failing tests**

```ts
test.each([["// note", true], ["  //x", true], ["hi // there", false]])("internal %j", (c, r) => expect(isInternalNote(c)).toBe(r));
test("anonymous signature", () => {
  expect(buildStaffRelayPayload({ content: "hi", staffName: "Alice", anonymous: true, attachmentUrls: [] }).embeds?.[0]).toMatchObject({ data: { author: { name: "Staff Team" } } });
});
test("relay results", async () => {
  const ctx = createTestContext(); const repo = new TicketsRepository(ctx.db);
  const t = repo.create("u"); repo.setChannel(t.id, "chan");
  const d = { sendDm: vi.fn().mockResolvedValue(true), react: vi.fn(), notice: vi.fn() };
  const m = (content: string, channelId = "chan") => ({ channelId, authorIsBot: false, content, staffName: "Alice", attachmentUrls: [] });
  expect(await relayStaffMessage(ctx, m("hi", "other"), d)).toBe("ignored");
  expect(await relayStaffMessage(ctx, m("// internal"), d)).toBe("internal");
  expect(await relayStaffMessage(ctx, m("hello"), d)).toBe("delivered");
  d.sendDm.mockResolvedValue(false);
  expect(await relayStaffMessage(ctx, m("hello"), d)).toBe("failed");
  expect(d.notice).toHaveBeenCalledWith("Could not deliver the message: the user has DMs closed or has blocked the bot.");
});
test("transcript format", () => {
  const ticket = { id: 3, userId: "u", channelId: "c", status: "open", openedAt: new Date("2026-01-01T00:00:00Z"), closedAt: null, closedBy: null, closeReason: null } as Ticket;
  const text = buildTranscript({ ticket, userTag: "user", closedByTag: "mod", reason: "solved" }, [
    { createdAt: new Date("2026-01-01T00:01:00Z"), authorTag: "user", authorId: "u", content: "help", attachmentUrls: ["https://cdn/x.png"] },
  ]);
  expect(text).toContain("Ticket #3 with user (u)");
  expect(text).toContain("Reason: solved");
  expect(text).toContain("[2026-01-01T00:01:00.000Z] user (u): help [attachments: https://cdn/x.png]");
});
```

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** the relay, the guild `messageCreate` handler that calls it, the transcript and `/ticket close`.
- [ ] **Step 4: Run** `npm run check` → PASS.
- [ ] **Step 5: Manual check:** reply in the ticket channel → user gets it signed "Staff Team"; `// note` → not delivered; `/ticket close solved` → transcript in tickets log, user DM, channel deleted after 5 s; next DM from the user opens a new prompt.
- [ ] **Step 6: Commit** `feat: relay staff replies and close tickets with transcripts`.

---

### Task R1: Role menus

**Files:**
- Create: `src/db/repositories/role-menus.ts`, `src/features/rolemenus/messages.ts`, `src/features/rolemenus/rolemenu-command.ts`, `src/features/rolemenus/rolemenu-button.ts`, `src/features/rolemenus/index.ts`
- Modify: `src/features/index.ts`, `docs/commands.md` (section "Role menus")
- Test: `tests/db/role-menus.test.ts`, `tests/features/rolemenus/messages.test.ts`, `tests/features/rolemenus/rolemenu-button.test.ts`

**Interfaces:**
- Consumes: `role_menus` / `role_menu_items` tables (F8), `checkAssignableRole`, `ROLE_CHECK_MESSAGES` (A7), `customId`, `ComponentHandler` (F5).
- Produces:

```ts
export interface RoleMenuItem { roleId: string; label: string; emoji: string | null; position: number }
export interface RoleMenu { id: number; channelId: string; messageId: string | null; title: string; description: string | null; createdAt: Date; items: RoleMenuItem[] }
export const MAX_MENU_ROLES = 25;
export class RoleMenusRepository {
  constructor(db: AppDatabase);
  create(i: { channelId: string; title: string; description?: string | null }): RoleMenu;
  get(id: number): RoleMenu | null;                 // items sorted by position
  list(): RoleMenu[];
  addItem(menuId: number, i: { roleId: string; label: string; emoji?: string | null }): RoleMenu;  // position = current count
  removeItem(menuId: number, roleId: string): boolean;
  setMessage(menuId: number, messageId: string): void;
  delete(menuId: number): void;                      // items removed by cascade
}
export function buildRoleMenuMessage(menu: RoleMenu): { embeds: EmbedBuilder[]; components: ActionRowBuilder<ButtonBuilder>[] };
export const roleMenuButton: ComponentHandler;      // prefix "rolemenu", access "everyone"
```

- Errors (exact): unknown menu `Role menu #<id> not found.`; 26th role `A role menu can hold at most 25 roles.`; duplicate `That role is already in this menu.`; empty publish `Add at least one role before publishing.`; label longer than 80 chars `Labels can be at most 80 characters.`.
- `buildRoleMenuMessage`: embed title = menu title, description = menu description (if any); buttons in item order, 5 per row, style Secondary, label, emoji when set, custom ID `rolemenu:<menuId>:<roleId>`.
- `/rolemenu create title description? channel` replies `Role menu #<id> created. Add roles with /rolemenu add, then /rolemenu publish.`; `add menu role label emoji?` validates with `checkAssignableRole` (reply the matching `ROLE_CHECK_MESSAGES` text as a `UserFacingError`); `remove`; `publish` (edits the existing message, or sends a new one when it was deleted, then `setMessage`); `delete` (deletes the message, ignoring errors, then the row); `list` (`#<id> <title> · <n> roles · <#channel>` or `No role menus yet.`). All admin, `ManageRoles` default permission.
- Button: menu or item missing → `This option is no longer available.`; role deleted or `checkAssignableRole` not ok → `This role can no longer be assigned. Please tell a moderator.`; member has the role → remove → `Removed <@&id>.`; else add → `Added <@&id>.`.

- [ ] **Step 1: Write failing tests**

```ts
let repo: RoleMenusRepository;
beforeEach(() => { repo = new RoleMenusRepository(createDatabase(":memory:").db); });
test("items keep order and cap at 25", () => {
  const m = repo.create({ channelId: "c", title: "Colors" });
  for (let i = 0; i < 25; i++) repo.addItem(m.id, { roleId: `r${i}`, label: `R${i}` });
  expect(repo.get(m.id)?.items.map((x) => x.roleId).slice(0, 3)).toEqual(["r0", "r1", "r2"]);
  expect(() => repo.addItem(m.id, { roleId: "r25", label: "x" })).toThrow("A role menu can hold at most 25 roles.");
});
test("duplicate role", () => {
  const m = repo.create({ channelId: "c", title: "t" });
  repo.addItem(m.id, { roleId: "r", label: "R" });
  expect(() => repo.addItem(m.id, { roleId: "r", label: "R" })).toThrow("That role is already in this menu.");
});
test("delete cascades", () => {
  const m = repo.create({ channelId: "c", title: "t" }); repo.addItem(m.id, { roleId: "r", label: "R" });
  repo.delete(m.id);
  expect(repo.get(m.id)).toBeNull();
});
test("seven roles make rows of 5 and 2", () => {
  const m = repo.create({ channelId: "c", title: "t" });
  for (let i = 0; i < 7; i++) repo.addItem(m.id, { roleId: `r${i}`, label: `R${i}` });
  const msg = buildRoleMenuMessage(repo.get(m.id)!);
  expect(msg.components.map((row) => row.components.length)).toEqual([5, 2]);
  expect(msg.components[0]!.components[0]!.toJSON()).toMatchObject({ custom_id: `rolemenu:${m.id}:r0`, label: "R0" });
});
```

Button tests (fake interaction with `guild.roles.cache.get`, `guild.members.me.roles.highest.position`, `member.roles.cache.has/add/remove`): toggle adds then removes; a role that now has `ManageMessages` → `This role can no longer be assigned. Please tell a moderator.` and `add` not called; a role removed from the menu → `This option is no longer available.`.

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement**; register `roleMenusFeature`.
- [ ] **Step 4: Run** `npm run check` → PASS.
- [ ] **Step 5: Manual check:** create a menu with two roles, publish, click both as the target account, then `/rolemenu add` a third role and publish again → the same message updates.
- [ ] **Step 6: Commit** `feat: add role menus`.

---

### Task B1: Database backups

The hosting has no cron, so the bot backs itself up (spec §10).

**Files:**
- Create: `src/db/backup.ts`, `src/features/backups/backup-job.ts`, `src/features/backups/index.ts`
- Modify: `src/services/settings-schema.ts` (add `backups`), `src/features/config/config-command.ts` and `src/features/config/format.ts` (add `/config backups`), `src/features/index.ts`, `docs/commands.md`
- Test: `tests/db/backup.test.ts`, `tests/features/backups/backup-job.test.ts`

**Interfaces:**
- Consumes: `AppDatabase` (F8; the raw better-sqlite3 handle is `db.$client`), `KvStore` (F8), `Job` (F4), `ConfigService` (F9), `Env.DATABASE_PATH` (F2), `ctx.services.logs` (F5).
- Produces:

```ts
// src/db/backup.ts
export const BACKUP_KEEP = 7;
export const BACKUP_UPLOAD_MAX_BYTES = 8 * 1024 * 1024;
export function backupFileName(date: Date): string;                  // UTC date: "bot-2026-01-31.db"
export function selectBackupsToDelete(files: string[], keep: number): string[]; // only names matching /^bot-\d{4}-\d{2}-\d{2}\.db$/, newest kept
export function runBackup(sqlite: Database.Database, dir: string, now: Date, keep?: number): Promise<string>; // creates dir, skips if today's file exists, sqlite.backup(path), prunes, returns the path

// src/features/backups/backup-job.ts
export interface BackupDeps { dir: string; now(): Date; upload(filePath: string): Promise<void> }
export function runBackupCycle(ctx: BotContext, deps: BackupDeps): Promise<{ created: boolean; uploaded: boolean }>;
export function createBackupJob(deps: BackupDeps): Job<BotContext>;   // name "database-backup", intervalMs 3_600_000
```

- Settings: add `backups: { channelId: string | null }` (default `null`, use `.prefault({})`). Adding a field needs no migration: settings are one JSON document with defaults.
- `runBackupCycle`: run `runBackup` (an hourly check makes a missed day get backed up soon after the bot comes back, and the "skip if today's file exists" rule prevents duplicates). Then, when `backups.channelId` is set and the KV key `backup:lastUpload` is missing or older than 7 days, upload the newest backup if it is ≤ `BACKUP_UPLOAD_MAX_BYTES` and store the time in KV; if it is bigger, send a moderation-log embed `Backup too large to upload` with its size, and store the time anyway so the warning is weekly, not hourly. Any error is logged, never thrown.
- `upload` in production sends the file to `backups.channelId` with the message `Weekly database backup (<file name>).`.
- The feature registers no job when `DATABASE_PATH` is `":memory:"`. Backup folder: `join(dirname(env.DATABASE_PATH), "backups")`.
- `/config backups channel?`: sets or clears `backups.channelId`; replies `Backup channel set to <#id>.` or `Backup channel cleared.`; `formatSettingsEmbed` gains a field `Backup channel`.

- [ ] **Step 1: Write failing tests**

```ts
test("file name uses the UTC date", () => {
  expect(backupFileName(new Date("2026-01-31T23:30:00Z"))).toBe("bot-2026-01-31.db");
});
test("keeps the newest files and ignores others", () => {
  const files = ["bot-2026-01-01.db", "bot-2026-01-03.db", "notes.txt", "bot-2026-01-02.db"];
  expect(selectBackupsToDelete(files, 2)).toEqual(["bot-2026-01-01.db"]);
});
test("runBackup makes a readable copy once per day", async () => {
  const dir = mkdtempSync(join(tmpdir(), "modbot-"));
  const { db, close } = createDatabase(join(dir, "bot.db"));
  new CasesRepository(db).create({ type: "warn", targetId: "u", moderatorId: "m" });
  const now = new Date("2026-02-01T10:00:00Z");
  const path = await runBackup(db.$client, join(dir, "backups"), now);
  await runBackup(db.$client, join(dir, "backups"), now);
  expect(readdirSync(join(dir, "backups"))).toEqual(["bot-2026-02-01.db"]);
  const copy = createDatabase(path);
  expect(new CasesRepository(copy.db).countByTarget("u")).toBe(1);
  copy.close(); close(); rmSync(dir, { recursive: true, force: true });
});
test("prunes to 7 files", async () => { /* run on 9 different days → 7 files remain, the 2 oldest are gone */ });
```

```ts
// backup-job.test.ts — use a temp file database in createTestContext({ db }) and a vi.fn() upload
test("uploads weekly only when a channel is set", async () => {
  // no channel → uploaded false; set channel → uploaded true; run again 1 day later → false; 8 days later → true
});
test("too large backup is reported, not uploaded", async () => {
  // upload never called; logs.send called with "moderation"; a second run the same day sends nothing
});
test("errors never escape", async () => {
  // deps.upload rejects → runBackupCycle resolves
});
```

- [ ] **Step 2: Run** `npx vitest run tests/db/backup.test.ts tests/features/backups` → FAIL.
- [ ] **Step 3: Implement** `src/db/backup.ts`. Hint: better-sqlite3's `sqlite.backup(destinationPath)` returns a promise and is safe while the bot keeps writing.
- [ ] **Step 4: Implement** the job, the settings field and `/config backups`; register `backupsFeature`.
- [ ] **Step 5: Run** `npm run check` → PASS.
- [ ] **Step 6: Manual check:** start the bot locally → `data/backups/bot-<today>.db` appears; `/config backups #staff-backups` → the file is posted within the hour (temporarily set `intervalMs` to 10 000 to test, then revert).
- [ ] **Step 7: Commit** `feat: add daily database backups with weekly off-site copy`.

---

## Phase 2 (P2) exit criteria

- [ ] Full modmail round trip (open, relay both ways, internal notes, close with transcript) works on the test server.
- [ ] Role menus publish, update and toggle roles; dangerous roles are refused.
- [ ] Daily backups appear in `data/backups/`, and the weekly copy reaches the backup channel.
- [ ] `docs/commands.md` sections "Modmail" and "Role menus", and `/config backups`, complete.
