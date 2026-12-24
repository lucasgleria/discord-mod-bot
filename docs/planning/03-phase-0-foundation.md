# Phase 0 — Foundation Implementation Plan

> **How to read this plan:** do the tasks in the order shown. Each step is a checkbox (`- [ ]`) you tick as you go. Every task names its owner, P1 or P2. Read [01-design-spec.md](01-design-spec.md) and [02-roadmap.md](02-roadmap.md) first.

**Goal:** A running bot skeleton: it connects to the test server, answers `/ping`, persists settings and cases in SQLite, and has the shared framework every feature plugs into.

**Architecture:** P1 builds the framework (env, logger, permissions, command/component/event routing, scheduler, client, release packaging and a smoke deploy to Wispbyte). P2 builds persistence (database, schema, settings, cases) and the first real command, `/config`. Features talk only through `src/core/contracts.ts`.

**Tech Stack:** Node.js 24, TypeScript 5 (strict, ESM, `moduleResolution: "Bundler"`), discord.js 14, better-sqlite3, drizzle-orm/drizzle-kit, zod, pino, vitest, biome, tsup, tsx.

**Spec:** [01-design-spec.md](01-design-spec.md)

## Global Constraints

- All code, comments, identifiers, commit messages, docs and bot-visible text are in English.
- Node.js `>=24`; `"type": "module"`; TypeScript `strict: true`, `noUncheckedIndexedAccess: true`.
- No relative-import `.js` extensions: dev runs through `tsx`, build through `tsup` (bundles `src/index.ts`, dependencies external).
- Client default `allowedMentions: { parse: [] }`.
- Every settings field has a default; `SettingsSchema.parse({})` must equal spec §6.2 values.
- Snowflake regex: `/^\d{17,20}$/`.
- Reason max length 512, default `"No reason provided"`.
- `npm run check` (lint + typecheck + tests) passes before every PR.
- Owner tags: **[P1]** and **[P2]** on every task. Branch `p1/<task-id>-<slug>` / `p2/<task-id>-<slug>`.

## Review Focus

- A reason or setting value containing `@everyone` / `<@&role>` echoed by the bot must not ping anyone → client `allowedMentions` test in F6.
- A settings row that is corrupt JSON or missing newer keys (after an upgrade) must load as defaults/merged defaults, never crash or overwrite → tests in F9.
- A handler that throws after `deferReply()` must still show the error (via `editReply`) → router test in F5.
- `DATABASE_PATH` pointing into a folder that does not exist yet (fresh server) must be created → test in F8.
- A scheduled job that throws or runs longer than its interval must not stop or overlap itself → scheduler tests in F4.

## Task order and dependencies

```
P1: F1 ──> F2 ──> F3 ──> F4 ──> F5 (needs F9, F10) ──> F6 (needs F8) ──> F12 (needs F11)
P2:        F7 ──> F8 ──> F9 ──> F10 ──────────────────> F11 (needs F5)
```
F1 must merge before anyone else starts. If P2 is behind when P1 reaches F5, P1 reviews or pairs on F9/F10 first.

---

### Task F1 [P1]: Repository scaffold, tooling and CI

**Files:**
- Create: `package.json`, `tsconfig.json`, `biome.json`, `vitest.config.ts`, `tsup.config.ts`, `drizzle.config.ts`, `.gitignore`, `.gitattributes`, `.npmrc`, `.env.example`, `.nvmrc` (`24`), `.github/workflows/ci.yml`, `.github/pull_request_template.md`, `CONTRIBUTING.md`, `src/index.ts`, `tests/smoke.test.ts`
- Modify: `README.md` (already written during planning)

**Interfaces:**
- Produces: npm scripts used by everyone:
  `dev` (`tsx watch src/index.ts`), `build` (`tsup`), `start` (`node dist/index.js`), `lint` (`biome check .`), `format` (`biome check --write .`), `typecheck` (`tsc --noEmit`), `test` (`vitest run`), `test:watch` (`vitest`), `check` (`npm run lint && npm run typecheck && npm test`), `db:generate` (`drizzle-kit generate`).

- [ ] **Step 1: Initialise the project** — `npm init -y`, then install runtime deps `discord.js better-sqlite3 drizzle-orm zod pino` and dev deps `typescript tsx tsup vitest @biomejs/biome drizzle-kit pino-pretty @types/node @types/better-sqlite3`.
- [ ] **Step 2: Write config files.** `tsconfig.json`: `target ES2023`, `module ESNext`, `moduleResolution Bundler`, `strict`, `noUncheckedIndexedAccess`, `esModuleInterop`, `skipLibCheck`, `include ["src","tests"]`. `vitest.config.ts`: `include: ["tests/**/*.test.ts"]`, `environment: "node"`. `tsup.config.ts`: entry `src/index.ts`, format `esm`, target `node24`, `clean: true`. `drizzle.config.ts`: dialect `sqlite`, schema `src/db/schema.ts`, out `drizzle`. `.gitignore`: `node_modules`, `dist`, `data`, `.env`, `*.db*`. `.env.example`: every key from spec §6.1 with empty or default values.
- [ ] **Step 3: Write the smoke test** `tests/smoke.test.ts`: `expect(1 + 1).toBe(2)`; `src/index.ts`: `console.log("bot starting")`.
- [ ] **Step 4: Run** `npm run check` → Expected: lint clean, typecheck clean, 1 test passed.
- [ ] **Step 5: CI** `.github/workflows/ci.yml`: on `pull_request` and push to `main`; `actions/setup-node` with `node-version-file: .nvmrc` and npm cache; steps `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`.
- [ ] **Step 6: Docs.** `CONTRIBUTING.md`: branch naming, Conventional Commits, PR review rule, "never commit `.env`", how to run locally, migration rule from the roadmap. PR template: Summary / How to test / Checklist (`npm run check` passes, docs updated). `README.md`: replace the "Getting started" placeholder with the real local setup commands.
- [ ] **Step 7: Commit, push to `main` (initial commit only), enable branch protection** (require PR, 1 approval, CI status check).

```bash
git add -A && git commit -m "chore: scaffold project, tooling and CI"
```

---

### Task F2 [P1]: Environment loading and logger

**Files:**
- Create: `src/config/env.ts`, `src/core/logger.ts`
- Test: `tests/config/env.test.ts`

