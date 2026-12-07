# Phase 1 (P1) — Moderation Commands, Cases and Logging Implementation Plan

> **How to read this plan:** do the tasks in the order shown. Each step is a checkbox (`- [ ]`) you tick as you go. Every task names its owner, P1 or P2. Read [01-design-spec.md](01-design-spec.md) and [02-roadmap.md](02-roadmap.md) first.

**Goal:** Moderators can warn, time out, kick, ban (permanent or temporary), unban, add notes, purge, set slowmode and browse case history; every action and server event is logged to the configured channels.

**Architecture:** A real `ModerationService` replaces the stub from F5. It talks to Discord only through a `GuildGateway` adapter, so it is unit-tested with a fake. `ChannelLogService` replaces the stub `LogService`. Commands do the hierarchy check, call the service and reply. Event formatters are pure functions.

**Tech Stack:** As in Phase 0.

**Spec:** [01-design-spec.md](01-design-spec.md) (§7, §8.1–8.3)

**Owner:** P1 for every task. Runs in parallel with the Phase 1 P2 plan.

## Global Constraints

- All code, docs and bot-visible text are in English.
- `ModerationService` does not check role hierarchy; every command calls `assertCanModerate` first.
- Discord action first, case second: if the Discord call throws, no case is created.
- Kick and ban DM the target **before** the action. A failed DM never blocks an action.
- Timeout range 1 minute – 28 days; temp-ban range 1 minute – 365 days; purge 1–100; slowmode 0–6 hours.
- Moderator replies are ephemeral; the public record is the moderation log.
- Embed field values go through `truncate()` (1024).
- `moderatorId` is the bot's user ID for automatic actions and `"unknown"` when an external action's executor cannot be read.

## Review Focus

- Target with DMs closed: the punishment and case still happen → M1 test "DM closed".
- Target who left the server: warn/timeout/kick give a clear error, ban by ID works without DM → M1 tests.
- Temp ban that expired while the bot was offline, or was lifted manually before expiry → M6 tests.
- A ban made by the bot must not be recorded twice when the `guildBanAdd` event arrives → M6 test.
- Deleted or edited message that was not in the cache (partial) → log says content unavailable, no crash → M7 tests.

---

### Task M1: Guild gateway and ModerationService

**Files:**
- Create: `src/features/moderation/gateway.ts`, `src/features/moderation/moderation-service.ts`, `src/features/moderation/dm.ts`, `src/features/moderation/bot-actions.ts`, `tests/helpers/fake-gateway.ts`
- Modify: `src/core/services.ts` (add `buildServices`)
- Test: `tests/features/moderation/moderation-service.test.ts`, `tests/features/moderation/dm.test.ts`

**Interfaces:**
- Consumes: `ModerationService`, `ModerationInput`, `LogService` (F5); `CasesRepository`, `Case` (F10); `ConfigService` (F9); `formatDuration`, `MINUTE`, `DAY` (F7); `UserFacingError` (F3).
- Produces:

```ts
// gateway.ts
export interface GuildGateway {
  readonly botId: string;
  readonly guildName: string;
  isMember(userId: string): Promise<boolean>;
  isBanned(userId: string): Promise<boolean>;
  timeout(userId: string, durationMs: number | null, reason: string): Promise<void>;
  kick(userId: string, reason: string): Promise<void>;
  ban(userId: string, reason: string, deleteMessageSeconds: number): Promise<void>;
  unban(userId: string, reason: string): Promise<void>;
  sendDm(userId: string, payload: MessageCreateOptions): Promise<boolean>; // false when DMs are closed or the user is unreachable
}
export function createDiscordGateway(client: Client, guildId: string): GuildGateway;

// bot-actions.ts — remembers bans/unbans the bot itself made, for 15 seconds
export class BotActionTracker { mark(kind: "ban" | "unban", userId: string, now?: number): void; consume(kind: "ban" | "unban", userId: string, now?: number): boolean }
export const botActions: BotActionTracker;

// dm.ts
export function buildPunishmentDm(c: Case, guildName: string, opts: { appealsEnabled: boolean }): MessageCreateOptions;

// moderation-service.ts
export class DefaultModerationService implements ModerationService {
  constructor(deps: { gateway: GuildGateway; cases: CasesRepository; logs: LogService; config: ConfigService; tracker: BotActionTracker; onWarn?: (c: Case) => Promise<void> });
  setOnWarn(fn: (c: Case) => Promise<void>): void;
}

// services.ts
export function buildServices(deps: { client: Client; env: Env; logger: Logger; config: ConfigService; cases: CasesRepository }): Services;
```

