/**
 * Workspace roles, from most to least access. A workspace is one seller account
 * (an agency's client). People get a role per workspace, so a manager can be
 * assigned to some clients and not others.
 *
 * Platform super admins (SUPER_ADMIN_EMAILS) sit above all of this: see lib/admin.
 */
export type Role = "owner" | "admin" | "member" | "viewer" | "client";
export type AssignableRole = Exclude<Role, "owner">;

export const ROLE_RANK: Record<Role, number> = { client: 0, viewer: 1, member: 2, admin: 3, owner: 4 };

export const ROLE_LABEL: Record<Role, string> = {
  owner: "Owner",
  admin: "Admin",
  member: "Manager",
  viewer: "Analyst",
  client: "Client (brand)",
};

export const ROLE_HELP: Record<Role, string> = {
  owner: "Everything, including billing, the plan and deleting the workspace",
  admin: "Manage the team, clients, stores and settings",
  member: "Work on this client: upload reports, sync, edit costs, apply rules, build boards",
  viewer: "See every report and export it. Can't change anything",
  client: "The brand's own login: sees this account's reports only, read-only. No stores, team, clients or billing",
};

export const ASSIGNABLE_ROLES: AssignableRole[] = ["admin", "member", "viewer", "client"];
export const isAssignableRole = (v: unknown): v is AssignableRole => typeof v === "string" && (ASSIGNABLE_ROLES as string[]).includes(v);

export const atLeast = (role: string, min: Role) => (ROLE_RANK[role as Role] ?? -1) >= ROLE_RANK[min];

/** Pages a client (brand) login can't open: agency and account management. */
export const STAFF_ONLY_PATHS = ["/stores", "/clients", "/settings", "/billing", "/automation"];
export const staffOnlyPath = (path: string) => STAFF_ONLY_PATHS.some((p) => path === p || path.startsWith(`${p}/`));
