"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { requireContext } from "@/lib/auth/session";
import { workspaces } from "@/lib/db/schema";
import { addMember } from "@/lib/services/accounts";
import { applyRule } from "@/lib/services/automation";
import { saveProductCosts } from "@/lib/services/dataset";
import { updateRule } from "@/lib/services/rules";
import { addReportFile, CREDENTIAL_FIELDS, deleteReportFile, getStore, saveCredentials, updateStoreSettings, useSampleData } from "@/lib/services/stores";
import { syncStore } from "@/lib/services/sync";
import { MARKETPLACES, type MarketplaceId } from "@/lib/types";

export type ActionState = { ok?: string; error?: string } | undefined;

async function guard<T>(fn: () => Promise<T>, ok: string, paths: string[] = ["/"]): Promise<ActionState> {
  try {
    await fn();
    for (const p of paths) revalidatePath(p, "layout");
    return { ok };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function saveCredentialsAction(_: ActionState, form: FormData): Promise<ActionState> {
  const { db, workspace } = await requireContext();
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

export async function useSampleAction(form: FormData) {
  const { db, workspace } = await requireContext();
  const storeId = String(form.get("storeId"));
  await useSampleData(db, workspace.id, storeId);
  await syncStore(db, await getStore(db, workspace.id, storeId));
  revalidatePath("/", "layout");
}

export async function syncNowAction(_: ActionState, form: FormData): Promise<ActionState> {
  const { db, workspace } = await requireContext();
  const storeId = String(form.get("storeId"));
  return guard(async () => {
    const r = await syncStore(db, await getStore(db, workspace.id, storeId));
    if (r.status === "error") throw new Error(r.error);
  }, "Synced");
}

export async function uploadReportAction(_: ActionState, form: FormData): Promise<ActionState> {
  const { db, workspace } = await requireContext();
  const storeId = String(form.get("storeId"));
  const kind = String(form.get("kind"));
  const files = form.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
  return guard(async () => {
    if (!files.length) throw new Error("Choose a CSV file");
    for (const f of files) await addReportFile(db, workspace.id, storeId, kind, f.name, await f.text());
    const r = await syncStore(db, await getStore(db, workspace.id, storeId));
    if (r.status === "error") throw new Error(`Uploaded, but the sync failed: ${r.error}`);
  }, `Uploaded ${files.length} file${files.length === 1 ? "" : "s"} and synced`);
}

export async function deleteReportAction(form: FormData) {
  const { db, workspace } = await requireContext();
  await deleteReportFile(db, workspace.id, String(form.get("storeId")), String(form.get("fileId")));
  revalidatePath("/stores");
}

export async function saveStoreSettingsAction(_: ActionState, form: FormData): Promise<ActionState> {
  const { db, workspace } = await requireContext();
  const settings: Record<string, number> = {};
  for (const k of ["commissionPct", "fulfilmentFee"]) {
    const v = form.get(k);
    if (v != null && v !== "") settings[k] = k === "commissionPct" ? Number(v) / 100 : Number(v);
  }
  return guard(() => updateStoreSettings(db, workspace.id, String(form.get("storeId")), settings), "Saved. Fee defaults apply from the next sync.", ["/stores"]);
}

export async function saveCostsAction(_: ActionState, form: FormData): Promise<ActionState> {
  const { db, workspace } = await requireContext();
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
  let n = 0;
  const r = await guard(async () => {
    const res = await applyRule(db, workspace.id, String(form.get("ruleId")));
    n = res.length;
  }, "", ["/automation"]);
  return r?.error ? r : { ok: `${n} change${n === 1 ? "" : "s"} processed; see the action log` };
}

export async function renameWorkspaceAction(_: ActionState, form: FormData): Promise<ActionState> {
  const { db, workspace } = await requireContext();
  const name = String(form.get("name") ?? "").trim();
  return guard(async () => {
    if (!name) throw new Error("Name can't be empty");
    await db.update(workspaces).set({ name }).where(eq(workspaces.id, workspace.id));
  }, "Renamed");
}

export async function addMemberAction(_: ActionState, form: FormData): Promise<ActionState> {
  const { db, workspace } = await requireContext();
  if (workspace.role !== "owner") return { error: "Only the owner can add members" };
  return guard(() => addMember(db, workspace.id, String(form.get("email") ?? "")), "Member added", ["/settings"]);
}
