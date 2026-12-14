/**
 * Razorpay Subscriptions (https://razorpay.com/docs/api/payments/subscriptions/).
 * Plans are created through the API on first use and their ids cached in app_config,
 * so the only setup is the API keys and a webhook.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

const API = "https://api.razorpay.com/v1";

export interface RazorpayConfig {
  keyId: string;
  keySecret: string;
  webhookSecret?: string;
}

export function razorpayConfig(): RazorpayConfig | null {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) return null;
  return { keyId, keySecret, webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET };
}

export interface RazorpaySubscription {
  id: string;
  plan_id: string;
  status: "created" | "authenticated" | "active" | "pending" | "halted" | "cancelled" | "completed" | "expired" | "paused";
  current_start?: number | null;
  current_end?: number | null;
  charge_at?: number | null;
  short_url?: string;
  notes?: Record<string, string>;
}

export class RazorpayClient {
  constructor(
    private cfg: RazorpayConfig,
    private fetchImpl: typeof fetch = fetch,
  ) {}

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await this.fetchImpl(`${API}${path}`, {
      method,
      headers: { authorization: `Basic ${Buffer.from(`${this.cfg.keyId}:${this.cfg.keySecret}`).toString("base64")}`, "content-type": "application/json" },
      body: body == null ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    const json = text ? JSON.parse(text) : {};
    if (!res.ok) throw new Error(`Razorpay: ${json?.error?.description ?? `HTTP ${res.status}`}`);
    return json as T;
  }

  createPlan(name: string, amountInr: number) {
    return this.call<{ id: string }>("POST", "/plans", {
      period: "monthly",
      interval: 1,
      item: { name, amount: Math.round(amountInr * 100), currency: "INR", description: `${name} monthly plan` },
    });
  }

  createSubscription(planId: string, notes: Record<string, string>, startAt?: number) {
    return this.call<RazorpaySubscription>("POST", "/subscriptions", {
      plan_id: planId,
      total_count: 120,
      quantity: 1,
      customer_notify: 1,
      notes,
      ...(startAt ? { start_at: startAt } : {}),
    });
  }

  getSubscription(id: string) {
    return this.call<RazorpaySubscription>("GET", `/subscriptions/${encodeURIComponent(id)}`);
  }

  changePlan(id: string, planId: string) {
    return this.call<RazorpaySubscription>("PATCH", `/subscriptions/${encodeURIComponent(id)}`, { plan_id: planId, schedule_change_at: "now", customer_notify: 1 });
  }

  cancel(id: string, atCycleEnd: boolean) {
    return this.call<RazorpaySubscription>("POST", `/subscriptions/${encodeURIComponent(id)}/cancel`, { cancel_at_cycle_end: atCycleEnd ? 1 : 0 });
  }
}

/** Razorpay signs the raw webhook body with HMAC-SHA256 using the webhook secret. */
export function verifyWebhookSignature(rawBody: string, signature: string | null, secret: string): boolean {
  if (!signature) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}