**Interfaces:**
- Produces:
  - `EnvSchema` (zod), `type Env = z.infer<typeof EnvSchema>`
  - `loadEnv(source?: Record<string, string | undefined>): Env` — throws `EnvError` whose `message` lists every invalid key, one per line.
  - `class EnvError extends Error`
  - `createLogger(env: Pick<Env, "LOG_LEVEL" | "NODE_ENV">): Logger` (pino `Logger`; `pino-pretty` transport only when `NODE_ENV === "development"`).

- [ ] **Step 1: Write failing tests**

```ts
const valid = { DISCORD_TOKEN: "abc", DISCORD_CLIENT_ID: "123456789012345678", DISCORD_GUILD_ID: "123456789012345678" };

test("applies defaults", () => {
  const env = loadEnv(valid);
  expect(env.DATABASE_PATH).toBe("./data/bot.db");
  expect(env.LOG_LEVEL).toBe("info");
  expect(env.NODE_ENV).toBe("development");
});
test("lists every invalid key", () => {
  expect(() => loadEnv({ DISCORD_CLIENT_ID: "12" })).toThrowError(/DISCORD_TOKEN[\s\S]*DISCORD_CLIENT_ID[\s\S]*DISCORD_GUILD_ID/);
});
test("rejects unknown log level", () => {
  expect(() => loadEnv({ ...valid, LOG_LEVEL: "loud" })).toThrow(EnvError);
});
```

- [ ] **Step 2: Run** `npx vitest run tests/config/env.test.ts` → FAIL (module not found).
- [ ] **Step 3: Implement** `loadEnv` with `EnvSchema.safeParse(source ?? process.env)`; build the message from `error.issues` as `"<path>: <message>"` lines. Implement `createLogger`.
- [ ] **Step 4: Run** the test → PASS.
- [ ] **Step 5: Commit** `feat: add env validation and logger`.

---

### Task F3 [P1]: Errors, embeds and permission checks

**Files:**
- Create: `src/core/errors.ts`, `src/core/embeds.ts`, `src/core/permissions.ts`
- Test: `tests/core/permissions.test.ts`, `tests/core/embeds.test.ts`

**Interfaces:**
- Produces:
  - `class UserFacingError extends Error` (message is shown to the user as-is)
  - `Colors = { info: 0x5865f2, success: 0x57f287, warning: 0xfee75c, danger: 0xed4245 } as const`
  - `infoEmbed(title: string, description?: string): EmbedBuilder`, plus `successEmbed`, `warningEmbed`, `dangerEmbed` with the same signature
  - `truncate(text: string, max?: number): string` — default `max = 1024`; longer text is cut to `max - 1` chars + `"…"`
  - `type AccessLevel = "everyone" | "moderator" | "admin"`
  - `interface MemberAccessInfo { isOwner: boolean; permissions: bigint; roleIds: string[] }`
  - `hasAccess(member: MemberAccessInfo, level: AccessLevel, roles: { modRoleIds: string[]; adminRoleIds: string[] }): boolean`
  - `toAccessInfo(member: GuildMember): MemberAccessInfo`
  - `interface HierarchySubject { id: string; topRolePosition: number }`
  - `type HierarchyResult = "ok" | "self" | "owner" | "bot" | "actor_too_low" | "bot_too_low"`
  - `checkHierarchy(p: { actor: HierarchySubject; target: HierarchySubject | null; targetId: string; bot: HierarchySubject; ownerId: string }): HierarchyResult`
  - `HIERARCHY_MESSAGES: Record<Exclude<HierarchyResult, "ok">, string>` with exactly:
    - self: `"You cannot moderate yourself."`
    - owner: `"You cannot moderate the server owner."`
    - bot: `"I cannot moderate myself."`
    - actor_too_low: `"You cannot moderate a member whose highest role is equal to or above yours."`
    - bot_too_low: `"I cannot moderate this member because their highest role is equal to or above mine."`

Rules from spec §7. Check order in `checkHierarchy`: self → owner → bot → (target null ⇒ ok) → actor_too_low (skipped when actor is owner) → bot_too_low.

- [ ] **Step 1: Write failing tests**

```ts
const P = PermissionFlagsBits;
const roles = { modRoleIds: ["mod"], adminRoleIds: ["adm"] };
const m = (o: Partial<MemberAccessInfo>): MemberAccessInfo => ({ isOwner: false, permissions: 0n, roleIds: [], ...o });

test.each([
  [m({}), "everyone", true],
  [m({}), "moderator", false],
  [m({ roleIds: ["mod"] }), "moderator", true],
  [m({ roleIds: ["mod"] }), "admin", false],
  [m({ permissions: P.ModerateMembers }), "moderator", true],
  [m({ permissions: P.ManageGuild }), "admin", true],
  [m({ permissions: P.Administrator }), "admin", true],
  [m({ roleIds: ["adm"] }), "moderator", true],
  [m({ isOwner: true }), "admin", true],
] as const)("hasAccess %#", (member, level, expected) => {
  expect(hasAccess(member, level, roles)).toBe(expected);
});

const s = (id: string, pos: number) => ({ id, topRolePosition: pos });
const base = { actor: s("a", 5), target: s("t", 3), targetId: "t", bot: s("b", 10), ownerId: "o" };
test("ok", () => expect(checkHierarchy(base)).toBe("ok"));
test("self", () => expect(checkHierarchy({ ...base, targetId: "a", target: s("a", 5) })).toBe("self"));
test("owner", () => expect(checkHierarchy({ ...base, targetId: "o", target: s("o", 1) })).toBe("owner"));
test("bot", () => expect(checkHierarchy({ ...base, targetId: "b", target: s("b", 10) })).toBe("bot"));
test("equal role is too low", () => expect(checkHierarchy({ ...base, target: s("t", 5) })).toBe("actor_too_low"));
test("owner actor skips actor check", () => expect(checkHierarchy({ ...base, actor: s("o", 1) })).toBe("ok"));
test("bot too low", () => expect(checkHierarchy({ ...base, target: s("t", 4), bot: s("b", 4) })).toBe("bot_too_low"));
test("non-member target", () => expect(checkHierarchy({ ...base, target: null })).toBe("ok"));
```

`tests/core/embeds.test.ts`: `truncate("a".repeat(1100))` has length 1024 and ends with `"…"`; `truncate("short")` is unchanged.

