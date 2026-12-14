import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Demo-only hosting (no DATABASE_URL) keeps data in each server instance's memory,
 * and Vercel runs several instances. A database session row made on one instance
 * doesn't exist on the next, which signed visitors out at random. Demo visitors
 * instead carry a signed guest id; any instance can rebuild the same demo account
 * (sample data is deterministic) from it.
 */
const secret = () => process.env.ENCRYPTION_KEY || process.env.CRON_SECRET || process.env.VERCEL_PROJECT_ID || "local-demo";
const mac = (id: string) => createHmac("sha256", secret()).update(`demo:${id}`).digest("base64url");

export const signDemoToken = (id: string) => `demo.${id}.${mac(id)}`;

export function verifyDemoToken(token: string | undefined): string | null {
  const m = token?.match(/^demo\.([a-z0-9]{6,32})\.([A-Za-z0-9_-]+)$/);
  if (!m) return null;
  const want = Buffer.from(mac(m[1]));
  const got = Buffer.from(m[2]);
  return want.length === got.length && timingSafeEqual(want, got) ? m[1] : null;
}
