import type { PoolConfig } from "pg";
import type { DatabaseConfig } from "../interfaces/index.js";

const DEFAULT_PG_PORT = 5432;

function readSecretOrEnv(
  key: string,
  secrets?: ReadonlyMap<string, string>
): string | undefined {
  if (secrets?.has(key)) {
    return secrets.get(key);
  }
  return process.env[key];
}

function parsePort(raw: string | undefined): number | undefined {
  if (raw === undefined || raw.trim() === "") {
    return undefined;
  }
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return Number.NaN;
  }
  return Number.parseInt(trimmed, 10);
}

/**
 * Validates a PostgreSQL DatabaseConfig without ever embedding the password
 * or credentialed URLs in thrown error messages.
 */
export function validateDatabaseConfig(config: DatabaseConfig): DatabaseConfig {
  const host = typeof config.host === "string" ? config.host.trim() : "";
  if (!host) {
    throw new Error("Database config error: host must be a non-empty string.");
  }

  const database = typeof config.database === "string" ? config.database.trim() : "";
  if (!database) {
    throw new Error("Database config error: database must be a non-empty string.");
  }

  const username = typeof config.username === "string" ? config.username.trim() : "";
  if (!username) {
    throw new Error("Database config error: username must be a non-empty string.");
  }

  if (typeof config.password !== "string") {
    throw new Error("Database config error: password must be a string.");
  }

  const port = config.port === undefined ? DEFAULT_PG_PORT : config.port;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(
      "Database config error: port must be an integer between 1 and 65535."
    );
  }

  return {
    host,
    port,
    username,
    password: config.password,
    database
  };
}

/**
 * Resolves PostgreSQL configuration from explicit overrides and/or
 * NEWSDIFY_SECRET_DB_* environment variables (from a captured secrets map
 * or process.env).
 */
export function resolveDatabaseConfig(
  explicit?: Partial<DatabaseConfig>,
  secrets?: ReadonlyMap<string, string>
): DatabaseConfig {
  const host =
    explicit?.host ?? readSecretOrEnv("NEWSDIFY_SECRET_DB_HOST", secrets) ?? "";
  const port =
    explicit?.port !== undefined
      ? explicit.port
      : parsePort(readSecretOrEnv("NEWSDIFY_SECRET_DB_PORT", secrets));
  const username =
    explicit?.username ??
    readSecretOrEnv("NEWSDIFY_SECRET_DB_USERNAME", secrets) ??
    "";
  const password =
    explicit?.password ??
    readSecretOrEnv("NEWSDIFY_SECRET_DB_PASSWORD", secrets) ??
    "";
  const database =
    explicit?.database ??
    readSecretOrEnv("NEWSDIFY_SECRET_DB_DATABASE", secrets) ??
    "";

  return validateDatabaseConfig({
    host,
    port,
    username,
    password,
    database
  });
}

/**
 * Maps a validated DatabaseConfig to pg.PoolConfig (`username` -> `user`).
 */
export function toPoolConfig(config: DatabaseConfig): PoolConfig {
  const validated = validateDatabaseConfig(config);
  return {
    host: validated.host,
    port: validated.port,
    user: validated.username,
    password: validated.password,
    database: validated.database
  };
}