- [ ] **Step 2: Run** both test files → FAIL.
- [ ] **Step 3: Implement** the three modules. `hasAccess` uses bitwise `(permissions & flag) === flag`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: add errors, embed helpers and permission checks`.

---

### Task F4 [P1]: Scheduler and production build

**Files:**
- Create: `src/core/scheduler.ts`
- Test: `tests/core/scheduler.test.ts`

**Interfaces:**
- Produces:
  - `interface Job<C> { name: string; intervalMs: number; run(ctx: C): Promise<void> }`
  - `class Scheduler<C> { constructor(logger: Pick<Logger, "error">); start(jobs: Job<C>[], ctx: C): void; stop(): void }`
  - Rules: first run happens after one `intervalMs`; a tick is skipped while the previous run of the same job is still pending; a thrown error is logged with the job name and the job keeps running.

- [ ] **Step 1: Write failing tests** (use `vi.useFakeTimers()`)

```ts
test("runs every interval", async () => {
  const run = vi.fn().mockResolvedValue(undefined);
  const s = new Scheduler({ error: vi.fn() });
  s.start([{ name: "j", intervalMs: 1000, run }], {});
  await vi.advanceTimersByTimeAsync(3000);
  expect(run).toHaveBeenCalledTimes(3);
  s.stop();
});
test("keeps running after an error", async () => {
  const error = vi.fn();
  const run = vi.fn().mockRejectedValueOnce(new Error("boom")).mockResolvedValue(undefined);
  const s = new Scheduler({ error });
  s.start([{ name: "j", intervalMs: 1000, run }], {});
  await vi.advanceTimersByTimeAsync(2000);
  expect(error).toHaveBeenCalledOnce();
  expect(run).toHaveBeenCalledTimes(2);
  s.stop();
});
test("does not overlap a slow run", async () => {
  let release!: () => void;
  const run = vi.fn(() => new Promise<void>((r) => { release = r; }));
  const s = new Scheduler({ error: vi.fn() });
  s.start([{ name: "j", intervalMs: 1000, run }], {});
  await vi.advanceTimersByTimeAsync(3000);
  expect(run).toHaveBeenCalledTimes(1);
  release();
  await vi.advanceTimersByTimeAsync(1000);
  expect(run).toHaveBeenCalledTimes(2);
  s.stop();
});
```

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** with one `setInterval` per job and a `running` flag per job.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Verify the production build** (this is what runs on Wispbyte, spec §10): `npm run build`, then `node dist/index.js` with no `.env` → Expected: `dist/index.js` exists and the bundle runs (it prints `bot starting` now; after F2/F6 it prints the env error and exits 1).
- [ ] **Step 6: Commit** `feat: add job scheduler`.

---

### Task F5 [P1]: Contracts, context, command framework and router

Depends on F9 (`Settings`, `LOG_KINDS`) and F10 (`Case`, `CasesRepository`) being merged.

**Files:**
- Create: `src/core/contracts.ts`, `src/core/context.ts`, `src/core/command.ts`, `src/core/router.ts`, `src/core/services.ts`, `src/features/index.ts`, `tests/helpers/fakes.ts`
- Test: `tests/core/router.test.ts`

**Interfaces:**
- Consumes: `UserFacingError`, `hasAccess`, `toAccessInfo`, `AccessLevel` (F3); `Job` (F4); `ConfigService`, `Settings`, `LOG_KINDS` (F9); `CasesRepository`, `Case` (F10); `AppDatabase`, `KvStore` (F8); `Env` (F2).
- Produces (`src/core/contracts.ts`):

```ts
export interface ModerationInput { targetId: string; moderatorId: string; reason?: string }
export interface ModerationService {
  warn(i: ModerationInput): Promise<Case>;
  timeout(i: ModerationInput & { durationMs: number }): Promise<Case>;
  removeTimeout(i: ModerationInput): Promise<Case>;
  kick(i: ModerationInput): Promise<Case>;
  ban(i: ModerationInput & { durationMs?: number; deleteMessageSeconds?: number }): Promise<Case>;
  unban(i: ModerationInput): Promise<Case>;
  note(i: ModerationInput & { reason: string }): Promise<Case>;
}
export type LogKind = (typeof LOG_KINDS)[number];
export interface LogPayload { embeds: EmbedBuilder[]; files?: AttachmentBuilder[]; allowedMentions?: MessageMentionOptions; content?: string }
export interface LogService {
  send(kind: LogKind, payload: LogPayload): Promise<void>;
  logCase(c: Case, event?: "created" | "reason_updated" | "voided"): Promise<void>;
}
export interface AppealsGateway { offerAppeal(user: User): Promise<boolean> }
export interface Services { moderation: ModerationService; logs: LogService; appeals: AppealsGateway }
```

  `ModerationService` does **not** check role hierarchy; callers do (commands use `assertCanModerate`, added in M3).
- Produces (`src/core/context.ts`):
  `interface BotContext { client: Client; env: Env; logger: Logger; db: AppDatabase; kv: KvStore; config: ConfigService; cases: CasesRepository; services: Services }`
- Produces (`src/core/command.ts`):

```ts
export interface SlashCommand {
  data: { name: string; toJSON(): RESTPostAPIChatInputApplicationCommandsJSONBody };
  access: AccessLevel;
  execute(interaction: ChatInputCommandInteraction, ctx: BotContext): Promise<void>;
}
export type ComponentInteraction = ButtonInteraction | ModalSubmitInteraction | StringSelectMenuInteraction;
export interface ComponentHandler {
  prefix: string;          // matches customId "<prefix>:<rest>"
  access: AccessLevel;     // checked only for interactions inside the guild; DMs pass with "everyone" only
  handle(interaction: ComponentInteraction, args: string[], ctx: BotContext): Promise<void>; // args = customId split by ":" after the prefix
}
export interface EventHandler<K extends keyof ClientEvents = keyof ClientEvents> {
  event: K; once?: boolean;
  handle(ctx: BotContext, ...args: ClientEvents[K]): Promise<void>;
}
export interface Feature { name: string; commands?: SlashCommand[]; components?: ComponentHandler[]; events?: EventHandler[]; jobs?: Job<BotContext>[] }
export function customId(prefix: string, ...args: (string | number)[]): string; // throws if result > 100 chars
```

- Produces (`src/core/router.ts`): `createInteractionRouter(features: Feature[], getCtx: () => BotContext): (interaction: Interaction) => Promise<void>`
  - Unknown command or prefix: log a warning, reply ephemeral `"This interaction is no longer available."`.
  - Access denied: ephemeral `"You do not have permission to use this."`.
  - `UserFacingError`: ephemeral with its message.
  - Other errors: log with a random 8-char hex `ref`, ephemeral `"Something went wrong. Reference: <ref>"`.
  - Use `followUp` if already replied, `editReply` if deferred, else `reply`.
- Produces (`src/core/services.ts`): `createStubServices(): Services` — moderation methods throw `UserFacingError("Moderation is not available yet.")`, logs are no-ops, `offerAppeal` returns `false`. Later tasks replace entries in `buildServices`.
- Produces (`src/features/index.ts`): `export const features: Feature[] = [];` — each feature appends itself.
- Produces (`tests/helpers/fakes.ts`), used by every later command test:
  - `createTestContext(overrides?: Partial<BotContext>): BotContext` — in-memory DB (`createDatabase(":memory:")`), real `ConfigService`, `CasesRepository`, `KvStore`, stub services, silent logger, `client` = `{ user: { id: "bot" } }` cast.
  - `fakeChatInput(o: { commandName: string; subcommand?: string; subcommandGroup?: string; options?: Record<string, unknown>; member?: Partial<MemberAccessInfo> & { id?: string }; channelId?: string }): FakeChatInput` — records `replies: { content?: string; embeds?: unknown[]; ephemeral: boolean }[]`, supports `reply`, `deferReply`, `editReply`, `followUp`, `options.getString/getInteger/getBoolean/getUser/getRole/getChannel/getSubcommand/getSubcommandGroup`, `inGuild()`, `replied`, `deferred`.
  - `fakeButton(o: { customId: string; member?: ...; inGuild?: boolean }): FakeButton` with the same recording.

- [ ] **Step 1: Write failing router tests**

```ts
const ok: SlashCommand = { data: { name: "ok", toJSON: () => ({}) as never }, access: "everyone", execute: async (i) => { await i.reply("hi"); } };
const modOnly: SlashCommand = { ...ok, data: { ...ok.data, name: "mod" }, access: "moderator" };
const userErr: SlashCommand = { ...ok, data: { ...ok.data, name: "uerr" }, execute: async () => { throw new UserFacingError("Nope."); } };
const crashAfterDefer: SlashCommand = { ...ok, data: { ...ok.data, name: "crash" }, execute: async (i) => { await i.deferReply(); throw new Error("x"); } };
const route = createInteractionRouter([{ name: "t", commands: [ok, modOnly, userErr, crashAfterDefer] }], () => createTestContext());

