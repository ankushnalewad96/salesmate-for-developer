import { eq } from "drizzle-orm";
import { BRAND } from "../brand";
import type { DB } from "../db";
import { subscriptions, type Branding } from "../db/schema";
import { entitlementsForOwner, ensureSubscription, ownerOf } from "./billing";

export interface ResolvedBrand {
  name: string;
  logoUrl: string | null;
  color: string | null;
  supportEmail: string | null;
  /** True when an agency's own branding replaces the product's */
  custom: boolean;
}

const DEFAULT: ResolvedBrand = { name: BRAND, logoUrl: null, color: null, supportEmail: null, custom: false };

/** The brand everyone in this workspace sees: the owning agency's, when its plan includes white-label. */
export async function brandForWorkspace(db: DB, workspaceId: string): Promise<ResolvedBrand> {
  const ownerId = await ownerOf(db, workspaceId);
  if (!ownerId) return DEFAULT;
  const [s] = await db.select({ branding: subscriptions.branding }).from(subscriptions).where(eq(subscriptions.ownerId, ownerId));
  const b = s?.branding;
  if (!b || !(b.name || b.logoUrl || b.color)) return DEFAULT;
  const ent = await entitlementsForOwner(db, ownerId);
  if (!ent.active || !ent.plan.features.whiteLabel) return DEFAULT;
  return { name: b.name || BRAND, logoUrl: b.logoUrl || null, color: b.color || null, supportEmail: b.supportEmail || null, custom: true };
}

export async function brandingOf(db: DB, ownerId: string): Promise<Branding> {
  const [s] = await db.select({ branding: subscriptions.branding }).from(subscriptions).where(eq(subscriptions.ownerId, ownerId));
  return s?.branding ?? {};
}

/** Validates and saves an owner's white-label settings. Empty fields fall back to the product's. */
export async function saveBranding(db: DB, ownerId: string, input: Branding) {
  const name = (input.name ?? "").trim().slice(0, 40);
  const logoUrl = (input.logoUrl ?? "").trim();
  const color = (input.color ?? "").trim();
  const supportEmail = (input.supportEmail ?? "").trim().toLowerCase();
  if (logoUrl && !/^https:\/\/[^\s"'<>]+$/i.test(logoUrl)) throw new Error("The logo must be an https:// image link");
  if (color && !/^#[0-9a-f]{6}$/i.test(color)) throw new Error("Pick the colour as #rrggbb, for example #0f766e");
  if (supportEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supportEmail)) throw new Error("Enter a valid support email");
  const ent = await entitlementsForOwner(db, ownerId);
  if (!ent.plan.features.whiteLabel) throw new Error("White-label branding is part of the Agency plan");
  await ensureSubscription(db, ownerId);
  await db
    .update(subscriptions)
    .set({ branding: { name, logoUrl, color, supportEmail }, updatedAt: new Date() })
    .where(eq(subscriptions.ownerId, ownerId));
}