- Error messages (exact): non-member for warn/timeout/untimeout/kick → `"That user is not a member of this server."`; timeout out of range → `"Timeout duration must be between 1 minute and 28 days."`; ban duration out of range → `"Ban duration must be between 1 minute and 365 days."`; already banned → `"That user is already banned."`; unban of non-banned → `"That user is not banned."`.
- DM titles (exact): warn `You were warned in <guild>`, timeout `You were timed out in <guild>`, untimeout `Your timeout was removed in <guild>`, kick `You were kicked from <guild>`, ban `You were banned from <guild>`. Fields `Reason`, `Duration` (only when `durationMs`), footer `Case #<id>`. A ban DM with `appealsEnabled` adds a button labelled `Appeal` with `customId("appeal", "open")`. `note` and `unban` send no DM.
- `ban` and `unban` call `tracker.mark(...)` before the Discord call. `unban` calls `cases.deactivateActiveBans(targetId)`.
- Every successful action calls `logs.logCase(case)`; `warn` then awaits `onWarn(case)` if set.

- [ ] **Step 1: Write the fake gateway** `tests/helpers/fake-gateway.ts`: `class FakeGateway implements GuildGateway` with `members: Set<string>`, `bans: Set<string>`, `dmOpen = true`, `calls: string[]` (e.g. `"dm:u1"`, `"kick:u1"`), and `failNext?: Error` thrown by the next action.
- [ ] **Step 2: Write failing tests**

```ts
let gw: FakeGateway; let ctx: BotContext; let logs: { logCase: Mock; send: Mock }; let svc: DefaultModerationService;
beforeEach(() => {
  gw = new FakeGateway(); gw.members.add("u1");
  ctx = createTestContext();
  logs = { logCase: vi.fn(), send: vi.fn() };
  svc = new DefaultModerationService({ gateway: gw, cases: ctx.cases, logs, config: ctx.config, tracker: new BotActionTracker() });
});

test("warn creates a case, DMs and logs", async () => {
  const c = await svc.warn({ targetId: "u1", moderatorId: "m1", reason: "spam" });
  expect(c).toMatchObject({ type: "warn", reason: "spam" });
  expect(gw.calls).toContain("dm:u1");
  expect(logs.logCase).toHaveBeenCalledWith(c);
});
test("no DM when dmOnPunish is off", async () => {
  ctx.config.update((s) => { s.dmOnPunish = false; });
  await svc.warn({ targetId: "u1", moderatorId: "m1" });
  expect(gw.calls).not.toContain("dm:u1");
});
test("DM closed still punishes", async () => {
  gw.dmOpen = false;
  await svc.kick({ targetId: "u1", moderatorId: "m1" });
  expect(gw.calls).toContain("kick:u1");
  expect(ctx.cases.countByTarget("u1")).toBe(1);
});
test("kick DMs before kicking", async () => {
  await svc.kick({ targetId: "u1", moderatorId: "m1" });
  expect(gw.calls.indexOf("dm:u1")).toBeLessThan(gw.calls.indexOf("kick:u1"));
});
test("warn on non-member fails", async () => {
  await expect(svc.warn({ targetId: "ghost", moderatorId: "m1" })).rejects.toThrow("That user is not a member of this server.");
});
test("ban by id for non-member skips DM", async () => {
  const c = await svc.ban({ targetId: "ghost", moderatorId: "m1" });
  expect(c.type).toBe("ban");
  expect(gw.calls).not.toContain("dm:ghost");
});
test("already banned", async () => {
  gw.bans.add("u1");
  await expect(svc.ban({ targetId: "u1", moderatorId: "m1" })).rejects.toThrow("That user is already banned.");
});
test("timeout range", async () => {
  await expect(svc.timeout({ targetId: "u1", moderatorId: "m1", durationMs: 29 * DAY })).rejects.toThrow("Timeout duration must be between 1 minute and 28 days.");
  expect(ctx.cases.countByTarget("u1")).toBe(0);
});
test("failed Discord call creates no case", async () => {
  gw.failNext = new Error("Missing Permissions");
  await expect(svc.kick({ targetId: "u1", moderatorId: "m1" })).rejects.toThrow();
  expect(ctx.cases.countByTarget("u1")).toBe(0);
});
test("unban deactivates temp bans", async () => {
  await svc.ban({ targetId: "u1", moderatorId: "m1", durationMs: DAY });
  await svc.unban({ targetId: "u1", moderatorId: "m1" });
  expect(ctx.cases.listExpiredTempBans(new Date(Date.now() + 2 * DAY))).toHaveLength(0);
});
test("onWarn hook receives the case", async () => {
  const onWarn = vi.fn(); svc.setOnWarn(onWarn);
  const c = await svc.warn({ targetId: "u1", moderatorId: "m1" });
  expect(onWarn).toHaveBeenCalledWith(c);
});
```