test("runs command", async () => { const i = fakeChatInput({ commandName: "ok" }); await route(i as never); expect(i.replies[0]?.content).toBe("hi"); });
test("denies access", async () => { const i = fakeChatInput({ commandName: "mod" }); await route(i as never); expect(i.replies[0]).toMatchObject({ content: "You do not have permission to use this.", ephemeral: true }); });
test("user-facing error", async () => { const i = fakeChatInput({ commandName: "uerr" }); await route(i as never); expect(i.replies[0]).toMatchObject({ content: "Nope.", ephemeral: true }); });
test("unexpected error after defer uses editReply", async () => {
  const i = fakeChatInput({ commandName: "crash" }); await route(i as never);
  expect(i.replies.at(-1)?.content).toMatch(/^Something went wrong\. Reference: [0-9a-f]{8}$/);
});
test("unknown command", async () => { const i = fakeChatInput({ commandName: "nope" }); await route(i as never); expect(i.replies[0]?.content).toBe("This interaction is no longer available."); });
test("component args", async () => {
  const handle = vi.fn();
  const r = createInteractionRouter([{ name: "c", components: [{ prefix: "x", access: "everyone", handle }] }], () => createTestContext());
  await r(fakeButton({ customId: "x:1:abc" }) as never);
  expect(handle.mock.calls[0]?.[1]).toEqual(["1", "abc"]);
});
```

Also test `customId("p", "a".repeat(120))` throws.

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** contracts, context type, command types, `customId`, router, stub services, fakes.
- [ ] **Step 4: Run** `npm run check` → PASS.
- [ ] **Step 5: Write `docs/architecture.md`**: folder layout, how a request flows (gateway → router → command → service → repository), how to add a feature (create folder, export a `Feature`, append to `src/features/index.ts`), and how to test with `createTestContext` / `fakeChatInput`.
- [ ] **Step 6: Commit** `feat: add service contracts, command framework and interaction router`.

---

### Task F6 [P1]: Client bootstrap, command registration and /ping

Depends on F5 and F8.

**Files:**
- Create: `src/core/client.ts`, `src/core/register.ts`, `src/features/core/ping.ts`, `src/features/core/index.ts`
- Modify: `src/index.ts`, `src/features/index.ts`
- Test: `tests/core/client.test.ts`, `tests/features/core/ping.test.ts`

**Interfaces:**
- Produces:
  - `createClient(): Client` — intents and partials from spec §5, `allowedMentions: { parse: [] }`.
  - `registerCommands(env: Env, features: Feature[]): Promise<void>` — `REST.put(Routes.applicationGuildCommands(clientId, guildId), { body })`; throws if two commands share a name.
  - `src/index.ts` startup order: `process.loadEnvFile()` inside try/catch (a missing `.env` is fine: on Wispbyte the variables may come from the panel) → `loadEnv` (on `EnvError` print and `process.exit(1)`) → `createLogger` → `createDatabase(env.DATABASE_PATH)` → build `BotContext` (services from `createStubServices()` for now) → `registerCommands` → register event handlers from all features (`once` vs `on`, each wrapped in try/catch + log) → `client.on("interactionCreate", router)` → `client.login` → on `ready` start `Scheduler` with all feature jobs → `process.on("unhandledRejection", log)` → `SIGTERM`/`SIGINT`: stop scheduler, `client.destroy()`, close DB, exit 0.
  - `/ping` (everyone): ephemeral `"Pong! Gateway latency: <n> ms"`.

- [ ] **Step 1: Write failing tests**

```ts
test("client never pings by default", () => {
  expect(createClient().options.allowedMentions).toEqual({ parse: [] });
});
test("client has required intents", () => {
  const i = createClient().options.intents;
  for (const f of [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildModeration, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent, GatewayIntentBits.DirectMessages]) expect(i.has(f)).toBe(true);
});
test("ping replies ephemerally", async () => {
  const ctx = createTestContext({ client: { ws: { ping: 42 }, user: { id: "bot" } } as never });
  const i = fakeChatInput({ commandName: "ping" });
  await ping.execute(i as never, ctx);
  expect(i.replies[0]).toMatchObject({ content: "Pong! Gateway latency: 42 ms", ephemeral: true });
});
```

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** client, registration, ping, startup.
- [ ] **Step 4: Run** `npm run check` → PASS.
- [ ] **Step 5: Manual check** — put your dev token in `.env`, `npm run dev`. Expected: log line `ready` with the bot tag; `/ping` in the test server answers; `Ctrl+C` exits cleanly; `data/bot.db` exists.
- [ ] **Step 6: Commit** `feat: bootstrap client, register commands and add /ping`.

---

### Task F7 [P2]: Duration parsing and formatting

A good first TDD task: pure functions, no Discord.

**Files:**
- Create: `src/utils/duration.ts`
- Test: `tests/utils/duration.test.ts`

**Interfaces:**
- Produces:
  - `SECOND = 1_000`, `MINUTE = 60_000`, `HOUR = 3_600_000`, `DAY = 86_400_000`, `WEEK = 604_800_000`
  - `parseDuration(input: string, opts?: { min?: number; max?: number }): number | null`
  - `formatDuration(ms: number): string`
- Rules: units `s m h d w`, case-insensitive, combinable, optional spaces between parts (`"1h 30m"`). A unit is required. Returns `null` for empty, unknown units, negative or zero totals, or results outside `[min, max]`. `formatDuration` uses the largest units first, singular/plural words, skips zero parts, `0` → `"0 seconds"`.

- [ ] **Step 1: Write failing tests**

```ts
test.each([
  ["10m", 10 * MINUTE], ["1h30m", 90 * MINUTE], ["1h 30m", 90 * MINUTE],
  ["2D", 2 * DAY], ["1w", WEEK], ["45s", 45 * SECOND],
])("parses %s", (input, ms) => expect(parseDuration(input)).toBe(ms));

