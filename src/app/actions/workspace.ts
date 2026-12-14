"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireContext, requireRole, roleError, WORKSPACE_COOKIE } from "@/lib/auth/session";
import { workspaces } from "@/lib/db/schema";
import { addMember, cancelInvite, deleteWorkspace, ownedWorkspaceIds, removeMember, setMemberRole, workspacesFor } from "@/lib/services/accounts";
import { assertWithinLimit, ownerOf } from "@/lib/services/billing";
import { applyRule } from "@/lib/services/automation";
import { saveProductCosts } from "@/lib/services/dataset";
import { updateRule } from "@/lib/services/rules";
import { addTag, removeTag } from "@/lib/services/tags";
import { listStores, addReportFile, usesReportUploads, CREDENTIAL_FIELDS, deleteReportFile, disconnectStore, getStore, saveCredentials, updateStoreSettings } from "@/lib/services/stores";
import { syncStore } from "@/lib/services/sync";
import { MARKETPLACES, type MarketplaceId } from "@/lib/types";
import { AMAZON_REPORT_KINDS } from "@/lib/connectors/amazon/reports";
import { reportText } from "@/lib/connectors/xlsx";
import { addDays, today } from "@/lib/dates";
import { demoOnly } from "@/lib/setup";
import { atLeast, isAssignableRole } from "@/lib/roles";

/** Without a database each server instance has its own memory, so a seller's own data would vanish. */
const DEMO_ONLY = "This site is running in demo mode because no database is connected, so your own reports and marketplace keys can't be saved yet. The site owner needs to connect a database (see /setup).";

export type ActionState = { ok?: string; error?: string } | undefined;

