import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createDatabase } from "@newsdify/core";

const execFileAsync = promisify(execFile);
const CLI_BIN = path.resolve(import.meta.dirname, "../dist/bin.js");

const EXPECTED_TABLES = [
  "content_media",
  "content_metadata",
  "content_terms",
  "contents",
  "media",
  "media_terms",
  "plugin_records",
  "redirects",
  "settings",
  "term_metadata",
  "terms",
  "user_sessions",
  "user_tokens",
  "users"
];

interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

async function runCli(
  args: string[],
  envOverrides: Record<string, string | undefined> = {}
): Promise<RunResult> {
  const env: NodeJS.ProcessEnv = { ...process.env };
  // Clear DB secret env vars by default so tests are isolated.
  for (const key of [
    "NEWSDIFY_SECRET_DB_HOST",
    "NEWSDIFY_SECRET_DB_PORT",
    "NEWSDIFY_SECRET_DB_USERNAME",
    "NEWSDIFY_SECRET_DB_PASSWORD",
    "NEWSDIFY_SECRET_DB_DATABASE"
  ]) {
    delete env[key];
  }
  for (const [key, value] of Object.entries(envOverrides)) {
    if (value === undefined) {
      delete env[key];
    } else {
      env[key] = value;
    }
  }

  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [CLI_BIN, ...args], {
      env,
      timeout: 30_000
    });
    return { code: 0, stdout, stderr };
  } catch (err: unknown) {
    const e = err as { code?: number; stdout?: string; stderr?: string };
    return {
      code: typeof e.code === "number" ? e.code : 1,
      stdout: e.stdout ?? "",
      stderr: e.stderr ?? ""
    };
  }
}

describe("newsdify db migrate CLI (offline)", () => {
  it("documents db migrate in --help output", async () => {
    const res = await runCli(["--help"]);
    assert.equal(res.code, 0);
    assert.match(res.stdout, /newsdify db migrate/);
    assert.match(res.stdout, /--db-host/);
    assert.match(res.stdout, /--db-port/);
    assert.match(res.stdout, /--db-user/);
    assert.match(res.stdout, /--db-password/);
    assert.match(res.stdout, /--db-name/);
  });

  it("exits 1 when DB config is missing and does not leak password flag", async () => {
    const secret = "super-secret-flag-password-123";
    const res = await runCli(["db", "migrate", "--db-password", secret]);
    assert.equal(res.code, 1);
    assert.equal(res.stdout.includes(secret), false);
    assert.equal(res.stderr.includes(secret), false);
    assert.match(res.stderr, /Database config error/i);
  });

  it("exits 1 when DB port is invalid and does not leak env password", async () => {
    const secret = "super-secret-env-password-456";
    const res = await runCli(["db", "migrate"], {
      NEWSDIFY_SECRET_DB_HOST: "127.0.0.1",
      NEWSDIFY_SECRET_DB_PORT: "not-a-port",
      NEWSDIFY_SECRET_DB_USERNAME: "newsdify",
      NEWSDIFY_SECRET_DB_PASSWORD: secret,
      NEWSDIFY_SECRET_DB_DATABASE: "newsdify"
    });
    assert.equal(res.code, 1);
    assert.equal(res.stdout.includes(secret), false);
    assert.equal(res.stderr.includes(secret), false);
    assert.match(res.stderr, /port/i);
  });
});

const testDbHost = process.env.NEWSDIFY_TEST_DB_HOST;

describe("newsdify db migrate CLI (PostgreSQL E2E)", () => {
  it(
    "applies migrations idempotently twice and creates all 14 tables without leaking password",
    {
      skip: !testDbHost
        ? "Set NEWSDIFY_TEST_DB_HOST (and optional PORT/USERNAME/PASSWORD/DATABASE) to run PostgreSQL E2E test"
        : false
    },
    async () => {
      const config = {
        host: testDbHost!,
        port: Number(process.env.NEWSDIFY_TEST_DB_PORT ?? "5432"),
        username: process.env.NEWSDIFY_TEST_DB_USERNAME ?? "newsdify",
        password: process.env.NEWSDIFY_TEST_DB_PASSWORD ?? "newsdify",
        database: process.env.NEWSDIFY_TEST_DB_DATABASE ?? "newsdify"
      };

      const env = {
        NEWSDIFY_SECRET_DB_HOST: config.host,
        NEWSDIFY_SECRET_DB_PORT: String(config.port),
        NEWSDIFY_SECRET_DB_USERNAME: config.username,
        NEWSDIFY_SECRET_DB_PASSWORD: config.password,
        NEWSDIFY_SECRET_DB_DATABASE: config.database
      };

      const passwordIsDistinct =
        config.password.length > 0 &&
        config.password !== config.database &&
        config.password !== config.host &&
        config.password !== String(config.port);

      const first = await runCli(["db", "migrate"], env);
      assert.equal(first.code, 0, `First migrate failed: ${first.stderr}`);
      if (passwordIsDistinct) {
        assert.equal(first.stdout.includes(config.password), false);
        assert.equal(first.stderr.includes(config.password), false);
      }

      const second = await runCli(["db", "migrate"], env);
      assert.equal(second.code, 0, `Second migrate failed: ${second.stderr}`);
      if (passwordIsDistinct) {
        assert.equal(second.stdout.includes(config.password), false);
        assert.equal(second.stderr.includes(config.password), false);
      }

      const conn = createDatabase(config);
      try {
        const result = await conn.pool.query<{ table_name: string }>(
          `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name`
        );
        const tables = result.rows.map((r) => r.table_name).sort();
        for (const expected of EXPECTED_TABLES) {
          assert.ok(tables.includes(expected), `Expected table "${expected}" to exist. Found: ${tables.join(", ")}`);
        }
      } finally {
        await conn.close();
      }
    }
  );
});