test.each(["", "abc", "10", "0m", "-5m", "5y", "m"])("rejects %j", (input) => expect(parseDuration(input)).toBeNull());

test("respects max", () => expect(parseDuration("29d", { max: 28 * DAY })).toBeNull());
test("respects min", () => expect(parseDuration("30s", { min: MINUTE })).toBeNull());
test("max is inclusive", () => expect(parseDuration("28d", { max: 28 * DAY })).toBe(28 * DAY));

test.each([
  [90 * MINUTE, "1 hour 30 minutes"], [SECOND, "1 second"], [WEEK, "1 week"],
  [DAY + HOUR + MINUTE + SECOND, "1 day 1 hour 1 minute 1 second"], [0, "0 seconds"],
])("formats %d", (ms, text) => expect(formatDuration(ms)).toBe(text));
```

- [ ] **Step 2: Run** `npx vitest run tests/utils/duration.test.ts` → FAIL (cannot find module).
- [ ] **Step 3: Implement.** Hint: strip spaces, check the whole string matches `/^(\d+[smhdw])+$/i`, then loop over `/(\d+)([smhdw])/gi` matches and add `value * unitMs`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: add duration parsing and formatting`.

---

### Task F8 [P2]: Database, full schema and key-value store

**Files:**
- Create: `src/db/schema.ts`, `src/db/client.ts`, `src/db/repositories/kv.ts`, `drizzle/` (generated)
- Test: `tests/db/client.test.ts`, `tests/db/kv.test.ts`

**Interfaces:**
- Produces:
  - `type AppDatabase = BetterSQLite3Database<typeof schema>`
  - `createDatabase(path: string): { db: AppDatabase; close(): void }` — creates the parent folder when `path !== ":memory:"`, sets `PRAGMA journal_mode = WAL` and `foreign_keys = ON`, runs `migrate(db, { migrationsFolder: "drizzle" })`.
  - `class KvStore { constructor(db: AppDatabase); get<T>(key: string, schema: z.ZodType<T>): T | null; set(key: string, value: unknown): void; delete(key: string): void }` — stored as JSON; unparsable or schema-invalid values return `null`.
  - Tables (SQL names in snake_case; timestamps stored as integer ms via drizzle `integer(..., { mode: "timestamp_ms" })`):

| Table | Columns |
|---|---|
| `settings` | `id` int PK (always 1), `data` text not null, `updated_at` ts |
| `cases` | `id` int PK autoincrement, `type` text not null, `target_id` text not null, `moderator_id` text not null, `reason` text not null, `duration_ms` int null, `expires_at` ts null, `active` int(boolean) not null default true, `created_at` ts not null; index on `target_id`; index on (`type`, `active`, `expires_at`) |
| `kv_state` | `key` text PK, `value` text not null |
| `channel_locks` | `channel_id` text PK, `previous_send_messages` text not null (`allow`/`deny`/`neutral`), `reason` text not null, `locked_by` text not null, `lockdown` int(boolean) not null, `created_at` ts not null |
| `tickets` | `id` int PK autoincrement, `user_id` text not null, `channel_id` text unique null, `status` text not null (`open`/`closed`), `opened_at` ts not null, `closed_at` ts null, `closed_by` text null, `close_reason` text null; index on (`user_id`, `status`) |
| `appeals` | `id` int PK autoincrement, `user_id` text not null, `ban_reason_answer` text not null, `unban_reason_answer` text not null, `status` text not null (`pending`/`accepted`/`denied`), `reviewer_id` text null, `review_reason` text null, `staff_message_id` text null, `created_at` ts not null, `reviewed_at` ts null; index on (`user_id`, `status`) |
| `role_menus` | `id` int PK autoincrement, `channel_id` text not null, `message_id` text null, `title` text not null, `description` text null, `created_at` ts not null |
| `role_menu_items` | `menu_id` int not null FK → `role_menus.id` on delete cascade, `role_id` text not null, `label` text not null, `emoji` text null, `position` int not null; PK (`menu_id`, `role_id`) |

