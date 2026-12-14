import { and, desc, eq, isNull } from "drizzle-orm";
import { randomToken, sha256 } from "../crypto";
import type { DB } from "../db";
import { apiKeys, workspaces } from "../db/schema";
import { entitlementsForWorkspace, suspensionOf, ownerOf } from "./billing";

export type ApiScope = "read" | "write";
export type ApiKey = typeof apiKeys.$inferSelect;
export const KEY_PREFIX = "smk_";

/** Creates a key and returns the secret once. Only its hash is stored. */
export async function createApiKey(db: DB, workspaceId: string, userId: string, name: string, scope: ApiScope) {
  const clean = name.trim().slice(0, 60);
  if (!clean) throw new Error("Give the key a name, such as the tool that will use it");
  const active = await db.select({ id: apiKeys.id }).from(apiKeys).where(and(eq(apiKeys.workspaceId, workspaceId), isNull(apiKeys.revokedAt)));
  if (active.length >= 20) throw new Error("A workspace can have up to 20 active keys. Revoke one you no longer use.");
  const secret = `${KEY_PREFIX}${randomToken()}`;
  const [row] = await db
    .insert(apiKeys)
    .values({ workspaceId, name: clean, scope, prefix: secret.slice(0, 10), hash: sha256(secret), createdBy: userId })
    .returning();
  return { key: row, secret };
}

export async function listApiKeys(db: DB, workspaceId: string) {
  return db.select().from(apiKeys).where(eq(apiKeys.workspaceId, workspaceId)).orderBy(desc(apiKeys.createdAt));
}

export async function revokeApiKey(db: DB, workspaceId: string, id: string) {
  await db
    .update(apiKeys)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiKeys.id, id), eq(apiKeys.workspaceId, workspaceId), isNull(apiKeys.revokedAt)));
}

export class ApiAuthError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

/**
 * Resolves a bearer key to its workspace. Rejects revoked keys, suspended or lapsed
 * accounts, plans without API access, and read-only keys asking to write.
 */
export async function authenticateApiKey(db: DB, header: string | null, need: ApiScope = "read") {
  const secret = header?.match(/^Bearer\s+(\S+)$/i)?.[1] ?? "";
  if (!secret.startsWith(KEY_PREFIX)) throw new ApiAuthError("Send your API key as: Authorization: Bearer smk_…", 401);
  const [key] = await db.select().from(apiKeys).where(eq(apiKeys.hash, sha256(secret)));
  if (!key || key.revokedAt) throw new ApiAuthError("This API key is invalid or was revoked", 401);
  if (need === "write" && key.scope !== "write") throw new ApiAuthError("This key is read-only. Create a read & write key in Settings → API keys.", 403);
  if ((await suspensionOf(db, await ownerOf(db, key.workspaceId))) != null) throw new ApiAuthError("This account is suspended", 403);
  const ent = await entitlementsForWorkspace(db, key.workspaceId);
  if (!ent.active) throw new ApiAuthError("The plan for this workspace isn't active", 402);
  if (!ent.plan.features.api) throw new ApiAuthError(`API access isn't included in the ${ent.plan.name} plan. Upgrade to Growth or Agency.`, 402);
  // Last-used is informational; don't write it on every call.
  if (!key.lastUsedAt || Date.now() - key.lastUsedAt.getTime() > 60_000) {
    await db.update(apiKeys).set({ lastUsedAt: new Date() }).where(eq(apiKeys.id, key.id));
  }
  const [w] = await db.select({ id: workspaces.id, name: workspaces.name }).from(workspaces).where(eq(workspaces.id, key.workspaceId));
  return { key, workspace: w };
}