async function guard<T>(fn: () => Promise<T>, ok: string | (() => string), paths: string[] = ["/"]): Promise<ActionState> {
  try {
    await fn();
    for (const p of paths) revalidatePath(p, "layout");
    return { ok: typeof ok === "function" ? ok() : ok };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function saveCredentialsAction(_: ActionState, form: FormData): Promise<ActionState> {
  if (demoOnly()) return { error: DEMO_ONLY };
  const { db, workspace } = await requireContext();
  const denied = roleError(workspace, "admin");
  if (denied) return { error: denied };
  const storeId = String(form.get("storeId"));
  return guard(async () => {
    const store = await getStore(db, workspace.id, storeId);
    const input = Object.fromEntries(CREDENTIAL_FIELDS[store.marketplace].map((f) => [f.key, String(form.get(f.key) ?? "")]));
    await saveCredentials(db, workspace.id, storeId, input);
    const fresh = await getStore(db, workspace.id, storeId);
    const r = await syncStore(db, fresh);
    if (r.status === "error") throw new Error(`Saved, but the first sync failed: ${r.error}`);
  }, "Connected and synced");
}

export async function disconnectAction(form: FormData) {
  const { db, workspace } = await requireRole("admin");
  await disconnectStore(db, workspace.id, String(form.get("storeId")));
  revalidatePath("/", "layout");
}

/** Reports can cover any period, so report-based stores rebuild the last year (including today) from all uploads. */
const uploadRange = () => ({ from: addDays(today(), -365), to: today() });

export async function syncNowAction(_: ActionState, form: FormData): Promise<ActionState> {
  const { db, workspace } = await requireContext();
  const denied = roleError(workspace, "member");
  if (denied) return { error: denied };
  const storeId = String(form.get("storeId"));
  return guard(async () => {
    const store = await getStore(db, workspace.id, storeId);
    const r = await syncStore(db, store, usesReportUploads(store) ? { range: uploadRange() } : {});
    if (r.status === "error") throw new Error(r.error);
  }, "Synced");
}

export async function uploadReportAction(_: ActionState, form: FormData): Promise<ActionState> {
  if (demoOnly()) return { error: DEMO_ONLY };
  const { db, workspace } = await requireContext();
  const denied = roleError(workspace, "member");
  if (denied) return { error: denied };
  const storeId = String(form.get("storeId"));
  const kind = String(form.get("kind") || "auto");
  const from = String(form.get("from") ?? "");
  const to = String(form.get("to") ?? "");
  const files = form.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
  const stored: string[] = [];
  let synced = false;
  return guard(
    async () => {
      if (!files.length) throw new Error("Choose a report file");
      if ((from && !to) || (!from && to) || (from && to && from > to)) throw new Error("Enter both dates of the report period, start first");
      for (const f of files) {
        const content = reportText(new Uint8Array(await f.arrayBuffer()));
        const k = await addReportFile(db, workspace.id, storeId, kind, f.name, content, from && to ? { from, to } : {});
        stored.push(`${f.name}: ${AMAZON_REPORT_KINDS[k as keyof typeof AMAZON_REPORT_KINDS] ?? k}`);
      }
      const store = await getStore(db, workspace.id, storeId);
      if (usesReportUploads(store)) {
        const r = await syncStore(db, store, { range: uploadRange() });
        if (r.status === "error") throw new Error(`Uploaded, but the sync failed: ${r.error}`);
        synced = true;
      }
    },
    () => `${synced ? "Uploaded and synced" : "Uploaded"}. ${stored.join("; ")}`,
  );
}

export async function deleteReportAction(form: FormData) {
  const { db, workspace } = await requireRole("member");
  const storeId = String(form.get("storeId"));
  await deleteReportFile(db, workspace.id, storeId, String(form.get("fileId")));
  const store = await getStore(db, workspace.id, storeId);
  if (usesReportUploads(store)) await syncStore(db, store, { range: uploadRange() });
  revalidatePath("/", "layout");
}

export async function saveStoreSettingsAction(_: ActionState, form: FormData): Promise<ActionState> {
  const { db, workspace } = await requireContext();
  const denied = roleError(workspace, "admin");
  if (denied) return { error: denied };
  const settings: Record<string, number> = {};
  for (const k of ["commissionPct", "fulfilmentFee"]) {
    const v = form.get(k);
    if (v != null && v !== "") settings[k] = k === "commissionPct" ? Number(v) / 100 : Number(v);
  }
  return guard(() => updateStoreSettings(db, workspace.id, String(form.get("storeId")), settings), "Saved. Fee defaults apply from the next sync.", ["/stores"]);
}

export async function saveCostsAction(_: ActionState, form: FormData): Promise<ActionState> {
  const { db, workspace } = await requireContext();
  const denied = roleError(workspace, "member");
  if (denied) return { error: denied };
  const entries: { marketplace: MarketplaceId; sku: string; cogs: number }[] = [];
  for (const [k, v] of form.entries()) {
    if (!k.startsWith("cogs|") || v === "") continue;
    const [, mp, sku] = k.split("|");
    if (!(MARKETPLACES as string[]).includes(mp)) continue;
    entries.push({ marketplace: mp as MarketplaceId, sku, cogs: Number(v) });
  }
  return guard(() => saveProductCosts(db, workspace.id, entries), `Saved costs for ${entries.length} products`);
}

export async function updateRuleAction(_: ActionState, form: FormData): Promise<ActionState> {
  const { db, workspace } = await requireContext();
  const denied = roleError(workspace, "member");
  if (denied) return { error: denied };
  const params: Record<string, number> = {};
  for (const [k, v] of form.entries()) if (k.startsWith("param.")) params[k.slice(6)] = Number(v);
  const marketplaces = MARKETPLACES.filter((m) => form.get(`mp.${m}`) === "on");
  return guard(
    () =>
      updateRule(db, workspace.id, String(form.get("ruleId")), {
        enabled: form.get("enabled") === "on",
        autoApply: form.get("autoApply") === "on",
        lookbackDays: Math.min(90, Math.max(3, Number(form.get("lookbackDays")) || 30)),
        marketplaces,
        params,
      }),
    "Rule saved",
    ["/automation"],
  );
}

export async function applyRuleAction(_: ActionState, form: FormData): Promise<ActionState> {
  const { db, workspace } = await requireContext();
  const denied = roleError(workspace, "member");
  if (denied) return { error: denied };
  let n = 0;
  // "entityId" applies one recommendation; without it the whole rule is applied.
  const only = form.getAll("entityId").map(String).filter(Boolean);
  const r = await guard(async () => {
    const res = await applyRule(db, workspace.id, String(form.get("ruleId")), only.length ? { only } : {});
    n = res.length;
  }, "", ["/automation", "/recommendations"]);
  return r?.error ? r : { ok: `${n} change${n === 1 ? "" : "s"} processed; see the action log` };
}

export async function renameWorkspaceAction(_: ActionState, form: FormData): Promise<ActionState> {
  const { db, workspace } = await requireContext();
  const denied = roleError(workspace, "admin");
  if (denied) return { error: denied };
  const name = String(form.get("name") ?? "").trim();
  return guard(async () => {
    if (!name) throw new Error("Name can't be empty");
    await db.update(workspaces).set({ name }).where(eq(workspaces.id, workspace.id));
  }, "Renamed");
}

export async function addMemberAction(_: ActionState, form: FormData): Promise<ActionState> {
  const { db, user, workspace } = await requireContext();
  const denied = roleError(workspace, "admin");
  if (denied) return { error: denied };
  const role = String(form.get("role") ?? "member");
  let result: "added" | "invited" = "added";
  let others = 0;
  return guard(
    async () => {
      if (!isAssignableRole(role)) throw new Error("Pick a role");
      await assertWithinLimit(db, { workspaceId: workspace.id }, "seats");
      const email = String(form.get("email") ?? "");
      result = await addMember(db, workspace.id, email, role, user.id);
      // "All clients": the same role in every other workspace of this agency that the actor administers.
      if (form.get("allClients") === "on" && role !== "client") {
        const owner = await ownerOf(db, workspace.id);
        const mine = await workspacesFor(db, user.id);
        const ids = owner ? await ownedWorkspaceIds(db, owner) : [];
        for (const w of mine) {
          if (w.id === workspace.id || !ids.includes(w.id) || !atLeast(w.role, "admin")) continue;
          await addMember(db, w.id, email, role, user.id).catch(() => undefined);
          others++;
        }
      }
    },
    () => (result === "added" ? "Added to the workspace" : "Invited. They'll get access as soon as they sign up with that email.") + (others ? ` Also added to ${others} other client${others === 1 ? "" : "s"}.` : ""),
    ["/settings"],
  );
}

export async function setMemberRoleAction(form: FormData) {
  const { db, workspace } = await requireRole("admin");
  const role = form.get("role");
  if (!isAssignableRole(role)) return;
  await setMemberRole(db, workspace.id, String(form.get("userId")), role);
  revalidatePath("/settings");
}

export async function removeMemberAction(form: FormData) {
  const { db, workspace } = await requireRole("admin");
  await removeMember(db, workspace.id, String(form.get("userId")));
  revalidatePath("/settings");
}

export async function cancelInviteAction(form: FormData) {
  const { db, workspace } = await requireRole("admin");
  await cancelInvite(db, workspace.id, String(form.get("inviteId")));
  revalidatePath("/settings");
}

/** "Sync now" in the report header: every connected store in the workspace. */
export async function syncWorkspaceAction() {
  const { db, workspace } = await requireRole("member");
  const all = await listStores(db, workspace.id);
  for (const s of all.filter((x) => x.source !== "none")) await syncStore(db, s, usesReportUploads(s) ? { range: uploadRange() } : {});
  revalidatePath("/", "layout");
}

/** Adds or removes a tag on the ticked rows of a report table. */
export async function tagAction(form: FormData) {
  const { db, workspace } = await requireRole("member");
  const type = form.get("entityType") === "product" ? "product" : "campaign";
  const keys = form.getAll("key").map(String).filter(Boolean);
  const tag = String(form.get("tag") ?? "");
  // Nothing ticked or no name: nothing to do (the form explains both).
  if (!keys.length || !tag.trim()) return;
  if (form.get("op") === "remove") await removeTag(db, workspace.id, type, keys, tag);
  else await addTag(db, workspace.id, type, keys, tag);
  revalidatePath("/", "layout");
}

/** Owner only: deletes the current workspace and everything in it, then opens another one. */
export async function deleteWorkspaceAction(_: ActionState, form: FormData): Promise<ActionState> {
  const { db, user, workspace } = await requireContext();
  const denied = roleError(workspace, "owner");
  if (denied) return { error: denied };
  if (String(form.get("confirm") ?? "").trim() !== workspace.name) return { error: `Type the workspace name (${workspace.name}) to confirm` };
  try {
    await deleteWorkspace(db, user.id, workspace.id);
  } catch (e) {
    return { error: (e as Error).message };
  }
  (await cookies()).delete(WORKSPACE_COOKIE);
  redirect("/clients");
}
