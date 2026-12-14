import { NextResponse } from "next/server";
import { razorpayConfig, verifyWebhookSignature, type RazorpaySubscription } from "@/lib/billing/razorpay";
import { getDb } from "@/lib/db";
import { applyProviderSubscription } from "@/lib/services/billing";

export const dynamic = "force-dynamic";

/**
 * Razorpay webhook. In the Razorpay dashboard add this URL with the
 * subscription.* events and set RAZORPAY_WEBHOOK_SECRET to the same secret.
 */
export async function POST(req: Request) {
  const secret = razorpayConfig()?.webhookSecret;
  if (!secret) return NextResponse.json({ error: "Webhook secret not configured" }, { status: 503 });
  const raw = await req.text();
  if (!verifyWebhookSignature(raw, req.headers.get("x-razorpay-signature"), secret)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }
  const event = JSON.parse(raw) as { event?: string; payload?: { subscription?: { entity?: RazorpaySubscription } } };
  const sub = event.payload?.subscription?.entity;
  if (event.event?.startsWith("subscription.") && sub?.id) {
    await applyProviderSubscription(await getDb(), sub);
  }
  return NextResponse.json({ ok: true });
}
