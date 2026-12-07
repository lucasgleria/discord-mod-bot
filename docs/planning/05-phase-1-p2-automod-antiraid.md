# Phase 1 (P2) — Automod, Channel Lock, Anti-Raid and Verification Implementation Plan

> **How to read this plan:** do the tasks in the order shown. Each step is a checkbox (`- [ ]`) you tick as you go. Every task names its owner, P1 or P2. Read [01-design-spec.md](01-design-spec.md) and [02-roadmap.md](02-roadmap.md) first.

**Goal:** The bot protects the server on its own: it filters bad messages, locks channels on demand, detects raids and gates new accounts, and lets members verify with a button.

**Architecture:** Every decision is a pure function (normalise text, match filters, count joins in a window, decide if a role is assignable) tested without Discord. Thin services apply the decisions through `ctx.services.moderation` / `ctx.services.logs` (interfaces from F5, real implementations from P1's plan, fakes in tests). Lock state and raid state live in SQLite, so they survive restarts.

**Tech Stack:** As in Phase 0.

**Spec:** [01-design-spec.md](01-design-spec.md) (§8.4–8.6)

**Owner:** P2 for every task. Runs in parallel with the Phase 1 P1 plan. You never need P1's code to be merged: code against the interfaces in `src/core/contracts.ts` and use `vi.fn()` fakes in tests.

## Global Constraints

- All code, docs and bot-visible text are in English.
- Filter evaluation order is `AUTOMOD_FILTERS` (F9): bannedWords, invites, links, mentions, caps, duplicates, spam. First match wins.
- Duplicates and spam are not checked for edited messages (an edit is not a new message).
- Automod never acts on bots, members with moderator access (`hasAccess(..., "moderator", ...)`), `exemptRoleIds` or `exemptChannelIds`.
- The offending message is always deleted; `warn` and `timeout` actions go through `ctx.services.moderation` with `moderatorId` = bot ID and reason `Automod: <filter label>`.
- Filter labels (exact): bannedWords `Banned word`, invites `Discord invite`, links `Link not allowed`, mentions `Mass mention`, caps `Excessive caps`, duplicates `Duplicate messages`, spam `Message spam`.
- Settings changes go through `applySettingsUpdate` (A4) so invalid values become a readable `UserFacingError`.
- `/lockdown end` only unlocks channels that the lockdown itself locked.

## Review Focus

- Banned word hidden with accents, leetspeak, zero-width characters, or added later by editing the message → tests in A1 and A3.
- Innocent words containing a banned word (`class` vs `ass`) must pass → test in A1.
- Moderators, bots and exempt roles/channels must never be filtered → test in A3.
- A channel locked with `/lock` before a lockdown must stay locked after `/lockdown end` → test in A5.
- Bot restart during raid mode: raid mode and locks resume and auto-end on time → test in A6.

---

### Task A1: Text normalisation and content filters

All pure functions. Write tests first, one filter at a time.

**Files:**
- Create: `src/features/automod/normalize.ts`, `src/features/automod/filters.ts`
- Test: `tests/features/automod/normalize.test.ts`, `tests/features/automod/filters.test.ts`

**Interfaces:**
- Produces:
  - `normalizeText(input: string): string` — NFKD, remove combining marks (`/\p{M}/gu`), lowercase, remove zero-width characters (`​-‍`, `⁠`, `﻿`), map `0→o 1→i 3→e 4→a 5→s 7→t @→a $→s`.
  - `findBannedWord(content: string, words: string[]): string | null` — returns the configured word that matched. Both sides are normalised, then split into tokens on `/[^a-z0-9]+/`. A word matches when its token sequence appears as consecutive whole tokens in the content.
  - `findInviteCodes(content: string): string[]` — codes from `discord.gg/<code>`, `discord.com/invite/<code>`, `discordapp.com/invite/<code>` (case-insensitive, with or without `https://`).
  - `findDisallowedLinks(content: string, allowedDomains: string[]): string[]` — hosts of `http(s)://` URLs that are not allowed and are not Discord invites. Host lowercased, leading `www.` dropped; allowed when host equals a domain or ends with `.` + domain.
  - `isMentionSpam(m: { userIds: string[]; roleIds: string[]; everyone: boolean }, maxMentions: number): boolean` — `everyone` true → true; else unique users + unique roles > `maxMentions`.
  - `isCapsSpam(content: string, minLength: number, maxRatio: number): boolean` — counts letters `/\p{L}/gu`; false when letters < `minLength`; true when uppercase letters / letters > `maxRatio`.

- [ ] **Step 1: Write failing tests**

```ts
// normalize.test.ts
test.each([
  ["HÉLLO", "hello"], ["h​ello", "hello"], ["h3ll0", "hello"], ["$h1t", "shit"], ["Ｆｕｌｌｗｉｄｔｈ", "fullwidth"],
])("normalizes %j", (i, o) => expect(normalizeText(i)).toBe(o));
```

```ts
// filters.test.ts
test("matches whole words only", () => {
  expect(findBannedWord("this class is great", ["ass"])).toBeNull();
  expect(findBannedWord("you ass!", ["ass"])).toBe("ass");
});
test("matches obfuscated words", () => {
  expect(findBannedWord("you 4$$", ["ass"])).toBe("ass");
  expect(findBannedWord("you á​ss", ["ass"])).toBe("ass");
});
test("matches phrases", () => {
  expect(findBannedWord("go  away,  loser", ["away loser"])).toBe("away loser");
  expect(findBannedWord("away from the loser", ["away loser"])).toBeNull();
});
test("finds invite codes", () => {
  expect(findInviteCodes("join discord.gg/abc123 or https://discord.com/invite/XyZ")).toEqual(["abc123", "XyZ"]);
  expect(findInviteCodes("discord.com is cool")).toEqual([]);
});
test("links respect allowed domains and ignore invites", () => {
  const text = "see https://www.youtube.com/watch?v=1 https://evil.example/x https://media.tenor.com/a https://discord.gg/abc";
  expect(findDisallowedLinks(text, ["youtube.com", "tenor.com"])).toEqual(["evil.example"]);
});
test("mentions", () => {
  expect(isMentionSpam({ userIds: ["a", "b", "c"], roleIds: ["r"], everyone: false }, 3)).toBe(true);
  expect(isMentionSpam({ userIds: ["a", "a", "b"], roleIds: [], everyone: false }, 3)).toBe(false);
  expect(isMentionSpam({ userIds: [], roleIds: [], everyone: true }, 50)).toBe(true);
});
test("caps", () => {
  expect(isCapsSpam("HELLO EVERYONE HERE", 10, 0.7)).toBe(true);
  expect(isCapsSpam("OK FINE", 10, 0.7)).toBe(false);          // fewer than 10 letters
  expect(isCapsSpam("Hello Everyone Here", 10, 0.7)).toBe(false);
});
```

- [ ] **Step 2: Run** `npx vitest run tests/features/automod` → FAIL.
- [ ] **Step 3: Implement `normalizeText`.** Hint: `input.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()`, then remove zero-width characters, then replace each character through a `Record<string, string>` map. Run its test until it passes before moving on.
- [ ] **Step 4: Implement the filters one at a time**, running the test file after each. Hint for links: `new URL(match).hostname` inside try/catch, skip the match if it throws.
- [ ] **Step 5: Run** → PASS.
- [ ] **Step 6: Commit** `feat: add automod text normalization and filters`.

---

### Task A2: Rate trackers for spam and duplicates

**Files:**
- Create: `src/features/automod/trackers.ts`
- Test: `tests/features/automod/trackers.test.ts`

**Interfaces:**
- Produces:
  - `class SlidingWindowCounter { hit(key: string, now: number, windowMs: number): number; prune(now: number, windowMs: number): void; size(): number }` — `hit` stores `now` for `key`, drops timestamps older than `now - windowMs`, returns how many remain (including this hit). `prune` removes keys with no recent timestamps.
  - `class DuplicateTracker { hit(userId: string, normalizedContent: string, now: number, windowMs: number): number; prune(now: number, windowMs: number): void }` — same idea, keyed by user + content.

- [ ] **Step 1: Write failing tests**

```ts
test("counts within the window", () => {
  const c = new SlidingWindowCounter();
  expect(c.hit("u", 0, 5000)).toBe(1);
  expect(c.hit("u", 1000, 5000)).toBe(2);
  expect(c.hit("u", 6500, 5000)).toBe(1);   // first two expired
});
test("keys are independent", () => {
  const c = new SlidingWindowCounter();
  c.hit("a", 0, 5000);
  expect(c.hit("b", 0, 5000)).toBe(1);
});
test("prune drops stale keys", () => {
  const c = new SlidingWindowCounter();
  c.hit("a", 0, 5000);
  c.prune(10_000, 5000);
  expect(c.size()).toBe(0);
});
test("duplicates count same content only", () => {
  const d = new DuplicateTracker();
  d.hit("u", "hi", 0, 30_000); d.hit("u", "hi", 1000, 30_000);
  expect(d.hit("u", "hello", 2000, 30_000)).toBe(1);
  expect(d.hit("u", "hi", 3000, 30_000)).toBe(3);
});
```

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** with `Map<string, number[]>`. Hint for `DuplicateTracker`: reuse `SlidingWindowCounter` with key `` `${userId}\u0000${content}` ``.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: add sliding window trackers`.

---

### Task A3: Automod service and message handlers

**Files:**
- Create: `src/features/automod/evaluate.ts`, `src/features/automod/automod-service.ts`, `src/features/automod/events.ts`, `src/features/automod/index.ts`
- Modify: `src/features/index.ts`
- Test: `tests/features/automod/evaluate.test.ts`, `tests/features/automod/automod-service.test.ts`

**Interfaces:**
- Consumes: A1 filters, A2 trackers, `Settings`, `AUTOMOD_FILTERS`, `AutomodFilter`, `AutomodAction` (F9), `ctx.services.moderation` / `ctx.services.logs` (F5 contracts), `hasAccess`, `toAccessInfo`, `truncate`, `warningEmbed` (F3).
- Produces:

```ts
export interface AutomodMessage {
  authorId: string; channelId: string; content: string;
  mentions: { userIds: string[]; roleIds: string[]; everyone: boolean };
  authorRoleIds: string[]; authorIsModerator: boolean; authorIsBot: boolean; isEdit: boolean;
}
export interface Violation { filter: AutomodFilter; action: AutomodAction; label: string; detail: string }
export const FILTER_LABELS: Record<AutomodFilter, string>;
export interface EvaluateDeps { spam: SlidingWindowCounter; duplicates: DuplicateTracker; resolveInviteGuildId(code: string): Promise<string | null>; guildId: string; now: number }
export function isExempt(msg: AutomodMessage, s: Settings): boolean;
export function evaluateMessage(msg: AutomodMessage, s: Settings, deps: EvaluateDeps): Promise<Violation | null>;

export class AutomodService {
  constructor(ctx: BotContext);
  readonly spam: SlidingWindowCounter; readonly duplicates: DuplicateTracker;
  handle(message: Message, isEdit: boolean): Promise<void>;   // converts to AutomodMessage, evaluates, enforces
  enforce(message: Pick<Message, "delete" | "channel" | "author">, v: Violation): Promise<void>;
}
export function createAutomodCleanupJob(service: AutomodService): Job<BotContext>; // name "automod-cleanup", every 300_000 ms, prunes both trackers with a 300-second window
```

- `detail` examples: banned word → the matched word; invite → the code; links → the host; mentions → `"<n> mentions"`; caps → `"<p>% caps"`; duplicates/spam → `"<n> messages in <s>s"`.
- `resolveInviteGuildId` uses `client.fetchInvite(code)` with an in-memory cache (1 hour); a failed lookup returns `null` (treated as foreign invite → violation).
- `enforce`: delete the message (ignore "Unknown Message" errors); for `warn` call `moderation.warn`, for `timeout` call `moderation.timeout` with `durationMs = settings.automod.timeoutMs`; if the moderation call throws, log a warning and continue; send a channel notice `<@author>, your message was removed: <label>.` with `allowedMentions: { users: [authorId] }`, deleted after 5 seconds; send an automod-log embed titled `Automod: <label>` with fields `User`, `Channel`, `Action`, `Detail`, `Content` (truncated).
- Handlers: `messageCreate` → `handle(m, false)`; `messageUpdate` → `handle(newMessage, true)` only when the content changed. Both skip DMs, other guilds and partial messages without content (fetch them first if partial).

- [ ] **Step 1: Write failing tests for `evaluateMessage`**

```ts
const msg = (o: Partial<AutomodMessage> = {}): AutomodMessage => ({
  authorId: "u", channelId: "c", content: "hello", mentions: { userIds: [], roleIds: [], everyone: false },
  authorRoleIds: [], authorIsModerator: false, authorIsBot: false, isEdit: false, ...o,
});
const deps = (o: Partial<EvaluateDeps> = {}): EvaluateDeps => ({
  spam: new SlidingWindowCounter(), duplicates: new DuplicateTracker(), resolveInviteGuildId: async () => "other", guildId: "g", now: 0, ...o,
});
const settings = (mutate?: (s: Settings) => void) => { const s = structuredClone(DEFAULT_SETTINGS); s.automod.bannedWords.words = ["badword"]; mutate?.(s); return s; };

test("clean message passes", async () => expect(await evaluateMessage(msg(), settings(), deps())).toBeNull());
test("banned word uses its action", async () => {
  expect(await evaluateMessage(msg({ content: "b4dw0rd" }), settings(), deps())).toMatchObject({ filter: "bannedWords", action: "warn", label: "Banned word", detail: "badword" });
});
test("edited message is checked for words", async () => {
  expect(await evaluateMessage(msg({ content: "badword", isEdit: true }), settings(), deps())).not.toBeNull();
});
test("moderators, bots and exempt roles/channels are skipped", async () => {
  const s = settings((x) => { x.automod.exemptRoleIds = ["vip"]; x.automod.exemptChannelIds = ["memes"]; });
  for (const m of [msg({ content: "badword", authorIsModerator: true }), msg({ content: "badword", authorIsBot: true }), msg({ content: "badword", authorRoleIds: ["vip"] }), msg({ content: "badword", channelId: "memes" })])
    expect(await evaluateMessage(m, s, deps())).toBeNull();
});
test("own-guild invite allowed", async () => {
  expect(await evaluateMessage(msg({ content: "discord.gg/ours" }), settings(), deps({ resolveInviteGuildId: async () => "g" }))).toBeNull();
  expect(await evaluateMessage(msg({ content: "discord.gg/theirs" }), settings(), deps())).toMatchObject({ filter: "invites" });
});
test("disabled filter is skipped", async () => {
  expect(await evaluateMessage(msg({ content: "badword" }), settings((s) => { s.automod.bannedWords.enabled = false; }), deps())).toBeNull();
});
test("global switch off skips everything", async () => {
  expect(await evaluateMessage(msg({ content: "badword" }), settings((s) => { s.automod.enabled = false; }), deps())).toBeNull();
});
test("spam triggers on the 6th message in 5s", async () => {
  const d = deps(); const s = settings();
  for (let i = 0; i < 5; i++) expect(await evaluateMessage(msg({ content: `m${i}` }), s, { ...d, now: i * 100 })).toBeNull();
  expect(await evaluateMessage(msg({ content: "m5" }), s, { ...d, now: 600 })).toMatchObject({ filter: "spam", action: "timeout" });
});
test("edits do not count toward spam", async () => {
  const d = deps(); const s = settings();
  for (let i = 0; i < 10; i++) expect(await evaluateMessage(msg({ content: `e${i}`, isEdit: true }), s, { ...d, now: i })).toBeNull();
});
test("filter order: banned word beats caps", async () => {
  expect((await evaluateMessage(msg({ content: "BADWORD BADWORD BADWORD" }), settings(), deps()))?.filter).toBe("bannedWords");
});
```

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement `isExempt` and `evaluateMessage`.** Hint: loop over `AUTOMOD_FILTERS`; for each enabled filter run its check; return the first violation. Record spam/duplicate hits only when `!isEdit`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Write failing tests for `enforce`** (fake message `{ delete: vi.fn(), channel: { send: vi.fn().mockResolvedValue({ delete: vi.fn() }) }, author: { id: "u" } }`): `warn` violation calls `moderation.warn` with `{ targetId: "u", moderatorId: "bot", reason: "Automod: Banned word" }`; `timeout` calls `moderation.timeout` with `durationMs: 600_000`; `delete` calls neither; a rejected `moderation.warn` does not throw out of `enforce`; `logs.send` is called with `"automod"`.
- [ ] **Step 6: Implement** `AutomodService` and the two event handlers; export `automodFeature` (events + the cleanup job) and register it.
- [ ] **Step 7: Run** `npm run check` → PASS.
- [ ] **Step 8: Manual check** (use your target account, not a moderator): add a banned word with `/automod words add` once A4 is done, or temporarily via code; post it → deleted + notice + warn case (once P1's M1 is merged; before that you will see "Moderation is not available yet." in the logs — expected); edit a clean message to contain it → deleted; send 6 quick messages → timeout.
- [ ] **Step 9: Commit** `feat: add automod service and message handlers`.

---

### Task A4: /automod command

**Files:**
- Create: `src/features/config/apply.ts`, `src/features/automod/automod-command.ts`, `src/features/automod/words.ts`, `src/features/automod/format.ts`
- Modify: `src/features/automod/index.ts`, `docs/commands.md` (section "Automod")
- Test: `tests/features/config/apply.test.ts`, `tests/features/automod/words.test.ts`, `tests/features/automod/automod-command.test.ts`

**Interfaces:**
- Produces:
  - `applySettingsUpdate(config: ConfigService, mutate: (s: Settings) => void): Settings` — calls `config.update`; a `ZodError` becomes `UserFacingError("Invalid value for <path>: <message>")` using the first issue (`path` joined with `.`).
  - `addWords(current: string[], input: string): { words: string[]; added: string[]; skipped: string[] }` — split on commas, trim, lowercase, drop empties, skip existing; more than 500 total → `UserFacingError("The banned word list can hold at most 500 words.")`.
  - `removeWords(current: string[], input: string): { words: string[]; removed: string[]; missing: string[] }`
  - `formatAutomodEmbed(s: Settings): EmbedBuilder` — one field per filter: name = label, value = `On · action: warn` / `Off`, plus thresholds where relevant; fields `Exempt roles`, `Exempt channels`, `Timeout length`.
  - `automodCommand: SlashCommand` (access `admin`), structure:
    - `view`
    - `enable` (`enabled`: boolean)
    - `filter` (`name`: filter choice, `enabled`: boolean, `action`?: action choice)
    - `timeout` (`duration`: string, 1 min–28 days)
    - `invites` (`allow_own`: boolean)
    - group `threshold`: `spam` (`max` 1–50, `seconds` 1–300), `duplicates` (`max`, `seconds`), `mentions` (`max`), `caps` (`percent` 10–100, `min_length` 1–2000)
    - group `words`: `add` (`words`: comma-separated), `remove` (`words`), `list` (sends the list as an ephemeral `.txt` attachment, or `No banned words.`)
    - group `links`: `allow` (`domain`), `disallow` (`domain`) — domain lowercased, `www.` and scheme stripped
    - group `exempt`: `role` (`action`: add/remove, `role`), `channel` (`action`, `channel`)

- [ ] **Step 1: Write failing tests** — `applySettingsUpdate` with `maxRatio = 2` throws `UserFacingError` whose message starts with `Invalid value for automod.caps.maxRatio`; `addWords(["a"], "B, a ,, c")` → `{ words: ["a","b","c"], added: ["b","c"], skipped: ["a"] }`; 501 words → throws; `removeWords(["a","b"], "b, z")` → `{ words: ["a"], removed: ["b"], missing: ["z"] }`; `/automod filter name:caps enabled:false` turns caps off in settings; `/automod threshold caps percent:80` stores `maxRatio` 0.8; `/automod links allow domain:https://www.YouTube.com` stores `"youtube.com"`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Hint: in `execute`, `switch` on `getSubcommandGroup(false)` then `getSubcommand()`; keep each branch in its own small function.
- [ ] **Step 4: Run** `npm run check` → PASS.
- [ ] **Step 5: Document** `/automod` in `docs/commands.md`.
- [ ] **Step 6: Commit** `feat: add /automod command`.

---

### Task A5: Channel lock service, /lock, /unlock, /lockdown

**Files:**
- Create: `src/db/repositories/channel-locks.ts`, `src/features/locks/lock-service.ts`, `src/features/locks/commands.ts`, `src/features/locks/index.ts`
- Modify: `src/features/index.ts`, `docs/commands.md` (section "Locks")
- Test: `tests/db/channel-locks.test.ts`, `tests/features/locks/lock-service.test.ts`

**Interfaces:**
- Consumes: `channel_locks` table (F8).
- Produces:

```ts
export type OverwriteState = "allow" | "deny" | "neutral";
export interface ChannelLock { channelId: string; previousSendMessages: OverwriteState; reason: string; lockedBy: string; lockdown: boolean; createdAt: Date }
export class ChannelLocksRepository { constructor(db: AppDatabase); get(channelId: string): ChannelLock | null; create(l: Omit<ChannelLock, "createdAt">): void; delete(channelId: string): void; listLockdown(): ChannelLock[] }

export interface LockableChannel { id: string; getEveryoneSendState(): OverwriteState; setEveryoneSend(state: OverwriteState, reason: string): Promise<void>; sendNotice(text: string): Promise<void> }
export function toLockable(channel: TextChannel | NewsChannel): LockableChannel;
export class ChannelLockService {
  constructor(repo: ChannelLocksRepository, logger: Pick<Logger, "warn">);
  lock(ch: LockableChannel, o: { reason: string; lockedBy: string; lockdown: boolean }): Promise<"locked" | "already_locked">;
  unlock(ch: LockableChannel, reason: string): Promise<"unlocked" | "not_locked">;
  startLockdown(channels: LockableChannel[], o: { reason: string; lockedBy: string }): Promise<{ locked: number; skipped: number; failed: number }>;
  endLockdown(fetch: (channelId: string) => Promise<LockableChannel | null>, reason: string): Promise<{ unlocked: number; missing: number }>;
}
```

- `lock` records the current `@everyone` SendMessages state, then sets `deny`, then posts `This channel has been locked. Reason: <reason>`. `unlock` restores the recorded state exactly, deletes the record, posts `This channel has been unlocked.`.
- `endLockdown` only touches records with `lockdown = true`; a channel that no longer exists → delete its record and count it as `missing`.
- `toLockable` reads `channel.permissionOverwrites.cache.get(guild.roles.everyone.id)` (`allow.has(SendMessages)` → allow, `deny.has` → deny, else neutral) and writes with `permissionOverwrites.edit(everyoneId, { SendMessages: true | false | null }, { reason })`.
- Commands: `/lock channel? reason?` and `/unlock channel?` (moderator, `ManageChannels`); `/lockdown start reason?` and `/lockdown end` (admin). Replies: `Locked <#id>.`, `<#id> is already locked.`, `Unlocked <#id>.`, `<#id> is not locked by the bot.`, `Lockdown started: <n> channels locked, <n> skipped, <n> failed.`, `Lockdown ended: <n> channels unlocked.`. `/lockdown start` locks every text/announcement channel where the bot has `ManageChannels`. `/lockdown end` also ends raid mode when active (A6 adds that call).
- Each action also sends a moderation-log embed (`Channel locked`, `Channel unlocked`, `Lockdown started`, `Lockdown ended`).

- [ ] **Step 1: Write failing tests** with a fake channel:

```ts
class FakeChannel implements LockableChannel {
  notices: string[] = [];
  constructor(public id: string, public state: OverwriteState = "neutral") {}
  getEveryoneSendState() { return this.state; }
  async setEveryoneSend(s: OverwriteState) { this.state = s; }
  async sendNotice(t: string) { this.notices.push(t); }
}
let svc: ChannelLockService; let db: AppDatabase;
beforeEach(() => { db = createDatabase(":memory:").db; svc = new ChannelLockService(new ChannelLocksRepository(db), { warn: vi.fn() }); });

test("lock then unlock restores the previous state", async () => {
  const ch = new FakeChannel("c1", "allow");
  expect(await svc.lock(ch, { reason: "r", lockedBy: "m", lockdown: false })).toBe("locked");
  expect(ch.state).toBe("deny");
  expect(await svc.unlock(ch, "r")).toBe("unlocked");
  expect(ch.state).toBe("allow");
});
test("lock twice", async () => {
  const ch = new FakeChannel("c1");
  await svc.lock(ch, { reason: "r", lockedBy: "m", lockdown: false });
  expect(await svc.lock(ch, { reason: "r", lockedBy: "m", lockdown: false })).toBe("already_locked");
});
test("lockdown end leaves manual locks alone", async () => {
  const manual = new FakeChannel("manual"); const other = new FakeChannel("other");
  await svc.lock(manual, { reason: "r", lockedBy: "m", lockdown: false });
  await svc.startLockdown([manual, other], { reason: "raid", lockedBy: "bot" });
  const byId = new Map([["manual", manual], ["other", other]]);
  expect(await svc.endLockdown(async (id) => byId.get(id) ?? null, "over")).toEqual({ unlocked: 1, missing: 0 });
  expect(manual.state).toBe("deny");
  expect(other.state).toBe("neutral");
});
test("lock survives a restart", async () => {
  const ch = new FakeChannel("c1", "allow");
  await svc.lock(ch, { reason: "r", lockedBy: "m", lockdown: false });
  const fresh = new ChannelLockService(new ChannelLocksRepository(db), { warn: vi.fn() });
  await fresh.unlock(ch, "r");
  expect(ch.state).toBe("allow");
});
test("deleted channel counts as missing", async () => {
  await svc.startLockdown([new FakeChannel("gone")], { reason: "raid", lockedBy: "bot" });
  expect(await svc.endLockdown(async () => null, "over")).toEqual({ unlocked: 0, missing: 1 });
});
```

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** repository, service, `toLockable`, commands; register `locksFeature`.
- [ ] **Step 4: Run** `npm run check` → PASS.
- [ ] **Step 5: Manual check:** in a channel where `@everyone` has a green check on Send Messages, `/lock` then `/unlock` → the green check comes back (not grey).
- [ ] **Step 6: Commit** `feat: add channel lock and lockdown`.

---

### Task A6: Anti-raid and account-age gate

**Files:**
- Create: `src/features/antiraid/join-tracker.ts`, `src/features/antiraid/raid-service.ts`, `src/features/antiraid/antiraid-command.ts`, `src/features/antiraid/events.ts`, `src/features/antiraid/index.ts`
- Modify: `src/features/locks/commands.ts` (`/lockdown end` ends raid mode), `src/features/index.ts`, `docs/commands.md` (section "Anti-raid")
- Test: `tests/features/antiraid/join-tracker.test.ts`, `tests/features/antiraid/raid-service.test.ts`

**Interfaces:**
- Consumes: `ChannelLockService.startLockdown/endLockdown` (A5), `KvStore` (F8), `SlidingWindowCounter` (A2), `ctx.services.logs` (F5).
- Produces:
  - `isAccountTooYoung(createdAt: Date, now: Date, minDays: number): boolean` — `minDays === 0` → false.
  - `RAID_STATE_KEY = "raid"`, `RaidStateSchema = z.object({ startedAt: z.number(), endsAt: z.number() })`
  - `interface JoiningMember { id: string; accountCreatedAt: Date; dm(text: string): Promise<void>; kick(reason: string): Promise<void> }`
  - `class RaidService { constructor(deps: { kv: KvStore; config: ConfigService; locks: { start(reason: string): Promise<void>; end(reason: string): Promise<void> }; alert(text: string, embed: EmbedBuilder): Promise<void>; log(embed: EmbedBuilder): Promise<void> }); handleJoin(m: JoiningMember, now: number): Promise<"ok" | "raid_kick" | "age_kick" | "raid_started">; isRaidActive(): boolean; startRaid(now: number, joins: number): Promise<void>; endRaid(reason: "auto" | "manual"): Promise<boolean>; checkAutoEnd(now: number): Promise<void> }`
  - `raidAutoEndJob: Job<BotContext>` — name `raid-auto-end`, every 15 000 ms, calls `checkAutoEnd(Date.now())`.
- `handleJoin` order: anti-raid disabled → `"ok"`; raid active and `kickDuringRaid` → DM + kick → `"raid_kick"`; account too young → DM + kick → `"age_kick"`; record join; joins in window ≥ `joinThreshold` → `startRaid` → `"raid_started"`; else `"ok"`. A DM failure never stops the kick (wrap in try/catch).
- Exact texts: raid DM `This server is temporarily not accepting new members. Please try again later.`; age DM `Your account is too new to join this server. Accounts must be at least <n> days old.`; kick reasons `Anti-raid: joined during raid mode` and `Anti-raid: account younger than <n> days`.
- `startRaid` stores `{ startedAt, endsAt: now + autoEndMinutes * 60_000 }` in KV, runs lockdown with reason `Raid detected`, sends the alert (content = moderator role mentions, `allowedMentions: { roles: modRoleIds }`, embed `Raid detected` with joins, window, auto-end `<t:unix:R>`).
- `endRaid` returns false when no raid is active; otherwise ends the lockdown, deletes the KV key, logs `Raid mode ended` (`automatically` / `by a moderator`).
- `/antiraid view` and `/antiraid set` (admin) with optional options `enabled`, `join_threshold`, `join_window_seconds`, `kick_during_raid`, `auto_end_minutes`, `min_account_age_days`; no option given → `UserFacingError("Provide at least one option to change.")`.
- Event: `guildMemberAdd` (skip bots) → `handleJoin`; each kick is logged to the automod log.

- [ ] **Step 1: Write failing tests**

```ts
test("account age", () => {
  const now = new Date("2026-01-10");
  expect(isAccountTooYoung(new Date("2026-01-08"), now, 7)).toBe(true);
  expect(isAccountTooYoung(new Date("2025-12-01"), now, 7)).toBe(false);
  expect(isAccountTooYoung(new Date("2026-01-09"), now, 0)).toBe(false);
});

function setup(mutate?: (s: Settings) => void) {
  const ctx = createTestContext(); if (mutate) ctx.config.update(mutate);
  const locks = { start: vi.fn(), end: vi.fn() }; const alert = vi.fn(); const log = vi.fn();
  const svc = new RaidService({ kv: ctx.kv, config: ctx.config, locks, alert, log });
  return { ctx, svc, locks, alert };
}
const member = (id: string, ageDays = 365) => ({ id, accountCreatedAt: new Date(Date.now() - ageDays * 86_400_000), dm: vi.fn(), kick: vi.fn() });

test("10 joins in 10s start a raid once, later joiners are kicked", async () => {
  const { svc, locks, alert } = setup();
  const results = [];
  for (let i = 0; i < 12; i++) results.push(await svc.handleJoin(member(`m${i}`), 1000 + i * 100));
  expect(results.slice(0, 9).every((r) => r === "ok")).toBe(true);
  expect(results[9]).toBe("raid_started");
  expect(results.slice(10)).toEqual(["raid_kick", "raid_kick"]);
  expect(locks.start).toHaveBeenCalledOnce();
  expect(alert).toHaveBeenCalledOnce();
});
test("young account is kicked even if the DM fails", async () => {
  const { svc } = setup((s) => { s.antiRaid.minAccountAgeDays = 7; });
  const m = member("y", 1); m.dm.mockRejectedValue(new Error("Cannot send messages to this user"));
  expect(await svc.handleJoin(m, Date.now())).toBe("age_kick");
  expect(m.kick).toHaveBeenCalledWith("Anti-raid: account younger than 7 days");
});
test("disabled does nothing", async () => {
  const { svc } = setup((s) => { s.antiRaid.enabled = false; s.antiRaid.minAccountAgeDays = 7; });
  expect(await svc.handleJoin(member("y", 1), Date.now())).toBe("ok");
});
test("raid state survives a restart and auto-ends", async () => {
  const { ctx, svc, locks } = setup();
  await svc.startRaid(0, 10);
  const fresh = new RaidService({ kv: ctx.kv, config: ctx.config, locks, alert: vi.fn(), log: vi.fn() });
  expect(fresh.isRaidActive()).toBe(true);
  await fresh.checkAutoEnd(15 * 60_000 - 1);
  expect(fresh.isRaidActive()).toBe(true);
  await fresh.checkAutoEnd(15 * 60_000);
  expect(fresh.isRaidActive()).toBe(false);
  expect(locks.end).toHaveBeenCalledOnce();
});
test("endRaid when no raid", async () => expect(await setup().svc.endRaid("manual")).toBe(false));
```

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Hint: keep one `SlidingWindowCounter` with the single key `"joins"`; window = `joinWindowSeconds * 1000`.
- [ ] **Step 4: Run** `npm run check` → PASS.
- [ ] **Step 5: Manual check** with `/antiraid set join_threshold:2 join_window_seconds:60`: have two accounts join → lockdown + alert; a third join → kicked; `/lockdown end` → channels restored and raid ended. Reset the threshold afterwards.
- [ ] **Step 6: Commit** `feat: add anti-raid protection and account age gate`.

---

### Task A7: Verification

**Files:**
- Create: `src/utils/roles.ts`, `src/features/verification/verification-command.ts`, `src/features/verification/verify-button.ts`, `src/features/verification/index.ts`
- Modify: `src/features/index.ts`, `docs/commands.md` (section "Verification")
- Test: `tests/utils/roles.test.ts`, `tests/features/verification/verify-button.test.ts`

**Interfaces:**
- Produces:
  - `DANGEROUS_PERMISSIONS: bigint` — OR of Administrator, ManageGuild, ManageRoles, ManageChannels, BanMembers, KickMembers, ModerateMembers, ManageMessages, MentionEveryone, ManageWebhooks.
  - `type RoleCheck = "ok" | "everyone" | "managed" | "too_high" | "dangerous"`
  - `checkAssignableRole(role: { id: string; managed: boolean; position: number; permissions: bigint }, guild: { everyoneRoleId: string; botTopPosition: number }): RoleCheck` — check order everyone → managed → too_high (`position >= botTopPosition`) → dangerous.
  - `ROLE_CHECK_MESSAGES: Record<Exclude<RoleCheck, "ok">, string>`: everyone `"The @everyone role cannot be assigned."`, managed `"That role is managed by an integration and cannot be assigned."`, too_high `"That role is above or equal to my highest role. Move my role higher first."`, dangerous `"That role has moderator or admin permissions and cannot be self-assigned."`. (Reused by role menus in Phase 2.)
  - `/verification setup channel role` (admin): validates the role with `checkAssignableRole`, posts an embed titled `Verification` with description `Click the button below to verify and get access to the server.` and a green button `Verify` (`customId("verify", "click")`), saves `verification = { enabled: true, channelId, verifiedRoleId }`. `/verification disable` sets `enabled: false`.
  - `verifyButton: ComponentHandler` (prefix `verify`, access `everyone`) replies ephemerally:
    - disabled or role missing → `Verification is not set up.`
    - already has the role → `You are already verified.`
    - account younger than `antiRaid.minAccountAgeDays` (when > 0) → `Your account is too new to verify.`
    - otherwise adds the role → `You are now verified. Welcome!`

- [ ] **Step 1: Write failing tests** — role checks: `id === everyoneRoleId` → `"everyone"`; managed → `"managed"`; `position` 5 with bot top 5 → `"too_high"`; role with `ManageMessages` → `"dangerous"`; plain role at position 2 with bot top 5 → `"ok"`. Button: build a fake button interaction whose `member.roles.cache.has` and `member.roles.add` are `vi.fn()`; assert each of the four replies above.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement**; register `verificationFeature`.
- [ ] **Step 4: Run** `npm run check` → PASS.
- [ ] **Step 5: Manual check** with your target account: click Verify → role granted; click again → already verified.
- [ ] **Step 6: Commit** `feat: add button verification`.

---

## Phase 1 (P2) exit criteria

- [ ] Every automod filter triggers on the test server and respects exemptions.
- [ ] `/lock`, `/unlock`, `/lockdown` restore channel permissions exactly.
- [ ] A simulated raid (low threshold) locks the server, kicks new joiners and auto-ends.
- [ ] Verification grants the role.
- [ ] `docs/commands.md` sections "Automod", "Locks", "Anti-raid", "Verification" complete.