- [ ] **Step 1: Write failing tests**

```ts
test("creates every table", () => {
  const { db } = createDatabase(":memory:");
  const rows = db.all<{ name: string }>(sql`select name from sqlite_master where type = 'table'`);
  const names = rows.map((r) => r.name);
  for (const t of ["settings", "cases", "kv_state", "channel_locks", "tickets", "appeals", "role_menus", "role_menu_items"]) expect(names).toContain(t);
});
test("creates a missing parent folder", () => {
  const dir = join(tmpdir(), `modbot-${Date.now()}`);
  const { close } = createDatabase(join(dir, "nested", "bot.db"));
  close();
  expect(existsSync(join(dir, "nested", "bot.db"))).toBe(true);
  rmSync(dir, { recursive: true, force: true });
});
```

`tests/db/kv.test.ts`: `set("raid", { until: 5 })` then `get("raid", z.object({ until: z.number() }))` returns `{ until: 5 }`; a value that fails the schema returns `null`; `delete` then `get` returns `null`.

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Write `src/db/schema.ts`** with the tables above, then run `npm run db:generate` → Expected: a new SQL file in `drizzle/`.
- [ ] **Step 4: Implement** `createDatabase` and `KvStore`.
- [ ] **Step 5: Run** both tests → PASS.
- [ ] **Step 6: Commit** (include `drizzle/`) `feat: add database, schema and key-value store`.

---

### Task F9 [P2]: Settings schema and ConfigService

**Files:**
- Create: `src/services/settings-schema.ts`, `src/services/config.ts`
- Test: `tests/services/settings-schema.test.ts`, `tests/services/config.test.ts`

**Interfaces:**
- Consumes: `AppDatabase`, `settings` table (F8).
- Produces:
  - `LOG_KINDS = ["moderation", "messages", "members", "automod", "tickets"] as const`
  - `AUTOMOD_ACTIONS = ["delete", "warn", "timeout"] as const`, `type AutomodAction`
  - `AUTOMOD_FILTERS = ["bannedWords", "invites", "links", "mentions", "caps", "duplicates", "spam"] as const`, `type AutomodFilter` (this order is the evaluation order)
  - `ESCALATION_ACTIONS = ["timeout", "kick", "ban"] as const`
  - `SettingsSchema` (zod), `type Settings = z.infer<typeof SettingsSchema>`, `DEFAULT_SETTINGS: Settings`
  - `class ConfigService { constructor(db: AppDatabase, logger: Pick<Logger, "warn">); get(): Settings; update(mutate: (draft: Settings) => void): Settings }`
- Schema shape and defaults: exactly spec §6.2. Bounds: `bannedWords.words` max 500 items, each 1–100 chars; `maxRatio` 0.1–1; `minLength` 1–2000; `maxMessages`, `maxDuplicates`, `maxMentions` 1–50; `perSeconds` 1–300; `timeoutMs` 1 min–28 days; `joinThreshold` 2–100; `joinWindowSeconds` 1–300; `autoEndMinutes` 1–1440; `minAccountAgeDays` 0–365; `warnDecayDays` 1–365; escalation rules max 10, `threshold` integer 1–50, unique; `durationMs` required when action is `timeout`; `cooldownDays` 0–365; `allowedDomains` max 100.
- `ConfigService.get()` loads row `id = 1` once and caches; no row → `DEFAULT_SETTINGS`; invalid JSON or schema failure → `logger.warn` and `DEFAULT_SETTINGS` **without** writing to the DB.
- `update()` deep-clones the current settings (`structuredClone`), applies `mutate`, validates with `SettingsSchema.parse` (a `ZodError` propagates and nothing is saved), upserts row 1, refreshes the cache, returns the new settings.

> zod 4 note: `.default({})` on a nested object does not apply its inner defaults. Use `.prefault({})` on every nested object so `SettingsSchema.parse({})` fills everything. The first test below catches this.

- [ ] **Step 1: Write failing tests**

```ts
test("empty object parses to spec defaults", () => {
  const s = SettingsSchema.parse({});
  expect(s.dmOnPunish).toBe(true);
  expect(s.logChannels).toEqual({ moderation: null, messages: null, members: null, automod: null, tickets: null });
  expect(s.automod.spam).toEqual({ enabled: true, maxMessages: 5, perSeconds: 5, action: "timeout" });
  expect(s.automod.caps).toEqual({ enabled: true, minLength: 10, maxRatio: 0.7, action: "delete" });
  expect(s.automod.timeoutMs).toBe(600_000);
  expect(s.antiRaid).toEqual({ enabled: true, joinThreshold: 10, joinWindowSeconds: 10, kickDuringRaid: true, autoEndMinutes: 15, minAccountAgeDays: 0 });
  expect(s.escalation.rules).toEqual([
    { threshold: 3, action: "timeout", durationMs: 3_600_000 }, { threshold: 5, action: "kick" }, { threshold: 7, action: "ban" },
  ]);
  expect(s.appeals).toEqual({ enabled: false, channelId: null, cooldownDays: 30 });
});
test("rejects duplicate escalation thresholds", () => {
  expect(() => SettingsSchema.parse({ escalation: { rules: [{ threshold: 3, action: "kick" }, { threshold: 3, action: "ban" }] } })).toThrow();
});
test("timeout rule needs a duration", () => {
  expect(() => SettingsSchema.parse({ escalation: { rules: [{ threshold: 3, action: "timeout" }] } })).toThrow();
});
```

