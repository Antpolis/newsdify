import fs from "node:fs";
import path from "node:path";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { DatabaseConfig } from "../interfaces/index.js";
import { createDatabase } from "./client.js";

export interface RunMigrationsOptions {
  migrationsFolder?: string;
}

/**
 * Resolves the bundled packages/core/drizzle/ folder reliably from both
 * src/db/migrate.ts (tsx) and dist/index.js (built output) regardless of CWD.
 */
export function resolveMigrationsFolder(): string {
  const here = import.meta.dirname;
  const candidates = [
    path.resolve(here, "../../drizzle"),
    path.resolve(here, "../drizzle")
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error(
    `Unable to locate Newsdify migrations folder. Checked: ${candidates.join(", ")}`
  );
}

/**
 * Runs Drizzle SQL migrations idempotently against the configured PostgreSQL
 * database and always closes the connection pool before returning or throwing.
 */
export async function runMigrations(
  config: DatabaseConfig,
  options?: RunMigrationsOptions
): Promise<void> {
  const migrationsFolder =
    options?.migrationsFolder ?? resolveMigrationsFolder();
  const connection = createDatabase(config);
  try {
    await migrate(connection.db, { migrationsFolder });
  } finally {
    await connection.close();
  }
}
