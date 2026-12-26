import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { eq } from "drizzle-orm";
import {
  CoreDataStore,
  InMemoryDataStore,
  PermissionError,
  PostgresDataStore,
  plugin_records,
  schema
} from "../src/index.js";

const { Pool } = pg;

const testDbHost = process.env.NEWSDIFY_TEST_DB_HOST;
const testDbConfig = testDbHost
  ? {
      host: testDbHost,
      port: Number(process.env.NEWSDIFY_TEST_DB_PORT ?? 5432),
      user: process.env.NEWSDIFY_TEST_DB_USER ?? "postgres",
      password: process.env.NEWSDIFY_TEST_DB_PASSWORD ?? "postgres",
      database: process.env.NEWSDIFY_TEST_DB_NAME ?? "newsdify_test"
    }
  : null;

test("CoreDataStore aliases InMemoryDataStore", () => {
  assert.equal(CoreDataStore, InMemoryDataStore);
});

test("InMemoryDataStore isolates records by (pluginId, collection)", async () => {
  const store = new InMemoryDataStore();
  const pluginA = store.createScoped("plugin-a", ["products"]);
  const pluginB = store.createScoped("plugin-b", ["products"]);

  const recA = await pluginA.insert("products", { name: "Alpha Widget" });
  const recB = await pluginB.insert("products", { name: "Beta Widget" });

  assert.ok(recA.id);
  assert.ok(recB.id);
  assert.notEqual(recA.id, recB.id);

  const listA = await pluginA.find("products");
  const listB = await pluginB.find("products");

  assert.equal(listA.length, 1);
  assert.equal(listA[0].name, "Alpha Widget");
  assert.equal(listB.length, 1);
  assert.equal(listB[0].name, "Beta Widget");
});

test("InMemoryDataStore enforces PermissionError on undeclared collections", async () => {
  const store = new InMemoryDataStore();
  const scoped = store.createScoped("plugin-a", ["products"]);

  await assert.rejects(
    () => scoped.find("orders"),
    (err: unknown) => err instanceof PermissionError && err.pluginId === "plugin-a"
  );

  await assert.rejects(
    () => scoped.insert("orders", { total: 10 }),
    (err: unknown) => err instanceof PermissionError && err.pluginId === "plugin-a"
  );
});

test("InMemoryDataStore prevents plugin payload from spoofing id", async () => {
  const store = new InMemoryDataStore();
  const scoped = store.createScoped("plugin-a", ["products"]);

  const spoofedPayload = { id: "00000000-0000-0000-0000-000000000000", name: "Spoof" };
  const created = await scoped.insert("products", spoofedPayload as Omit<typeof spoofedPayload, "id">);

  assert.notEqual(created.id, "00000000-0000-0000-0000-000000000000");

  const list = await scoped.find("products");
  assert.equal(list[0].id, created.id);
});

test(
  "PostgresDataStore persists, isolates, orders by created_at ASC, and enforces permissions",
  { skip: !testDbConfig },
  async () => {
    const pool = new Pool(testDbConfig!);
    const db = drizzle(pool, { schema });
    const store = new PostgresDataStore(db);

    const pluginAId = "test-plugin-a";
    const pluginBId = "test-plugin-b";

    try {
      // Clean up any leftover rows from prior runs
      await db.delete(plugin_records).where(eq(plugin_records.pluginId, pluginAId));
      await db.delete(plugin_records).where(eq(plugin_records.pluginId, pluginBId));

      const pluginA = store.createScoped(pluginAId, ["products"]);
      const pluginB = store.createScoped(pluginBId, ["products"]);

      // PermissionError on undeclared collection
      await assert.rejects(
        () => pluginA.find("orders"),
        (err: unknown) => err instanceof PermissionError && err.pluginId === pluginAId
      );
      await assert.rejects(
        () => pluginA.insert("orders", { total: 99 }),
        (err: unknown) => err instanceof PermissionError && err.pluginId === pluginAId
      );

      // Insert records with spoofed id attempt
      const spoofed = { id: "00000000-0000-0000-0000-000000000000", name: "First A" };
      const firstA = await pluginA.insert("products", spoofed as Omit<typeof spoofed, "id">);
      assert.notEqual(firstA.id, "00000000-0000-0000-0000-000000000000");

      // Small delay to ensure distinct created_at timestamps for ordering check
      await new Promise((resolve) => setTimeout(resolve, 15));
      const secondA = await pluginA.insert("products", { name: "Second A" });

      const firstB = await pluginB.insert("products", { name: "Only B" });

      // Cross-plugin isolation & created_at ASC ordering
      const listA = await pluginA.find("products");
      assert.equal(listA.length, 2);
      assert.equal(listA[0].id, firstA.id);
      assert.equal(listA[0].name, "First A");
      assert.equal(listA[1].id, secondA.id);
      assert.equal(listA[1].name, "Second A");

      const listB = await pluginB.find("products");
      assert.equal(listB.length, 1);
      assert.equal(listB[0].id, firstB.id);
      assert.equal(listB[0].name, "Only B");

      // Verify server-generated timestamps in DB
      const rawRows = await db
        .select()
        .from(plugin_records)
        .where(eq(plugin_records.id, firstA.id));
      assert.equal(rawRows.length, 1);
      assert.ok(rawRows[0].createdAt instanceof Date);
      assert.ok(rawRows[0].updatedAt instanceof Date);
    } finally {
      await db.delete(plugin_records).where(eq(plugin_records.pluginId, pluginAId));
      await db.delete(plugin_records).where(eq(plugin_records.pluginId, pluginBId));
      await pool.end();
    }
  }
);