```ts
// tests/services/config.test.ts
const silent = { warn: vi.fn() };
test("defaults when empty", () => {
  const { db } = createDatabase(":memory:");
  expect(new ConfigService(db, silent).get()).toEqual(DEFAULT_SETTINGS);
});
test("update persists", () => {
  const { db } = createDatabase(":memory:");
  new ConfigService(db, silent).update((s) => { s.logChannels.moderation = "123456789012345678"; });
  expect(new ConfigService(db, silent).get().logChannels.moderation).toBe("123456789012345678");
});
test("invalid update throws and saves nothing", () => {
  const { db } = createDatabase(":memory:");
  const svc = new ConfigService(db, silent);
  expect(() => svc.update((s) => { s.automod.caps.maxRatio = 2; })).toThrow();
  expect(new ConfigService(db, silent).get().automod.caps.maxRatio).toBe(0.7);
});
test("corrupt row falls back to defaults and warns", () => {
  const { db } = createDatabase(":memory:");
  db.insert(settings).values({ id: 1, data: "{not json", updatedAt: new Date() }).run();
  const warn = vi.fn();
  expect(new ConfigService(db, { warn }).get()).toEqual(DEFAULT_SETTINGS);
  expect(warn).toHaveBeenCalled();
});
test("partial stored document is merged with defaults", () => {
  const { db } = createDatabase(":memory:");
  db.insert(settings).values({ id: 1, data: JSON.stringify({ dmOnPunish: false }), updatedAt: new Date() }).run();
  const s = new ConfigService(db, silent).get();
  expect(s.dmOnPunish).toBe(false);
  expect(s.automod.enabled).toBe(true);
});
```

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** the schema (use `.superRefine` for unique thresholds and the timeout-duration rule) and `ConfigService`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: add settings schema and config service`.

---

### Task F10 [P2]: Cases repository

**Files:**
- Create: `src/db/repositories/cases.ts`
- Test: `tests/db/cases.test.ts`

**Interfaces:**
- Consumes: `cases` table (F8).
- Produces:

```ts
export const CASE_TYPES = ["warn", "timeout", "untimeout", "kick", "ban", "unban", "note"] as const;
export type CaseType = (typeof CASE_TYPES)[number];
export interface Case { id: number; type: CaseType; targetId: string; moderatorId: string; reason: string; durationMs: number | null; expiresAt: Date | null; active: boolean; createdAt: Date }
export interface NewCase { type: CaseType; targetId: string; moderatorId: string; reason?: string; durationMs?: number | null; now?: Date }
export const DEFAULT_REASON = "No reason provided";
export const MAX_REASON_LENGTH = 512;
export class CasesRepository {
  constructor(db: AppDatabase);
  create(input: NewCase): Case;                       // reason trimmed, empty → DEFAULT_REASON, > 512 chars → cut; expiresAt = now + durationMs when durationMs set; active = true
  getById(id: number): Case | null;
  listByTarget(targetId: string, opts?: { limit?: number; offset?: number }): Case[];   // newest first, default limit 10
  countByTarget(targetId: string): number;
  countActiveWarns(targetId: string, since: Date): number;   // type warn, active, createdAt >= since
  updateReason(id: number, reason: string): Case | null;
  setActive(id: number, active: boolean): Case | null;
  listExpiredTempBans(now: Date): Case[];             // type ban, active, expiresAt not null and <= now
  deactivateActiveBans(targetId: string): void;       // used on unban
}
```

- [ ] **Step 1: Write failing tests**

```ts
let repo: CasesRepository;
beforeEach(() => { repo = new CasesRepository(createDatabase(":memory:").db); });

test("create applies defaults", () => {
  const c = repo.create({ type: "warn", targetId: "u1", moderatorId: "m1", reason: "   " });
  expect(c).toMatchObject({ id: 1, reason: DEFAULT_REASON, active: true, durationMs: null, expiresAt: null });
});
test("long reason is cut to 512", () => {
  expect(repo.create({ type: "note", targetId: "u", moderatorId: "m", reason: "x".repeat(600) }).reason).toHaveLength(512);
});
test("duration sets expiresAt", () => {
  const now = new Date("2026-01-01T00:00:00Z");
  const c = repo.create({ type: "ban", targetId: "u", moderatorId: "m", durationMs: 60_000, now });
  expect(c.expiresAt?.toISOString()).toBe("2026-01-01T00:01:00.000Z");
});
test("listByTarget is newest first and paginated", () => {
  for (let i = 0; i < 12; i++) repo.create({ type: "warn", targetId: "u", moderatorId: "m", now: new Date(2026, 0, i + 1) });
  const page1 = repo.listByTarget("u");
  expect(page1).toHaveLength(10);
  expect(page1[0]!.createdAt > page1[9]!.createdAt).toBe(true);
  expect(repo.listByTarget("u", { offset: 10 })).toHaveLength(2);
  expect(repo.countByTarget("u")).toBe(12);
});
test("countActiveWarns ignores voided and old warns", () => {
  const old = repo.create({ type: "warn", targetId: "u", moderatorId: "m", now: new Date("2025-01-01") });
  const voided = repo.create({ type: "warn", targetId: "u", moderatorId: "m", now: new Date("2026-06-01") });
  repo.create({ type: "warn", targetId: "u", moderatorId: "m", now: new Date("2026-06-02") });
  repo.create({ type: "kick", targetId: "u", moderatorId: "m", now: new Date("2026-06-02") });
  repo.setActive(voided.id, false);
  expect(old.id).toBe(1);
  expect(repo.countActiveWarns("u", new Date("2026-01-01"))).toBe(1);
});
test("listExpiredTempBans", () => {
  const now = new Date("2026-01-01T00:10:00Z");
  repo.create({ type: "ban", targetId: "a", moderatorId: "m", durationMs: 60_000, now: new Date("2026-01-01T00:00:00Z") });
  repo.create({ type: "ban", targetId: "b", moderatorId: "m", now: new Date("2026-01-01T00:00:00Z") });
  repo.create({ type: "ban", targetId: "c", moderatorId: "m", durationMs: 3_600_000, now: new Date("2026-01-01T00:00:00Z") });
  expect(repo.listExpiredTempBans(now).map((c) => c.targetId)).toEqual(["a"]);
});
test("updateReason and missing ids", () => {
  const c = repo.create({ type: "warn", targetId: "u", moderatorId: "m" });
  expect(repo.updateReason(c.id, "spam")?.reason).toBe("spam");
  expect(repo.getById(999)).toBeNull();
  expect(repo.setActive(999, false)).toBeNull();
});
```

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** with drizzle queries (`eq`, `and`, `gte`, `lte`, `isNotNull`, `desc`).
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: add cases repository`.

---

### Task F11 [P2]: /config command

Depends on F5 (framework and fakes).

**Files:**
- Create: `src/features/config/config-command.ts`, `src/features/config/format.ts`, `src/features/config/index.ts`
- Modify: `src/features/index.ts` (append `configFeature`)
- Test: `tests/features/config/format.test.ts`, `tests/features/config/config-command.test.ts`
- Create: `docs/commands.md` (section "Configuration")

