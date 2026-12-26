import pg from "pg";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import type { DatabaseConfig } from "../interfaces/index.js";
import { schema } from "./schema/index.ts";
import { toPoolConfig } from "./config.js";

export const NEWSDIFY_DB = Symbol("NEWSDIFY_DB");

export type NewsdifyDatabase = NodePgDatabase<typeof schema>;

export interface DatabaseConnection {
  db: NewsdifyDatabase;
  pool: pg.Pool;
  ping(timeoutMs?: number): Promise<void>;
  close(): Promise<void>;
}

const DEFAULT_PING_TIMEOUT_MS = 5000;

/**
 * Creates a validated PostgreSQL Pool and Drizzle ORM instance bound to
 * the Newsdify 14-table schema.
 */
export function createDatabase(config: DatabaseConfig): DatabaseConnection {
  const pool = new pg.Pool(toPoolConfig(config));
  const db = drizzle(pool, { schema });

  async function ping(timeoutMs = DEFAULT_PING_TIMEOUT_MS): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        pool.query("SELECT 1"),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(new Error(`Database ping timed out after ${timeoutMs}ms.`));
          }, timeoutMs);
        })
      ]);
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  }

  async function close(): Promise<void> {
    await pool.end();
  }

  return { db, pool, ping, close };
}
