import "server-only";
import { notFound } from "next/navigation";
import { currentUser } from "./auth/session";

/**
 * Platform super admins: the people who run this SaaS. Set SUPER_ADMIN_EMAILS to a
 * comma-separated list of account emails. They get the /admin panel (every customer,
 * plans and prices, revenue) and can view the app as a customer for support.
 */
export function superAdminEmails(): string[] {
  return (process.env.SUPER_ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export const isSuperAdmin = (email: string | null | undefined) => !!email && superAdminEmails().includes(email.toLowerCase());

/** The signed-in super admin, or a 404 for everyone else (the panel's existence isn't revealed). */
export async function requireSuperAdmin() {
  const user = await currentUser();
  // While viewing the app as a customer, the session belongs to the customer: no admin panel.
  if (!user || user.impersonatorId || !isSuperAdmin(user.email)) notFound();
  return user;
}
