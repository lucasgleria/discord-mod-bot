import { type GuildMember, PermissionFlagsBits } from "discord.js";

export type AccessLevel = "everyone" | "moderator" | "admin";

export interface MemberAccessInfo {
  isOwner: boolean;
  permissions: bigint;
  roleIds: string[];
}

export function hasAccess(
  member: MemberAccessInfo,
  level: AccessLevel,
  roles: { modRoleIds: string[]; adminRoleIds: string[] },
): boolean {
  if (level === "everyone") return true;

  const hasPermission = (flag: bigint) => (member.permissions & flag) === flag;
  const hasAnyRole = (ids: string[]) => ids.some((id) => member.roleIds.includes(id));

  const isAdmin =
    member.isOwner ||
    hasPermission(PermissionFlagsBits.Administrator) ||
    hasPermission(PermissionFlagsBits.ManageGuild) ||
    hasAnyRole(roles.adminRoleIds);
  if (level === "admin") return isAdmin;

  return (
    isAdmin || hasPermission(PermissionFlagsBits.ModerateMembers) || hasAnyRole(roles.modRoleIds)
  );
}

export function toAccessInfo(member: GuildMember): MemberAccessInfo {
  return {
    isOwner: member.id === member.guild.ownerId,
    permissions: member.permissions.bitfield,
    roleIds: [...member.roles.cache.keys()],
  };
}

export interface HierarchySubject {
  id: string;
  topRolePosition: number;
}

export type HierarchyResult = "ok" | "self" | "owner" | "bot" | "actor_too_low" | "bot_too_low";

/** Decides if `actor` may moderate the target. `target` is null when they are not a member. */
export function checkHierarchy(p: {
  actor: HierarchySubject;
  target: HierarchySubject | null;
  targetId: string;
  bot: HierarchySubject;
  ownerId: string;
}): HierarchyResult {
  if (p.targetId === p.actor.id) return "self";
  if (p.targetId === p.ownerId) return "owner";
  if (p.targetId === p.bot.id) return "bot";
  if (!p.target) return "ok";

  const actorIsOwner = p.actor.id === p.ownerId;
  if (!actorIsOwner && p.actor.topRolePosition <= p.target.topRolePosition) return "actor_too_low";
  if (p.bot.topRolePosition <= p.target.topRolePosition) return "bot_too_low";
  return "ok";
}

export const HIERARCHY_MESSAGES: Record<Exclude<HierarchyResult, "ok">, string> = {
  self: "You cannot moderate yourself.",
  owner: "You cannot moderate the server owner.",
  bot: "I cannot moderate myself.",
  actor_too_low: "You cannot moderate a member whose highest role is equal to or above yours.",
  bot_too_low:
    "I cannot moderate this member because their highest role is equal to or above mine.",
};
