import { type GuildMember, PermissionFlagsBits as P } from "discord.js";
import { expect, test } from "vitest";
import {
  checkHierarchy,
  hasAccess,
  type MemberAccessInfo,
  toAccessInfo,
} from "../../src/core/permissions";

const roles = { modRoleIds: ["mod"], adminRoleIds: ["adm"] };
const m = (o: Partial<MemberAccessInfo>): MemberAccessInfo => ({
  isOwner: false,
  permissions: 0n,
  roleIds: [],
  ...o,
});

test.each([
  [m({}), "everyone", true],
  [m({}), "moderator", false],
  [m({ roleIds: ["mod"] }), "moderator", true],
  [m({ roleIds: ["mod"] }), "admin", false],
  [m({ permissions: P.ModerateMembers }), "moderator", true],
  [m({ permissions: P.ModerateMembers }), "admin", false],
  [m({ permissions: P.ManageGuild }), "admin", true],
  [m({ permissions: P.Administrator }), "admin", true],
  [m({ roleIds: ["adm"] }), "moderator", true],
  [m({ isOwner: true }), "admin", true],
] as const)("hasAccess %#", (member, level, expected) => {
  expect(hasAccess(member, level, roles)).toBe(expected);
});

const s = (id: string, pos: number) => ({ id, topRolePosition: pos });
const base = {
  actor: s("a", 5),
  target: s("t", 3),
  targetId: "t",
  bot: s("b", 10),
  ownerId: "o",
};

test("ok", () => expect(checkHierarchy(base)).toBe("ok"));
test("self", () =>
  expect(checkHierarchy({ ...base, targetId: "a", target: s("a", 5) })).toBe("self"));
test("owner", () =>
  expect(checkHierarchy({ ...base, targetId: "o", target: s("o", 1) })).toBe("owner"));
test("bot", () =>
  expect(checkHierarchy({ ...base, targetId: "b", target: s("b", 10) })).toBe("bot"));
test("equal role is too low", () =>
  expect(checkHierarchy({ ...base, target: s("t", 5) })).toBe("actor_too_low"));
test("owner actor skips actor check", () =>
  expect(checkHierarchy({ ...base, actor: s("o", 1) })).toBe("ok"));
test("owner actor is still limited by the bot's role", () =>
  expect(checkHierarchy({ ...base, actor: s("o", 1), target: s("t", 10) })).toBe("bot_too_low"));
test("bot too low", () =>
  expect(checkHierarchy({ ...base, target: s("t", 4), bot: s("b", 4) })).toBe("bot_too_low"));
test("non-member target", () => expect(checkHierarchy({ ...base, target: null })).toBe("ok"));

test("toAccessInfo reads a guild member", () => {
  const member = {
    id: "o",
    guild: { ownerId: "o" },
    permissions: { bitfield: P.KickMembers },
    roles: { cache: new Map([["r1", {}]]) },
  } as unknown as GuildMember;
  expect(toAccessInfo(member)).toEqual({
    isOwner: true,
    permissions: P.KickMembers,
    roleIds: ["r1"],
  });
});
