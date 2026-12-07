# Phase 2 (P1) — Warning Escalation and Ban Appeals Implementation Plan

> **How to read this plan:** do the tasks in the order shown. Each step is a checkbox (`- [ ]`) you tick as you go. Every task names its owner, P1 or P2. Read [01-design-spec.md](01-design-spec.md) and [02-roadmap.md](02-roadmap.md) first.

**Goal:** Repeated warnings punish automatically, and banned users can appeal through DMs while staff accept or deny with buttons.

**Architecture:** `EscalationService` hooks into `ModerationService.setOnWarn` (M1). Appeals add a repository, a pure eligibility check, an `AppealsGateway` implementation (replacing the stub from F5, used by P2's modmail for DMs from banned users), and one component handler with prefix `appeal` for every button and modal.

**Tech Stack:** As in Phase 0.

**Spec:** [01-design-spec.md](01-design-spec.md) (§8.7, §8.9)

**Owner:** P1 for every task. Runs in parallel with the Phase 2 P2 plan.

## Global Constraints

- All code, docs and bot-visible text are in English.
- Escalation fires only when the active-warn count **equals** a rule threshold; escalation actions are never warns (no recursion).
- Escalation reason (exact): `Automatic escalation: reached <n> warnings`; moderator = bot ID.
- Appeals are open only when `appeals.enabled` is true **and** `appeals.channelId` is set.
- Appeal answers max 1000 chars each; deny reason max 500 chars.
- Staff buttons check moderator access inside the handler (the component access level is `everyone` because the same prefix serves DM buttons).
- An appeal can be reviewed once; the review is a single conditional update (`status = 'pending'` in the `WHERE`).

## Review Focus

- A voided or expired warn must not count, and the count must hit the threshold exactly → E1 tests.
- Escalation action that fails (target left, role above the bot) must not break the warn → E1 test.
- Two moderators clicking Accept at the same time: the second sees "already reviewed" → E2 test.
- A user unbanned by hand before the appeal is accepted: accepting still completes → E2 test.
- Two appeal modals open at once: the second submission is rejected as pending → E2 test.

---

### Task E1: Warning escalation

**Files:**
- Create: `src/features/escalation/resolve.ts`, `src/features/escalation/escalation-service.ts`, `src/features/escalation/escalation-command.ts`, `src/features/escalation/index.ts`
- Modify: `src/core/services.ts` (wire `setOnWarn`), `src/features/index.ts`, `docs/commands.md` (section "Escalation")
- Test: `tests/features/escalation/resolve.test.ts`, `tests/features/escalation/escalation-service.test.ts`, `tests/features/escalation/escalation-command.test.ts`

**Interfaces:**
- Consumes: `DefaultModerationService.setOnWarn` (M1), `CasesRepository.countActiveWarns` (F10), `Settings["escalation"]` (F9), `applySettingsUpdate` (A4), `parseDuration`, `DAY` (F7).
- Produces:
  - `type EscalationRule = Settings["escalation"]["rules"][number]`
  - `resolveEscalation(warnCount: number, rules: EscalationRule[]): EscalationRule | null`
  - `class EscalationService { constructor(deps: { cases: CasesRepository; config: ConfigService; moderation: ModerationService; logs: LogService; botId: () => string; logger: Pick<Logger, "warn">; now?: () => Date }); onWarn(c: Case): Promise<void> }` — returns early when disabled; counts warns since `now - warnDecayDays * DAY`; applies the rule (`timeout` with `durationMs`, `kick`, `ban`); on failure logs a warning and sends a moderation-log embed `Escalation failed` with the user, rule and error message; never throws.
  - `/escalation` (admin): `list` (lines `3 warnings → Timeout (1 hour)`, sorted by threshold, plus `Warnings expire after <n> days.`), `add threshold action duration?` (duration required for timeout: `UserFacingError("A timeout rule needs a duration.")`; existing threshold → `UserFacingError("A rule for <n> warnings already exists.")`), `remove threshold` (`UserFacingError("No rule for <n> warnings.")`), `decay days` (1–365).

- [ ] **Step 1: Write failing tests**

```ts
const rules: EscalationRule[] = [{ threshold: 3, action: "timeout", durationMs: HOUR }, { threshold: 5, action: "kick" }];
test.each([[2, null], [3, rules[0]], [4, null], [5, rules[1]], [6, null]])("count %d", (n, r) => expect(resolveEscalation(n, rules)).toEqual(r));
```

```ts
function setup() {
  const ctx = createTestContext();
  const moderation = { timeout: vi.fn().mockResolvedValue({}), kick: vi.fn().mockResolvedValue({}), ban: vi.fn().mockResolvedValue({}) };
  const logs = { send: vi.fn(), logCase: vi.fn() };
  const svc = new EscalationService({ cases: ctx.cases, config: ctx.config, moderation: moderation as never, logs, botId: () => "bot", logger: { warn: vi.fn() } });
  const warn = () => ctx.cases.create({ type: "warn", targetId: "u", moderatorId: "m" });
  return { ctx, svc, moderation, logs, warn };
}
test("third warn times out for one hour", async () => {
  const { svc, moderation, warn } = setup();
  warn(); warn(); await svc.onWarn(warn());
  expect(moderation.timeout).toHaveBeenCalledWith({ targetId: "u", moderatorId: "bot", reason: "Automatic escalation: reached 3 warnings", durationMs: HOUR });
});
test("voided warns do not count", async () => {
  const { ctx, svc, moderation, warn } = setup();
  const w1 = warn(); warn(); ctx.cases.setActive(w1.id, false);
  await svc.onWarn(warn());
  expect(moderation.timeout).not.toHaveBeenCalled();
});
test("warns older than the decay window do not count", async () => {
  const { ctx, svc, moderation, warn } = setup();
  ctx.cases.create({ type: "warn", targetId: "u", moderatorId: "m", now: new Date(Date.now() - 31 * DAY) });
  warn(); await svc.onWarn(warn());
  expect(moderation.timeout).not.toHaveBeenCalled();
});
test("disabled does nothing", async () => {
  const { ctx, svc, moderation, warn } = setup();
  ctx.config.update((s) => { s.escalation.enabled = false; });
  warn(); warn(); await svc.onWarn(warn());
  expect(moderation.timeout).not.toHaveBeenCalled();
});
test("failure is reported, not thrown", async () => {
  const { svc, moderation, logs, warn } = setup();
  moderation.timeout.mockRejectedValue(new Error("Missing Permissions"));
  warn(); warn();
  await expect(svc.onWarn(warn())).resolves.toBeUndefined();
  expect(logs.send).toHaveBeenCalledWith("moderation", expect.anything());
});
```

Command tests: `add threshold:4 action:timeout` without duration → `"A timeout rule needs a duration."`; `add threshold:3 action:kick` on defaults → `"A rule for 3 warnings already exists."`; `remove threshold:9` → `"No rule for 9 warnings."`; `list` on defaults contains `3 warnings → Timeout (1 hour)`.

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement**; in `buildServices` create the escalation service and call `moderation.setOnWarn((c) => escalation.onWarn(c))`.
- [ ] **Step 4: Run** `npm run check` → PASS.
- [ ] **Step 5: Manual check:** warn the target account three times → third warn is followed by a 1-hour timeout case marked as `Automod` moderator in the log.
- [ ] **Step 6: Commit** `feat: add warning escalation`.

---

### Task E2: Ban appeals

**Files:**
- Create: `src/db/repositories/appeals.ts`, `src/features/appeals/eligibility.ts`, `src/features/appeals/messages.ts`, `src/features/appeals/appeals-gateway.ts`, `src/features/appeals/appeal-handler.ts`, `src/features/appeals/appeals-command.ts`, `src/features/appeals/index.ts`
- Modify: `src/core/services.ts` (real `appeals`), `src/features/index.ts`, `docs/commands.md` (section "Appeals")
- Test: `tests/db/appeals.test.ts`, `tests/features/appeals/eligibility.test.ts`, `tests/features/appeals/messages.test.ts`, `tests/features/appeals/appeal-handler.test.ts`

**Interfaces:**
- Consumes: `appeals` table (F8), `AppealsGateway` (F5), `GuildGateway.isBanned` / `sendDm` (M1), `ctx.services.moderation.unban` (M1), `customId`, `ComponentHandler` (F5), `hasAccess`, `toAccessInfo` (F3).
- Produces:

```ts
// repository
export type AppealStatus = "pending" | "accepted" | "denied";
export interface Appeal { id: number; userId: string; banReasonAnswer: string; unbanReasonAnswer: string; status: AppealStatus; reviewerId: string | null; reviewReason: string | null; staffMessageId: string | null; createdAt: Date; reviewedAt: Date | null }
export class AppealsRepository {
  constructor(db: AppDatabase);
  create(i: { userId: string; banReasonAnswer: string; unbanReasonAnswer: string; now?: Date }): Appeal;
  getById(id: number): Appeal | null;
  findPending(userId: string): Appeal | null;
  findLastDenied(userId: string): Appeal | null;
  setStaffMessage(id: number, messageId: string): void;
  review(id: number, r: { status: "accepted" | "denied"; reviewerId: string; reviewReason?: string; now?: Date }): Appeal | null; // null when not pending
}

// eligibility
export type AppealEligibility = "ok" | "disabled" | "not_banned" | "pending" | "cooldown";
export function checkAppealEligibility(i: { open: boolean; isBanned: boolean; pending: Appeal | null; lastDenied: Appeal | null; cooldownDays: number; now: Date }): { result: AppealEligibility; retryAt?: Date };
export function eligibilityMessage(e: { result: Exclude<AppealEligibility, "ok">; retryAt?: Date }): string;

// messages (pure builders)
export function buildAppealOfferDm(guildName: string): MessageCreateOptions;          // embed "Ban appeal" + button customId("appeal","open") labelled "Appeal"
export function buildAppealModal(): ModalBuilder;                                       // customId "appeal:submit", inputs "ban_reason", "unban_reason"
export function buildDenyModal(appealId: number): ModalBuilder;                         // customId "appeal:denyreason:<id>", input "reason"
export function buildStaffAppealMessage(a: Appeal, caseCount: number): MessageCreateOptions; // embed "Appeal #<id>" + Accept/Deny buttons
export function buildDecidedStaffMessage(a: Appeal): MessageEditOptions;                // same embed + field "Decision", buttons removed

// gateway + handler
export class DefaultAppealsGateway implements AppealsGateway { constructor(deps: { config: ConfigService; guild: Pick<GuildGateway, "isBanned" | "sendDm" | "guildName"> }) }
export const appealHandler: ComponentHandler; // prefix "appeal", access "everyone"
```

- Check order in `checkAppealEligibility`: not open → disabled; not banned → not_banned; pending → pending; denied less than `cooldownDays` ago → cooldown with `retryAt = reviewedAt + cooldownDays`; else ok.
- Exact texts:
  - disabled `Ban appeals are not open right now.`
  - not_banned `You are not banned from the server.`
  - pending `You already have an appeal waiting for review.`
  - cooldown `Your last appeal was denied. You can appeal again <t:<unix>:R>.`
  - submitted `Your appeal has been submitted. You will receive a DM when it is reviewed.`
  - offer embed description `You are banned from <guild>. You can submit an appeal for the staff to review.`
  - modal title `Ban appeal`; labels `Why were you banned?` and `Why should the ban be lifted?`
  - accepted DM `Your appeal for <guild> was accepted. You can rejoin with this invite: <url>` (without an invite: `Your appeal for <guild> was accepted. You can rejoin the server.`)
  - denied DM `Your appeal for <guild> was denied. Reason: <reason>` + ` You can appeal again <t:<unix>:R>.` when `cooldownDays > 0`
  - already reviewed `This appeal was already reviewed.`; staff-only `Only moderators can review appeals.`
- Handler routes on `args[0]`: `open` → eligibility → modal or message; `submit` → re-check eligibility → create → post to the appeals channel → `setStaffMessage` → submitted text; `accept` → moderator check → `review` → `moderation.unban` (swallow `"That user is not banned."`) → single-use invite (`maxUses: 1`, `maxAge: 604_800`, `unique: true`) on the guild's system channel or the first text channel where the bot can create invites → DM → edit staff message → ephemeral `Appeal #<id> accepted.`; `deny` → moderator check → deny modal; `denyreason` → `review` → DM → edit staff message → ephemeral `Appeal #<id> denied.`.
- `offerAppeal(user)` returns `true` and sends `buildAppealOfferDm` when appeals are open and the user is banned; otherwise `false`.
- `/appeals setup channel` (admin) sets `channelId` and `enabled: true`; `/appeals toggle enabled`; `/appeals cooldown days` (0–365, 0 = no waiting period).

- [ ] **Step 1: Write failing repository tests** — `create` then `findPending` returns it; `review` returns the reviewed appeal the first time and `null` the second; `findLastDenied` returns the newest denied appeal.
- [ ] **Step 2: Write failing eligibility tests**

```ts
const now = new Date("2026-03-01T00:00:00Z");
const denied = (daysAgo: number) => ({ status: "denied", reviewedAt: new Date(now.getTime() - daysAgo * DAY) }) as Appeal;
const base = { open: true, isBanned: true, pending: null, lastDenied: null, cooldownDays: 30, now };
test.each([
  [{ ...base, open: false }, "disabled"],
  [{ ...base, isBanned: false }, "not_banned"],
  [{ ...base, pending: {} as Appeal }, "pending"],
  [{ ...base, lastDenied: denied(10) }, "cooldown"],
  [{ ...base, lastDenied: denied(31) }, "ok"],
  [{ ...base, lastDenied: denied(1), cooldownDays: 0 }, "ok"],
] as const)("%#", (input, result) => expect(checkAppealEligibility(input).result).toBe(result));
test("cooldown retry date", () => {
  expect(checkAppealEligibility({ ...base, lastDenied: denied(10) }).retryAt?.toISOString()).toBe("2026-03-21T00:00:00.000Z");
});
```

- [ ] **Step 3: Write failing message tests** — modal custom ID `appeal:submit`, both inputs paragraph style, `max_length` 1000, required; staff message buttons `appeal:accept:7` and `appeal:deny:7`; decided message has no components and a `Decision` field `Accepted by <@m>`.
- [ ] **Step 4: Write failing handler tests** (fake button/modal interactions; `ctx.services.moderation.unban = vi.fn()`):
  - `accept` by a non-moderator → `Only moderators can review appeals.`
  - `accept` twice → second reply `This appeal was already reviewed.`, `unban` called once.
  - `accept` when `unban` rejects with `UserFacingError("That user is not banned.")` → still replies `Appeal #1 accepted.`
  - `submit` while another appeal is pending → `You already have an appeal waiting for review.` and no second row.
  - `open` when appeals are closed → `Ban appeals are not open right now.`
- [ ] **Step 5: Run** all appeal tests → FAIL.
- [ ] **Step 6: Implement**; replace the stub `appeals` in `buildServices`; register `appealsFeature`.
- [ ] **Step 7: Run** `npm run check` → PASS.
- [ ] **Step 8: Manual check:** `/appeals setup #appeals`; ban the target account → DM has Appeal button → submit → staff message appears → Deny with a reason → user DM; appeal again → cooldown message. `/appeals cooldown 0`, appeal, Accept → unbanned + invite works.
- [ ] **Step 9: Commit** `feat: add ban appeals`.

---

## Phase 2 (P1) exit criteria

- [ ] Escalation rules fire at the configured thresholds and are editable with `/escalation`.
- [ ] Full appeal round trip (submit, deny, cooldown, accept, rejoin) works on the test server.
- [ ] `docs/commands.md` sections "Escalation" and "Appeals" complete.
