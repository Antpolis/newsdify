import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  resolveDatabaseConfig,
  validateDatabaseConfig,
  toPoolConfig,
  resolveMigrationsFolder
} from "../src/db/index.js";

test("AC-4: validateDatabaseConfig accepts valid config and defaults port to 5432", () => {
  const result = validateDatabaseConfig({
    host: "127.0.0.1",
    username: "newsdify",
    password: "super-secret-password",
    database: "newsdify_site"
  });

  assert.equal(result.host, "127.0.0.1");
  assert.equal(result.port, 5432);
  assert.equal(result.username, "newsdify");
  assert.equal(result.password, "super-secret-password");
  assert.equal(result.database, "newsdify_site");
});

test("AC-4: toPoolConfig maps username to pg user", () => {
  const poolConfig = toPoolConfig({
    host: "db.internal",
    port: 5433,
    username: "site_user",
    password: "super-secret-password",
    database: "site_db"
  });

  assert.equal(poolConfig.host, "db.internal");
  assert.equal(poolConfig.port, 5433);
  assert.equal(poolConfig.user, "site_user");
  assert.equal(poolConfig.password, "super-secret-password");
  assert.equal(poolConfig.database, "site_db");
});

test("AC-4: validateDatabaseConfig rejects missing host, database, username, or invalid port without leaking password", () => {
  const secret = "s3cr3t-do-not-leak-999";

  assert.throws(
    () =>
      validateDatabaseConfig({
        host: "   ",
        username: "u",
        password: secret,
        database: "db"
      }),
    (err: Error) => {
      assert.match(err.message, /host/i);
      assert.ok(!err.message.includes(secret), "error message must not leak password");
      return true;
    }
  );

  assert.throws(
    () =>
      validateDatabaseConfig({
        host: "localhost",
        username: "u",
        password: secret,
        database: ""
      }),
    (err: Error) => {
      assert.match(err.message, /database/i);
      assert.ok(!err.message.includes(secret), "error message must not leak password");
      return true;
    }
  );

  assert.throws(
    () =>
      validateDatabaseConfig({
        host: "localhost",
        username: "",
        password: secret,
        database: "db"
      }),
    (err: Error) => {
      assert.match(err.message, /username/i);
      assert.ok(!err.message.includes(secret), "error message must not leak password");
      return true;
    }
  );

  for (const badPort of [Number.NaN, 0, -1, 65536, 5432.5]) {
    assert.throws(
      () =>
        validateDatabaseConfig({
          host: "localhost",
          port: badPort,
          username: "u",
          password: secret,
          database: "db"
        }),
      (err: Error) => {
        assert.match(err.message, /port/i);
        assert.ok(!err.message.includes(secret), "error message must not leak password");
        return true;
      }
    );
  }
});

test("AC-4: resolveDatabaseConfig reads NEWSDIFY_SECRET_DB_* from provided secrets map and allows explicit overrides", () => {
  const secrets = new Map<string, string>([
    ["NEWSDIFY_SECRET_DB_HOST", "secret-host"],
    ["NEWSDIFY_SECRET_DB_PORT", "5439"],
    ["NEWSDIFY_SECRET_DB_USERNAME", "secret-user"],
    ["NEWSDIFY_SECRET_DB_PASSWORD", "secret-pass"],
    ["NEWSDIFY_SECRET_DB_DATABASE", "secret-db"]
  ]);

  const fromSecrets = resolveDatabaseConfig(undefined, secrets);
  assert.deepEqual(fromSecrets, {
    host: "secret-host",
    port: 5439,
    username: "secret-user",
    password: "secret-pass",
    database: "secret-db"
  });

  const overridden = resolveDatabaseConfig(
    { host: "override-host", port: 5432 },
    secrets
  );
  assert.equal(overridden.host, "override-host");
  assert.equal(overridden.port, 5432);
  assert.equal(overridden.username, "secret-user");
  assert.equal(overridden.password, "secret-pass");
  assert.equal(overridden.database, "secret-db");
});

test("AC-4: resolveDatabaseConfig rejects non-numeric NEWSDIFY_SECRET_DB_PORT without leaking password", () => {
  const secret = "ultra-secret-pass-42";
  const secrets = new Map<string, string>([
    ["NEWSDIFY_SECRET_DB_HOST", "localhost"],
    ["NEWSDIFY_SECRET_DB_PORT", "not-a-port"],
    ["NEWSDIFY_SECRET_DB_USERNAME", "user"],
    ["NEWSDIFY_SECRET_DB_PASSWORD", secret],
    ["NEWSDIFY_SECRET_DB_DATABASE", "db"]
  ]);

  assert.throws(
    () => resolveDatabaseConfig(undefined, secrets),
    (err: Error) => {
      assert.match(err.message, /port/i);
      assert.ok(!err.message.includes(secret), "error message must not leak password");
      return true;
    }
  );
});

test("AC-5: resolveMigrationsFolder returns existing packages/core/drizzle folder regardless of CWD", () => {
  const originalCwd = process.cwd();
  try {
    process.chdir("/");
    const folder = resolveMigrationsFolder();
    assert.ok(fs.existsSync(folder), `migrations folder must exist: ${folder}`);
    assert.ok(
      fs.existsSync(path.join(folder, "meta", "_journal.json")),
      "migrations folder must contain meta/_journal.json"
    );
  } finally {
    process.chdir(originalCwd);
  }
});
