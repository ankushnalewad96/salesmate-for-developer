"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireContext } from "@/lib/auth/session";
import { isPlanId } from "@/lib/billing/plans";
import { cancelSubscription, refreshFromProvider, startCheckout } from "@/lib/services/billing";

export type BillingState = { ok?: string; error?: string } | undefined;

/** Everyone manages their own subscription (it covers the workspaces they own). */
export async function subscribeAction(_: BillingState, form: FormData): Promise<BillingState> {
  const { db, user } = await requireContext();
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
  const { db, user } = await requireContext();
  try {
    await cancelSubscription(db, user.id);
  } catch (e) {
    return { error: (e as Error).message };
  }
  revalidatePath("/", "layout");
  return { ok: "Cancelled. You keep access until the end of the paid period, and you won't be charged again." };
}

export async function refreshBillingAction(_: BillingState): Promise<BillingState> {
  const { db, user } = await requireContext();
  try {
    await refreshFromProvider(db, user.id);
  } catch (e) {
    return { error: (e as Error).message };
  }
  revalidatePath("/", "layout");
  return { ok: "Status updated" };
}
