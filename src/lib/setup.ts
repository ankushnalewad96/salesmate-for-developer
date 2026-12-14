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
  return out;
}