`tests/features/moderation/dm.test.ts`: ban DM with `appealsEnabled: true` has one button whose `custom_id` is `"appeal:open"`; with `false` has no components; timeout DM has a `Duration` field `"1 hour"`; titles match the exact strings above. `BotActionTracker`: `consume` is true once after `mark`, false the second time, false after 15 s.

- [ ] **Step 3: Run** `npx vitest run tests/features/moderation` → FAIL.
- [ ] **Step 4: Implement** — `buildServices` passes the module singleton `botActions` as `tracker` (M6's event handlers read the same instance). Gateway wraps `guild.members.fetch`, `member.timeout`, `guild.members.kick`, `guild.bans.create/remove/fetch`, `client.users.send` inside try/catch), DM builder, tracker, service, and `buildServices`. Switch `src/index.ts` from `createStubServices()` to `buildServices(...)` (logs stay stub until M2).
- [ ] **Step 5: Run** → PASS.
- [ ] **Step 6: Commit** `feat: add moderation service with guild gateway`.

---

### Task M2: Log service and case embeds

**Files:**
- Create: `src/features/logging/log-service.ts`, `src/features/logging/case-embed.ts`
- Modify: `src/core/services.ts` (use `ChannelLogService`)
- Test: `tests/features/logging/case-embed.test.ts`, `tests/features/logging/log-service.test.ts`

**Interfaces:**
- Consumes: `LogService`, `LogKind`, `LogPayload` (F5); `Case` (F10); `truncate`, `Colors` (F3); `formatDuration` (F7).
- Produces:
  - `formatCaseEmbed(c: Case, opts: { botId: string; event?: "created" | "reason_updated" | "voided" }): EmbedBuilder` — title `Case #<id> | <Type>` (type capitalised, `untimeout` → `Timeout removed`), suffix ` (reason updated)` / ` (voided)`; colour: warn/timeout → warning, kick/ban → danger, unban/untimeout → success, note → info; fields `User` (`<@id> (id)`), `Moderator` (`Automod` when `moderatorId === botId`, `Unknown` when `"unknown"`, else `<@id>`), `Reason`, `Duration` (if set), `Expires` (`<t:unix:R>` if set); timestamp = `createdAt`.
  - `class ChannelLogService implements LogService { constructor(deps: { config: ConfigService; fetchChannel: (id: string) => Promise<SendableChannels | null>; botId: () => string; logger: Pick<Logger, "warn"> }) }` — unset channel → returns silently; fetch or send failure → `logger.warn`, never throws; default `allowedMentions: { parse: [] }` unless the payload gives one.

- [ ] **Step 1: Write failing tests**

```ts
const base: Case = { id: 12, type: "ban", targetId: "u1", moderatorId: "bot", reason: "raid", durationMs: 7 * DAY, expiresAt: new Date("2026-01-08"), active: true, createdAt: new Date("2026-01-01") };
test("case embed fields", () => {
  const e = formatCaseEmbed(base, { botId: "bot" }).toJSON();
  expect(e.title).toBe("Case #12 | Ban");
  expect(e.color).toBe(Colors.danger);
  expect(e.fields).toEqual(expect.arrayContaining([
    { name: "User", value: "<@u1> (u1)", inline: true },
    { name: "Moderator", value: "Automod", inline: true },
    { name: "Duration", value: "1 week", inline: true },
  ]));
});
test("voided suffix", () => expect(formatCaseEmbed({ ...base, type: "warn" }, { botId: "x", event: "voided" }).toJSON().title).toBe("Case #12 | Warn (voided)"));
test("long reason truncated", () => {
  const e = formatCaseEmbed({ ...base, reason: "r".repeat(2000) }, { botId: "x" }).toJSON();
  expect(e.fields?.find((f) => f.name === "Reason")?.value).toHaveLength(1024);
});
```

```ts
test("skips when channel unset", async () => {
  const fetchChannel = vi.fn();
  const svc = new ChannelLogService({ config: createTestContext().config, fetchChannel, botId: () => "b", logger: { warn: vi.fn() } });
  await svc.send("moderation", { embeds: [] });
  expect(fetchChannel).not.toHaveBeenCalled();
});
test("swallows send failures", async () => {
  const ctx = createTestContext(); ctx.config.update((s) => { s.logChannels.moderation = "123456789012345678"; });
  const warn = vi.fn();
  const svc = new ChannelLogService({ config: ctx.config, fetchChannel: async () => ({ send: async () => { throw new Error("Missing Access"); } }) as never, botId: () => "b", logger: { warn } });
  await expect(svc.send("moderation", { embeds: [] })).resolves.toBeUndefined();
  expect(warn).toHaveBeenCalled();
});
```

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement**; wire into `buildServices`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: add channel log service and case embeds`.

---

### Task M3: Moderation commands

**Files:**
- Create: `src/features/moderation/guard.ts`, `src/features/moderation/describe.ts`, `src/features/moderation/commands/{warn,timeout,untimeout,kick,ban,unban,note}.ts`, `src/features/moderation/index.ts`
- Modify: `src/features/index.ts`, `docs/commands.md` (section "Moderation")
- Test: `tests/features/moderation/describe.test.ts`, `tests/features/moderation/commands.test.ts`

**Interfaces:**
- Consumes: `checkHierarchy`, `HIERARCHY_MESSAGES`, `successEmbed` (F3); `parseDuration`, `MINUTE`, `DAY` (F7); `ctx.services.moderation` (M1).
- Produces:
  - `assertCanModerate(interaction: ChatInputCommandInteraction, targetId: string): Promise<void>` — fetches actor, target (null if not a member), bot member and owner ID from `interaction.guild`, throws `UserFacingError(HIERARCHY_MESSAGES[result])`.
  - `describeAction(c: Case): string` — `"<@u> has been warned."`, `"<@u> has been timed out for 1 hour."`, `"<@u>'s timeout has been removed."`, `"<@u> has been kicked."`, `"<@u> has been banned permanently."`, `"<@u> has been banned for 7 days."`, `"<@u> has been unbanned."`, `"Note added to <@u>."`.
  - `BAN_DELETE_CHOICES = { none: 0, "1h": 3_600, "1d": 86_400, "7d": 604_800 } as const`
  - Commands (all access `moderator`, `setDefaultMemberPermissions(ModerateMembers)` except ban/unban `BanMembers` and kick `KickMembers`): options exactly as spec §8.2; `reason` max length 512. Each defers ephemerally, runs `assertCanModerate` (not for `unban` and `note`), calls the service, then `editReply` with `successEmbed("Case #<id>", describeAction(c))`.
  - Invalid duration → `UserFacingError("Invalid duration. Use a format like 10m, 1h30m or 7d.")`. Range errors come from the service.
  - `user_id` option for `/unban` must match the snowflake regex, else `UserFacingError("That is not a valid user ID.")`.

- [ ] **Step 1: Write failing tests**

```ts
const c = (o: Partial<Case>): Case => ({ id: 1, type: "warn", targetId: "u", moderatorId: "m", reason: "r", durationMs: null, expiresAt: null, active: true, createdAt: new Date(), ...o });
test.each([
  [c({}), "<@u> has been warned."],
  [c({ type: "timeout", durationMs: HOUR }), "<@u> has been timed out for 1 hour."],
  [c({ type: "ban" }), "<@u> has been banned permanently."],
  [c({ type: "ban", durationMs: 7 * DAY }), "<@u> has been banned for 1 week."],
  [c({ type: "untimeout" }), "<@u>'s timeout has been removed."],
])("describe %#", (k, text) => expect(describeAction(k)).toBe(text));
```

```ts
vi.mock("../../../src/features/moderation/guard", () => ({ assertCanModerate: vi.fn() }));
test("/timeout rejects bad duration before calling the service", async () => {
  const ctx = createTestContext(); ctx.services.moderation.timeout = vi.fn();
  const i = fakeChatInput({ commandName: "timeout", options: { user: { id: "u" }, duration: "soon" } });
  await expect(timeoutCommand.execute(i as never, ctx)).rejects.toThrow("Invalid duration. Use a format like 10m, 1h30m or 7d.");
  expect(ctx.services.moderation.timeout).not.toHaveBeenCalled();
});
test("/ban maps delete_messages and duration", async () => {
  const ctx = createTestContext(); const ban = vi.fn().mockResolvedValue(c({ type: "ban" })); ctx.services.moderation.ban = ban;
  await banCommand.execute(fakeChatInput({ commandName: "ban", options: { user: { id: "u" }, duration: "7d", delete_messages: "1d" }, member: { id: "m" } }) as never, ctx);
  expect(ban).toHaveBeenCalledWith(expect.objectContaining({ targetId: "u", moderatorId: "m", durationMs: 7 * DAY, deleteMessageSeconds: 86_400 }));
});
test("/unban validates the id", async () => {
  await expect(unbanCommand.execute(fakeChatInput({ commandName: "unban", options: { user_id: "abc" } }) as never, createTestContext())).rejects.toThrow("That is not a valid user ID.");
});
```

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** guard, describe, the seven commands; export `moderationFeature`; register it.
- [ ] **Step 4: Run** `npm run check` → PASS.
- [ ] **Step 5: Manual check** on the test server with the target account: each command once; `/kick` an Admin-role member as a Moderator → hierarchy message; `/ban` a user ID who is not in the server → works; moderation log shows each case.
- [ ] **Step 6: Document** the commands in `docs/commands.md`.
- [ ] **Step 7: Commit** `feat: add moderation commands`.

---

### Task M4: Case history commands

**Files:**
- Create: `src/features/moderation/commands/cases.ts`, `src/features/moderation/commands/case.ts`, `src/features/moderation/case-list.ts`
- Modify: `src/features/moderation/index.ts`, `docs/commands.md`
- Test: `tests/features/moderation/case-list.test.ts`, `tests/features/moderation/case-command.test.ts`

**Interfaces:**
- Consumes: `CasesRepository` (F10), `formatCaseEmbed` (M2), `ctx.services.logs` (M2).
- Produces:
  - `CASES_PAGE_SIZE = 10`
  - `formatCaseList(targetId: string, cases: Case[], total: number, page: number): EmbedBuilder` — title `Cases for <user id>`, description one line per case: `` `#12` Ban · <t:unix:d> · <reason cut to 60 chars> `` and `(voided)` for inactive warns; footer `Page <page> of <max(1, ceil(total/10))> · <total> cases`. No cases → description `No cases found.`.
  - `/cases user page?` (moderator; page ≥ 1, default 1).
  - `/case view id` → `formatCaseEmbed`; `/case reason id reason` → update + `logs.logCase(c, "reason_updated")`; `/case void id` (admin, checked inside the handler with `hasAccess`) → only `warn`, sets inactive, `logs.logCase(c, "voided")`.
  - Errors: `"Case #<id> not found."`, `"Only warnings can be voided."`, `"Case #<id> is already voided."`, `"Only admins can void cases."`.

- [ ] **Step 1: Write failing tests** — `formatCaseList` with 12 cases on page 2 shows footer `Page 2 of 2 · 12 cases`; empty → `No cases found.`; voided warn line contains `(voided)`; `/case void` on a `kick` case → `"Only warnings can be voided."`; voiding twice → `"Case #1 is already voided."`; `/case reason` calls `logs.logCase` with `"reason_updated"`; unknown id → `"Case #99 not found."`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: add case history commands`.

---

### Task M5: /purge and /slowmode

**Files:**
- Create: `src/features/moderation/commands/purge.ts`, `src/features/moderation/commands/slowmode.ts`, `src/features/moderation/channel-tools.ts`
- Modify: `src/features/moderation/index.ts`, `docs/commands.md`
- Test: `tests/features/moderation/channel-tools.test.ts`

**Interfaces:**
- Produces:
  - `BULK_DELETE_MAX_AGE_MS = 14 * DAY - MINUTE` (one minute of safety)
  - `selectPurgeable(messages: { id: string; authorId: string; createdTimestamp: number; pinned: boolean }[], opts: { amount: number; userId?: string; now: number }): string[]` — newest-first input; skips pinned and too-old messages; filters by user; returns at most `amount` IDs.
  - `parseSlowmode(input: string): number | null` — `"0"`/`"off"` → 0; else duration in seconds via `parseDuration` with max 6 hours; returns `null` when invalid.
  - `/purge amount user?` (moderator, `ManageMessages`): fetches the last 100 messages, `channel.bulkDelete(ids)`, replies `Deleted <n> messages.` (or `No messages could be deleted. Messages older than 14 days cannot be bulk deleted.`), and sends a moderation-log embed `Messages purged` with channel, moderator, count.
  - `/slowmode duration channel?` (moderator, `ManageChannels`): replies `Slowmode in <#id> set to <formatDuration>.` or `Slowmode in <#id> disabled.`; invalid → `UserFacingError("Invalid slowmode. Use 0 to disable or a duration up to 6h.")`.

- [ ] **Step 1: Write failing tests**

```ts
const now = Date.parse("2026-02-01T00:00:00Z");
const msg = (id: string, authorId: string, ageMs: number, pinned = false) => ({ id, authorId, createdTimestamp: now - ageMs, pinned });
test("respects amount, user, pins and age", () => {
  const list = [msg("1", "a", 1000), msg("2", "b", 2000), msg("3", "a", 3000, true), msg("4", "a", 15 * DAY), msg("5", "a", 4000)];
  expect(selectPurgeable(list, { amount: 10, userId: "a", now })).toEqual(["1", "5"]);
  expect(selectPurgeable(list, { amount: 1, now })).toEqual(["1"]);
});
test.each([["0", 0], ["off", 0], ["30s", 30], ["6h", 21_600], ["7h", null], ["x", null]])("slowmode %s", (i, o) => expect(parseSlowmode(i)).toBe(o));
```

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS; manual check `/purge 5` and `/slowmode 10s` on the test server.
- [ ] **Step 5: Commit** `feat: add purge and slowmode commands`.

---

### Task M6: Temp-ban expiry and external ban sync

**Files:**
- Create: `src/features/moderation/tempban-job.ts`, `src/features/moderation/external-bans.ts`
- Modify: `src/features/moderation/index.ts` (add job and events)
- Test: `tests/features/moderation/tempban-job.test.ts`, `tests/features/moderation/external-bans.test.ts`

**Interfaces:**
- Consumes: `Job` (F4), `EventHandler` (F5), `CasesRepository.listExpiredTempBans` / `deactivateActiveBans` (F10), `GuildGateway` (M1), `botActions` (M1).
- Produces:
  - `tempBanJob: Job<BotContext>` — name `tempban-expiry`, `intervalMs: 30_000`. For each expired temp ban: if the user is still banned → `services.moderation.unban({ targetId, moderatorId: botId, reason: "Temporary ban expired" })`; if not banned anymore → `cases.deactivateActiveBans(targetId)`. One failure is logged and the loop continues.
  - `findAuditEntry<T extends { targetId: string | null; createdTimestamp: number }>(entries: T[], targetId: string, now: number, windowMs?: number): T | null` — default window 10 000 ms; most recent match.
  - `guildBanAdd` handler: `botActions.consume("ban", id)` → skip; else fetch audit logs (`AuditLogEvent.MemberBanAdd`, limit 5), create a `ban` case with executor ID or `"unknown"` and audit reason, `logs.logCase`. `guildBanRemove`: same with `unban` (also `deactivateActiveBans`).

- [ ] **Step 1: Write failing tests**

```ts
test("unbans expired temp bans that are still banned", async () => {
  const ctx = createTestContext();
  ctx.cases.create({ type: "ban", targetId: "u1", moderatorId: "m", durationMs: MINUTE, now: new Date(Date.now() - HOUR) });
  const unban = vi.fn().mockResolvedValue({}); ctx.services.moderation.unban = unban;
  await runTempBanExpiry(ctx, { isBanned: async () => true }, new Date());
  expect(unban).toHaveBeenCalledWith({ targetId: "u1", moderatorId: "bot", reason: "Temporary ban expired" });
});
test("deactivates bans already lifted manually", async () => {
  const ctx = createTestContext();
  ctx.cases.create({ type: "ban", targetId: "u1", moderatorId: "m", durationMs: MINUTE, now: new Date(Date.now() - HOUR) });
  ctx.services.moderation.unban = vi.fn();
  await runTempBanExpiry(ctx, { isBanned: async () => false }, new Date());
  expect(ctx.services.moderation.unban).not.toHaveBeenCalled();
  expect(ctx.cases.listExpiredTempBans(new Date())).toHaveLength(0);
});
test("one failure does not stop the others", async () => { /* two expired bans, unban rejects for the first; expect it called twice */ });
test("findAuditEntry picks the recent matching entry", () => {
  const now = 100_000;
  expect(findAuditEntry([{ targetId: "u", createdTimestamp: 50_000 }, { targetId: "u", createdTimestamp: 95_000 }], "u", now)?.createdTimestamp).toBe(95_000);
  expect(findAuditEntry([{ targetId: "u", createdTimestamp: 80_000 }], "u", now)).toBeNull();
});
test("bot-made ban is not recorded twice", async () => {
  botActions.mark("ban", "u1");
  const ctx = createTestContext();
  await handleExternalBan(ctx, "u1", async () => []);
  expect(ctx.cases.countByTarget("u1")).toBe(0);
});
```

Export `runTempBanExpiry(ctx, gateway: Pick<GuildGateway, "isBanned">, now: Date)` and `handleExternalBan(ctx, userId, fetchEntries)` so the job and event handler are thin wrappers.

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS; manual check: `/ban <target> duration:2m` → unbanned within ~2.5 minutes; ban someone from the Discord UI → case appears with your name as moderator.
- [ ] **Step 5: Commit** `feat: expire temp bans and record external bans`.

---

### Task M7: Message and member event logging

**Files:**
- Create: `src/features/logging/formatters.ts`, `src/features/logging/events.ts`, `src/features/logging/index.ts`
- Modify: `src/features/index.ts`
- Test: `tests/features/logging/formatters.test.ts`

**Interfaces:**
- Consumes: `ctx.services.logs.send` (M2), `truncate` (F3), `formatDuration` (F7).
- Produces (all pure, return `EmbedBuilder` unless noted):
  - `formatMessageDeleted(m: { authorId: string; channelId: string; content: string | null; attachmentNames: string[] }): EmbedBuilder` — title `Message deleted`, fields `Author`, `Channel`, `Content` (`Content not available` when null, `(no text)` when empty), `Attachments` (only if any).
  - `formatMessageEdited(m: { authorId: string; channelId: string; url: string; before: string | null; after: string }): EmbedBuilder | null` — `null` when `before === after`; title `Message edited`, fields `Before` (`Content not available` when null), `After`, `Jump` link.
  - `buildBulkTranscript(messages: { createdAt: Date; authorTag: string; authorId: string; content: string }[]): string` — one line each: `[2026-01-01T00:00:00.000Z] tag (id): content`, oldest first.
  - `formatMemberJoined(m: { userId: string; accountCreatedAt: Date; now: Date; memberCount: number }): EmbedBuilder` — field `Account age`; adds field `Warning: New account` with value `Created less than 7 days ago.` when younger than 7 days.
  - `formatMemberLeft(m: { userId: string; joinedAt: Date | null; roleIds: string[] }): EmbedBuilder`
  - `diffRoles(before: string[], after: string[]): { added: string[]; removed: string[] }`
  - `formatMemberUpdated(m: { userId: string; nickBefore: string | null; nickAfter: string | null; rolesBefore: string[]; rolesAfter: string[] }): EmbedBuilder[]` — one embed for a nickname change, one for role changes; `[]` when nothing changed.
  - Event handlers: `messageDelete`, `messageDeleteBulk` (embed with count + `.txt` attachment from `buildBulkTranscript`), `messageUpdate`, `guildMemberAdd`, `guildMemberRemove`, `guildMemberUpdate`. All ignore bots, DMs and other guilds.

- [ ] **Step 1: Write failing tests** — uncached delete shows `Content not available`; edit with identical content returns `null`; transcript line format exact as above; 3-day-old account shows the warning field, 30-day-old does not; `diffRoles(["a","b"],["b","c"])` → `{ added: ["c"], removed: ["a"] }`; nothing changed → `[]`; 2000-char content truncated to 1024.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** formatters and handlers; register `loggingFeature`.
- [ ] **Step 4: Run** `npm run check` → PASS; manual check each event on the test server with all log channels set.
- [ ] **Step 5: Commit** `feat: log message and member events`.

---

## Phase 1 (P1) exit criteria

- [ ] All moderation commands, case commands, purge and slowmode work on the test server.
- [ ] Temp bans expire; external bans are recorded once.
- [ ] Every log channel receives its events.
- [ ] `docs/commands.md` "Moderation" section complete.
