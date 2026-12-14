"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireContext, roleError } from "@/lib/auth/session";
import { isPlanId } from "@/lib/billing/plans";
import { cancelSubscription, refreshFromProvider, startCheckout, switchToFree } from "@/lib/services/billing";

export type BillingState = { ok?: string; error?: string } | undefined;

/** Only the owner of the current workspace manages billing. Their subscription covers every workspace they own. */
async function ownerContext() {
  const ctx = await requireContext();
  const denied = roleError({ ...ctx.workspace, suspended: null }, "owner");
  if (denied) throw new Error("Only the workspace owner manages billing.");
  return ctx;
}

export async function subscribeAction(_: BillingState, form: FormData): Promise<BillingState> {
  let ctx;
  try {
    ctx = await ownerContext();
  } catch (e) {
    return { error: (e as Error).message };
  }
  const { db, user } = ctx;
  const plan = form.get("plan");
  if (!isPlanId(plan)) return { error: "Pick a plan" };
  let url: string | undefined;
  try {
    const r = await startCheckout(db, user.id, plan);
    url = r.url;
  } catch (e) {
    return { error: (e as Error).message };
  }
  if (url) redirect(url);
  revalidatePath("/", "layout");
  return { ok: "Plan changed" };
}

export async function cancelSubscriptionAction(_: BillingState): Promise<BillingState> {
  let ctx;
  try {
    ctx = await ownerContext();
  } catch (e) {
    return { error: (e as Error).message };
  }
  const { db, user } = ctx;
  try {
    await cancelSubscription(db, user.id);
  } catch (e) {
    return { error: (e as Error).message };
  }
  revalidatePath("/", "layout");
  return { ok: "Cancelled. You keep access until the end of the paid period, and you won't be charged again." };
}

export async function refreshBillingAction(_: BillingState): Promise<BillingState> {
  let ctx;
  try {
    ctx = await ownerContext();
  } catch (e) {
    return { error: (e as Error).message };
  }
  const { db, user } = ctx;
  try {
    await refreshFromProvider(db, user.id);
  } catch (e) {
    return { error: (e as Error).message };
  }
  revalidatePath("/", "layout");
  return { ok: "Status updated" };
}

export async function chooseFreeAction(_: BillingState): Promise<BillingState> {
  let ctx;
  try {
    ctx = await ownerContext();
  } catch (e) {
    return { error: (e as Error).message };
  }
  try {
    await switchToFree(ctx.db, ctx.user.id);
  } catch (e) {
    return { error: (e as Error).message };
  }
  revalidatePath("/", "layout");
  return { ok: "You're on the Free plan. Upgrade any time to add stores, people and automation." };
}
