"use server";

import { revalidatePath } from "next/cache";
import { requireContext, roleError } from "@/lib/auth/session";
import { createApiKey, revokeApiKey } from "@/lib/services/api-keys";
import { hasFeature, ownerOf } from "@/lib/services/billing";
import { saveBranding } from "@/lib/services/branding";
import { deleteSchedule, listSchedules, saveSchedule, sendScheduleNow } from "@/lib/services/email-reports";
import { deleteView, saveView } from "@/lib/services/saved-views";
import { demoOnly } from "@/lib/setup";
import type { ActionState } from "./workspace";

export type KeyState = (ActionState & { secret?: string }) | undefined;
const DEMO = "Demo mode has no database, so this can't be saved. Connect a database first (see /setup).";

async function admin() {
  const ctx = await requireContext();
  const denied = roleError(ctx.workspace, "admin");
  if (denied) throw new Error(denied);
  return ctx;
}

async function run(fn: () => Promise<string | void>, ok: string, path = "/settings"): Promise<ActionState> {
  try {
    const msg = await fn();
    revalidatePath(path);
    return { ok: msg || ok };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

// ---------- API keys ----------

export async function createApiKeyAction(_: KeyState, form: FormData): Promise<KeyState> {
  if (demoOnly()) return { error: DEMO };
  try {
    const { db, user, workspace } = await admin();
    if (!(await hasFeature(db, workspace.id, "api"))) return { error: "API access is part of the Growth and Agency plans. Upgrade on the Billing page." };
    const scope = form.get("scope") === "write" ? "write" : "read";
    const { secret } = await createApiKey(db, workspace.id, user.id, String(form.get("name") ?? ""), scope);
    revalidatePath("/settings");
    return { ok: "Key created. Copy it now: it won't be shown again.", secret };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function revokeApiKeyAction(form: FormData) {
  const { db, workspace } = await admin();
  await revokeApiKey(db, workspace.id, String(form.get("id")));
  revalidatePath("/settings");
}

// ---------- white-label ----------

export async function saveBrandingAction(_: ActionState, form: FormData): Promise<ActionState> {
  if (demoOnly()) return { error: DEMO };
  return run(async () => {
    const { db, user, workspace } = await requireContext();
    const owner = await ownerOf(db, workspace.id);
    if (owner !== user.id) throw new Error("Only the account owner sets the branding");
    const get = (k: string) => String(form.get(k) ?? "");
    await saveBranding(db, user.id, { name: get("name"), logoUrl: get("logoUrl"), color: form.get("useColor") ? get("color") : "", supportEmail: get("supportEmail") });
    revalidatePath("/", "layout");
  }, "Branding saved. Everyone in your workspaces, including client logins, now sees it.");
}

// ---------- email reports ----------

export async function saveScheduleAction(_: ActionState, form: FormData): Promise<ActionState> {
  if (demoOnly()) return { error: DEMO };
  return run(async () => {
    const { db, user, workspace } = await admin();
    const freq = form.get("frequency") === "monthly" ? "monthly" : "weekly";
    await saveSchedule(db, workspace.id, user.id, freq, String(form.get("recipients") ?? ""));
  }, "Saved. The first report goes out with the next scheduled run.");
}

export async function deleteScheduleAction(form: FormData) {
  const { db, workspace } = await admin();
  await deleteSchedule(db, workspace.id, String(form.get("id")));
  revalidatePath("/settings");
}

export async function sendScheduleNowAction(_: ActionState, form: FormData): Promise<ActionState> {
  return run(async () => {
    const { db, workspace } = await admin();
    const s = (await listSchedules(db, workspace.id)).find((x) => x.id === String(form.get("id")));
    if (!s) throw new Error("Schedule not found");
    await sendScheduleNow(db, s);
    return `Sent to ${s.recipients.join(", ")}`;
  }, "Sent");
}

// ---------- saved views ----------

export async function saveViewAction(_: ActionState, form: FormData): Promise<ActionState> {
  if (demoOnly()) return { error: DEMO };
  const path = String(form.get("path") ?? "/");
  return run(async () => {
    const { db, user, workspace } = await requireContext();
    await saveView(db, workspace.id, user.id, String(form.get("name") ?? ""), path, String(form.get("query") ?? ""));
  }, "View saved", path);
}

export async function deleteViewAction(form: FormData) {
  const { db, user, workspace } = await requireContext();
  await deleteView(db, workspace.id, user.id, String(form.get("id")));
  revalidatePath(String(form.get("path") ?? "/"));
}
