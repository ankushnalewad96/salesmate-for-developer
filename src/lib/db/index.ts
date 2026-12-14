import "server-only";
import path from "node:path";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

export type DB = PgDatabase<PgQueryResultHKT, typeof schema>;

const MIGRATIONS = path.join(process.cwd(), "drizzle");

/**
 * Postgres when DATABASE_URL is set (production); otherwise an embedded PGlite
 * database in ./.data (local development with zero setup), or in memory when
 * hosted on Vercel without a database (demo only).
 */
async function connect(): Promise<DB> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { default: postgres } = await import("postgres");
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    const client = postgres(url, { max: Number(process.env.DATABASE_POOL_SIZE ?? 5), prepare: false });
    const db = drizzle(client, { schema });
    // Serialise migrations across instances starting at the same time.
    await client`select pg_advisory_lock(727274)`;
    try {
      await migrate(db, { migrationsFolder: MIGRATIONS });
    } finally {
      await client`select pg_advisory_unlock(727274)`;
    }
    return db as unknown as DB;
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  // On Vercel without DATABASE_URL (demo mode, see lib/setup.ts) the filesystem
  // is read-only and short-lived, so keep the throwaway database in memory.
  const dir = process.env.VERCEL ? "memory://" : (process.env.PGLITE_DIR ?? path.join(process.cwd(), ".data", "pglite"));
  if (dir !== "memory://") (await import("node:fs")).mkdirSync(dir, { recursive: true });
  const client = dir === "memory://" ? new PGlite() : new PGlite(dir);
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: MIGRATIONS });
  return db as unknown as DB;
}

const g = globalThis as unknown as { __db?: Promise<DB> };

export function getDb(): Promise<DB> {
  g.__db ??= connect().catch((e) => {
    g.__db = undefined;
    throw e;
  });
  return g.__db;
}

export { schema };