**Interfaces:**
- Consumes: `SlashCommand`, `Feature`, `BotContext` (F5); `ConfigService`, `LOG_KINDS` (F9); `infoEmbed`, `successEmbed` (F3).
- Produces:
  - `configCommand: SlashCommand` (access `admin`) with subcommands `view`; `logs` (options `type`: choice of `LOG_KINDS`, `channel`: text channel, optional — omitted means unset); `roles` (options `level`: `mod`|`admin`, `action`: `add`|`remove`, `role`); `dm-on-punish` (option `enabled`: boolean).
  - `formatSettingsEmbed(s: Settings): EmbedBuilder` — fields `Log channels` (one line per kind: `moderation: <#id>` or `moderation: Not set`), `Moderator roles`, `Admin roles` (`<@&id>` joined by spaces, or `None`), `DM on punish` (`On`/`Off`), `Automod` (`On`/`Off`), `Anti-raid` (`On`/`Off`), `Modmail` (`On`/`Off`), `Appeals` (`On`/`Off`).
  - Replies are ephemeral success embeds, e.g. `Log channel for moderation set to <#id>.`, `Log channel for moderation cleared.`, `Role <@&id> added to moderator roles.`; adding an existing role or removing a missing one → `UserFacingError("That role is already in the list.")` / `UserFacingError("That role is not in the list.")`.

- [ ] **Step 1: Write failing tests**

```ts
test("format shows unset channels and roles", () => {
  const e = formatSettingsEmbed(DEFAULT_SETTINGS).toJSON();
  const logs = e.fields?.find((f) => f.name === "Log channels")?.value;
  expect(logs).toContain("moderation: Not set");
  expect(e.fields?.find((f) => f.name === "Moderator roles")?.value).toBe("None");
});
test("/config logs sets a channel", async () => {
  const ctx = createTestContext();
  const i = fakeChatInput({ commandName: "config", subcommand: "logs", options: { type: "moderation", channel: { id: "123456789012345678" } }, member: { permissions: PermissionFlagsBits.Administrator } });
  await configCommand.execute(i as never, ctx);
  expect(ctx.config.get().logChannels.moderation).toBe("123456789012345678");
});
test("/config roles add twice fails", async () => {
  const ctx = createTestContext();
  const run = () => configCommand.execute(fakeChatInput({ commandName: "config", subcommand: "roles", options: { level: "mod", action: "add", role: { id: "r1" } } }) as never, ctx);
  await run();
  await expect(run()).rejects.toThrow("That role is already in the list.");
});
```

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** the command with `SlashCommandBuilder`, `setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)`, and the formatter. Register the feature.
- [ ] **Step 4: Run** `npm run check` → PASS.
- [ ] **Step 5: Manual check** on the test server: `/config view`, set the moderation log channel, run `/config view` again → Expected: the channel appears; restart the bot → still set.
- [ ] **Step 6: Document** every `/config` subcommand in `docs/commands.md`.
- [ ] **Step 7: Commit** `feat: add /config command`.

---

### Task F12 [P1]: Wispbyte smoke deploy

Proves the free host can run this stack **before** any feature depends on it (spec §10.1 lists what is not confirmed yet). Depends on F11.

**Files:**
- Create: `.github/workflows/release.yml`, `docs/deployment.md`

**Interfaces:**
- Produces:
  - `release.yml`: on push of tags `v*`; `permissions: contents: write`; steps `npm ci`, `npm run check`, `npm run build`, `zip -r "modbot-$GITHUB_REF_NAME.zip" dist drizzle package.json package-lock.json`, then `gh release create "$GITHUB_REF_NAME" "modbot-$GITHUB_REF_NAME.zip" --generate-notes` with `GH_TOKEN: ${{ github.token }}`.
  - `docs/deployment.md` (first version): how to create the server, upload and extract a release, install dependencies, set `.env`, start, read logs, and the answers to the checks below.

- [ ] **Step 1: Write `release.yml`**, push it with tag `v0.1.0-rc.1` → Expected: a GitHub Release with `modbot-v0.1.0-rc.1.zip` attached.
- [ ] **Step 2: Create the Wispbyte account** (P1 owns it): turn on 2FA; set a recurring 13-day login reminder. Create one free Node.js server; pick Node 24 if the panel offers a version choice.
- [ ] **Step 3: Deploy the release:** upload the zip (file manager, SFTP or Git: use what the panel offers), extract it into the server root, run `npm ci --omit=dev --ignore-scripts`, create `.env` with **your dev bot's** token and the test server IDs (`NODE_ENV=production`), set the startup command to `node dist/index.js`, start.
- [ ] **Step 4: Check each open question from spec §10.1 and record the answer in `docs/deployment.md`:**
  - Node version actually used (`node -v` in the console or the startup log) → Expected: 24.x.
  - `better-sqlite3` installed and the bot logs `ready` → `/ping` answers on the test server.
  - Persistence: `/config logs moderation #mod-log`, stop and start the server, `/config view` → still set.
  - Redeploy keeps data: upload and extract the same zip again → setting still there.
  - Graceful stop: the panel's stop button produces the bot's shutdown log line (SIGTERM handled).
  - Crash restart: does the panel restart the process after it exits with code 1? (Test by temporarily breaking `.env`.)
  - Memory: the panel's usage graph after 10 minutes idle → Expected: under 350 MB.
  - Disk: total usage → Expected: well under 1 GB.
  - Sub-users: can P2 be added to the server?
- [ ] **Step 5: Decide.** All checks pass → continue with Phase 1. `better-sqlite3` fails or `data/` is lost → stop, open an issue, and revisit spec §10.1 with P2 before writing more features.
- [ ] **Step 6: Stop the server** until Phase 3 (the free plan allows one bot per server, and you keep using your dev bot locally).
- [ ] **Step 7: Commit** `chore: add release workflow and first deployment guide`.

---

## Phase 0 exit criteria

- [ ] `npm run check` green on `main`; CI green.
- [ ] Bot runs locally for both developers with their own dev tokens.
- [ ] `/ping` and `/config` work on the test server; settings survive a restart.
- [ ] The Wispbyte smoke deploy (F12) passed every check, recorded in `docs/deployment.md`.
- [ ] Tag `v0.1.0`.
