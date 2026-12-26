import test from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import { createWebsiteRuntime } from "../src/runtime.js";
import { startWebsiteServer } from "../src/server.js";
import { runMigrations, resolveMigrationsFolder, type DatabaseConnection } from "../src/db/index.js";
import type { DatabaseConfig } from "../src/interfaces/index.js";

function createMockDb(options: {
  shouldFailPing?: boolean;
  onClose?: () => Promise<void> | void;
}): DatabaseConnection {
  return {
    db: {} as DatabaseConnection["db"],
    pool: {} as DatabaseConnection["pool"],
    async ping() {
      if (options.shouldFailPing) {
        throw new Error("Connection refused");
      }
    },
    async close() {
      await options.onClose?.();
    }
  };
}

function getTestDbConfig(): DatabaseConfig | null {
  const host = process.env.NEWSDIFY_TEST_DB_HOST;
  const database = process.env.NEWSDIFY_TEST_DB_DATABASE;
  const username = process.env.NEWSDIFY_TEST_DB_USERNAME;
  const password = process.env.NEWSDIFY_TEST_DB_PASSWORD;
  if (!host || !database || !username || password === undefined) {
    return null;
  }
  return {
    host,
    port: process.env.NEWSDIFY_TEST_DB_PORT
      ? Number(process.env.NEWSDIFY_TEST_DB_PORT)
      : 5432,
    username,
    password,
    database
  };
}

test("GET /ready returns database: 'none' when no DB is attached", async () => {
  const runtime = createWebsiteRuntime();
  runtime.markReady();
  const server = await runtime.listen(0, "127.0.0.1");
  const { port } = server.address() as AddressInfo;

  try {
    const res = await fetch(`http://127.0.0.1:${port}/ready`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { status: string; plugins: string[]; database: string };
    assert.equal(body.status, "ready");
    assert.deepEqual(body.plugins, []);
    assert.equal(body.database, "none");
  } finally {
    await runtime.close();
  }
});

test("GET /ready returns 200 connected when db.ping() succeeds", async () => {
  const mockDb = createMockDb({ shouldFailPing: false });
  const runtime = createWebsiteRuntime({ db: mockDb });
  runtime.markReady();
  const server = await runtime.listen(0, "127.0.0.1");
  const { port } = server.address() as AddressInfo;

  try {
    const res = await fetch(`http://127.0.0.1:${port}/ready`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { status: string; database: string };
    assert.equal(body.status, "ready");
    assert.equal(body.database, "connected");
  } finally {
    await runtime.close();
  }
});

test("GET /ready returns 503 degraded when db.ping() fails while GET /health stays 200", async () => {
  const mockDb = createMockDb({ shouldFailPing: true });
  const runtime = createWebsiteRuntime({ db: mockDb });
  runtime.markReady();
  const server = await runtime.listen(0, "127.0.0.1");
  const { port } = server.address() as AddressInfo;

  try {
    const healthRes = await fetch(`http://127.0.0.1:${port}/health`);
    assert.equal(healthRes.status, 200);
    assert.deepEqual(await healthRes.json(), { status: "ok" });

    const readyRes = await fetch(`http://127.0.0.1:${port}/ready`);
    assert.equal(readyRes.status, 503);
    assert.deepEqual(await readyRes.json(), {
      status: "degraded",
      database: "unreachable"
    });
  } finally {
    await runtime.close();
  }
});

test("runtime.close() closes DB pool idempotently and without listen()", async () => {
  let closeCalls = 0;
  const mockDb = createMockDb({
    onClose: () => {
      closeCalls += 1;
    }
  });
  const runtime = createWebsiteRuntime({ db: mockDb });
  await runtime.close();
  await runtime.close();
  assert.equal(closeCalls, 1);
});

test("startWebsiteServer() fails fast when database is unreachable and omits password from errors", async () => {
  const tempSite = await mkdtemp(path.join(os.tmpdir(), "newsdify-site-fail-"));
  const secretPassword = "super-secret-db-password-never-log";
  try {
    await assert.rejects(
      async () => {
        await startWebsiteServer({
          siteDir: tempSite,
          port: 0,
          logger: false,
          database: {
            host: "127.0.0.1",
            port: 1,
            username: "newsdify",
            password: secretPassword,
            database: "newsdify_unreachable"
          }
        });
      },
      (err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        assert.equal(
          msg.includes(secretPassword),
          false,
          "error message must never contain DB password"
        );
        return true;
      }
    );
  } finally {
    await rm(tempSite, { recursive: true, force: true });
  }
});

test("startWebsiteServer() strips NEWSDIFY_SECRET_* and boots offline without DB config", async () => {
  const tempSite = await mkdtemp(path.join(os.tmpdir(), "newsdify-site-offline-"));
  process.env.NEWSDIFY_SECRET_CUSTOM = "strip-me";
  const { runtime } = await startWebsiteServer({
    siteDir: tempSite,
    port: 0,
    host: "127.0.0.1",
    logger: false
  });
  try {
    assert.equal(process.env.NEWSDIFY_SECRET_CUSTOM, undefined);
  } finally {
    await runtime.close();
    await rm(tempSite, { recursive: true, force: true });
  }
});

const testDbConfig = getTestDbConfig();
const skipReason = testDbConfig
  ? false
  : "NEWSDIFY_TEST_DB_* environment variables are not set";

test(
  "AC-10: startWebsiteServer() persists commerce plugin records across full runtime restart",
  { skip: skipReason },
  async () => {
    const config = testDbConfig!;
    await runMigrations(config, { migrationsFolder: resolveMigrationsFolder() });

    const tempSite = await mkdtemp(path.join(os.tmpdir(), "newsdify-site-e2e-"));
    const pluginsDir = path.resolve(process.cwd(), "../../plugins");
    const productName = `Persist-Test-${Date.now()}`;

    try {
      const port = 43914;
      const run1 = await startWebsiteServer({
        siteDir: tempSite,
        pluginsDir,
        database: config,
        port,
        host: "127.0.0.1",
        logger: false
      });

      try {
        const ready1 = await fetch(`http://127.0.0.1:${port}/ready`);
        assert.equal(ready1.status, 200);
        const ready1Json = (await ready1.json()) as {
          status: string;
          plugins: string[];
          database: string;
        };
        assert.equal(ready1Json.status, "ready");
        assert.equal(ready1Json.database, "connected");
        assert.ok(ready1Json.plugins.includes("commerce"));

        const createRes = await fetch(`http://127.0.0.1:${port}/plugins/commerce/products`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name: productName, price: 99 })
        });
        assert.equal(createRes.status, 200);
        const created = (await createRes.json()) as { id: string; name: string };
        assert.equal(created.name, productName);
        assert.ok(created.id);
      } finally {
        await run1.runtime.close();
      }

      // Restart a brand-new server instance against the same PostgreSQL DB
      const run2 = await startWebsiteServer({
        siteDir: tempSite,
        pluginsDir,
        database: config,
        port,
        host: "127.0.0.1",
        logger: false
      });

      try {
        const listRes = await fetch(`http://127.0.0.1:${port}/plugins/commerce/products`);
        assert.equal(listRes.status, 200);
        const list = (await listRes.json()) as Array<{ name: string; price: number }>;
        assert.ok(
          list.some((item) => item.name === productName && item.price === 99),
          "product created before restart must persist after restart"
        );
      } finally {
        await run2.runtime.close();
      }
    } finally {
      await rm(tempSite, { recursive: true, force: true });
    }
  }
);
