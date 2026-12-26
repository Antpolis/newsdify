import test from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { captureAndStripSecrets } from "../src/secrets.js";
import { createWebsiteRuntime } from "../src/runtime.js";

test("captureAndStripSecrets moves secrets out of process.env", () => {
  process.env.NEWSDIFY_SECRET_DB_URL = "postgres://secret";
  const secrets = captureAndStripSecrets();
  assert.equal(secrets.get("NEWSDIFY_SECRET_DB_URL"), "postgres://secret");
  assert.equal(process.env.NEWSDIFY_SECRET_DB_URL, undefined);
});

test("readiness endpoint returns 503 before markReady()", async () => {
  const runtime = createWebsiteRuntime();
  const server = await runtime.listen(0, "127.0.0.1");
  const { port } = server.address() as AddressInfo;

  const preReady = await fetch(`http://127.0.0.1:${port}/ready`);
  assert.equal(preReady.status, 503);

  await runtime.close();
});

test("loads bundled commerce plugin, enforces permissions, and isolates errors", async () => {
  const runtime = createWebsiteRuntime();
  const commerceDir = path.resolve(process.cwd(), "../../plugins/commerce");

  await runtime.loadPluginFromDir(commerceDir);
  runtime.markReady();

  const server = await runtime.listen(0, "127.0.0.1");
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  // Ready check lists loaded plugins
  const readyRes = await fetch(`${baseUrl}/ready`);
  assert.equal(readyRes.status, 200);
  const readyJson = (await readyRes.json()) as { plugins: string[] };
  assert.deepEqual(readyJson.plugins, ["commerce"]);

  // Plugin route creates and reads declared "products" collection
  const createRes = await fetch(`${baseUrl}/plugins/commerce/products`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "Pro Theme", price: 49 })
  });
  assert.equal(createRes.status, 200);
  const created = (await createRes.json()) as { name: string };
  assert.equal(created.name, "Pro Theme");

  const listRes = await fetch(`${baseUrl}/plugins/commerce/products`);
  assert.equal(listRes.status, 200);
  const list = (await listRes.json()) as unknown[];
  assert.equal(list.length, 1);

  // Undeclared collection access is blocked with 403 and attributed to pluginId
  const deniedRes = await fetch(`${baseUrl}/plugins/commerce/secret-leak-attempt`);
  assert.equal(deniedRes.status, 403);
  const denied = (await deniedRes.json()) as { pluginId: string };
  assert.equal(denied.pluginId, "commerce");
  assert.equal(runtime.pluginErrors.length, 1);
  assert.equal(runtime.pluginErrors[0].pluginId, "commerce");

  // Filters & services work
  const meta = await runtime.applyFilters("page.metadata", { title: "Shop" });
  assert.deepEqual(meta, { title: "Shop", type: "product" });

  const svc = runtime.getService<{ calculatePrice(base: number): number }>("commerce");
  assert.equal(svc?.calculatePrice(100), 110);

  await runtime.close();
});
