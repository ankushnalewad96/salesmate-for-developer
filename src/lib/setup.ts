import { llmConfigured } from "./ai/llm";
/**
 * Hosting checks. A fresh Vercel import has no database or keys yet; instead of
 * crashing, the app runs in demo mode on a throwaway in-memory database and
 * shows the owner what to configure.
 */
export type SetupItem = { key: string; why: string; how: string };

const onVercel = () => !!process.env.VERCEL;
const production = () => process.env.NODE_ENV === "production";

/** Hosted without a database: accounts are off, only the demo runs (in memory). */
export const demoOnly = () => onVercel() && !process.env.DATABASE_URL;

export function missingSetup(): SetupItem[] {
  const out: SetupItem[] = [];
  if (onVercel() && !process.env.DATABASE_URL) {
    out.push({
      key: "DATABASE_URL",
      why: "Stores accounts, connected stores and synced data. Without it only the demo works.",
      how: "Vercel project → Storage → Create Database → Neon (Postgres) → Connect to this project. Vercel adds DATABASE_URL for you.",
    });
  }
  if (production() && !process.env.ENCRYPTION_KEY) {
    out.push({
      key: "ENCRYPTION_KEY",
      why: "Encrypts marketplace credentials. Without it sellers can't connect Amazon or Flipkart.",
      how: "Settings → Environment Variables. A random 32-byte value in base64 (run: openssl rand -base64 32).",
    });
  }
  if (onVercel() && !process.env.CRON_SECRET) {
    out.push({
      key: "CRON_SECRET",
      why: "Protects the scheduled sync. Without it stores only sync when someone presses Sync now.",
      how: "Settings → Environment Variables. Any random string of 16+ characters (run: openssl rand -hex 24).",
    });
  }
  if (!process.env.RESEND_API_KEY) {
    out.push({
      key: "RESEND_API_KEY, REPORT_FROM_EMAIL",
      why: "Sends the weekly and monthly performance reports sellers schedule in Settings → Email reports.",
      how: "resend.com → API Keys → Create (free tier). Verify your domain there, then set REPORT_FROM_EMAIL to e.g. Reports <reports@yourdomain.com>.",
    });
  }
  return out;
}

/** Settings that unlock optional features: shown on /setup but never block the site. */
export function optionalSetup(): SetupItem[] {
  const out: SetupItem[] = [];
  if (!process.env.SUPER_ADMIN_EMAILS) {
    out.push({
      key: "SUPER_ADMIN_EMAILS",
      why: "Opens the platform admin panel at /admin for you: every customer, their plan and usage, MRR, trials, suspending accounts and viewing the app as a customer for support.",
      how: "Your own account email (sign up first). Separate several with commas.",
    });
  }
  if (!llmConfigured()) {
    out.push({
      key: "AI_API_KEY",
      why: "Turns on the AI assistant, which answers questions about each seller's data using open-source models (Llama 3.3 70B on Groq by default). Each plan includes a monthly number of questions.",
      how: "console.groq.com → API Keys → Create API Key (free tier, no card). To use OpenRouter, Together or your own Ollama server instead, also set AI_BASE_URL and AI_MODEL.",
    });
  }
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
    out.push({
      key: "RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET",
      why: "Turns on paid plans: free trial, then monthly subscriptions through Razorpay. Until they're set, every feature is free and unlimited.",
      how: "Razorpay Dashboard → Account & Settings → API Keys → Generate key (Test mode first, then Live).",
    });
  }
  if (!process.env.RAZORPAY_WEBHOOK_SECRET) {
    out.push({
      key: "RAZORPAY_WEBHOOK_SECRET",
      why: "Confirms payments, renewals, failures and cancellations automatically.",
      how: "Razorpay Dashboard → Account & Settings → Webhooks → Add: URL https://<your-domain>/api/billing/razorpay, events subscription.*, choose a secret and use the same value here.",
    });
  }
  return out;
}
