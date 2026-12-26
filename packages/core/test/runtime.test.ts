import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import os from "node:os";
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

test("publicDir serves root static files without shadowing core routes, dotfiles, or /", async () => {
  const publicDir = await mkdtemp(path.join(os.tmpdir(), "newsdify-public-"));
  try {
    await writeFile(path.join(publicDir, "robots.txt"), "User-agent: *\nAllow: /\n", "utf-8");
    await writeFile(path.join(publicDir, ".gitkeep"), "", "utf-8");
    await writeFile(path.join(publicDir, "index.html"), "<html>shadow</html>", "utf-8");
    await writeFile(path.join(publicDir, "health"), "shadow-health", "utf-8");
    await mkdir(path.join(publicDir, "assets"), { recursive: true });
    await writeFile(path.join(publicDir, "assets", "verify.txt"), "ok", "utf-8");

    const runtime = createWebsiteRuntime({ publicDir });
    runtime.markReady();
    const server = await runtime.listen(0, "127.0.0.1");
    const { port } = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const robots = await fetch(`${baseUrl}/robots.txt`);
      assert.equal(robots.status, 200);
      assert.equal(robots.headers.get("x-content-type-options"), "nosniff");
      assert.match(await robots.text(), /User-agent: \*/);

      const nested = await fetch(`${baseUrl}/assets/verify.txt`);
      assert.equal(nested.status, 200);
      assert.equal(await nested.text(), "ok");

      const dotfile = await fetch(`${baseUrl}/.gitkeep`);
      assert.equal(dotfile.status, 404);

      const root = await fetch(`${baseUrl}/`);
      assert.equal(root.status, 404);

      const health = await fetch(`${baseUrl}/health`);
      assert.equal(health.status, 200);
      const healthBody = (await health.json()) as { status: string };
      assert.equal(healthBody.status, "ok");
    } finally {
      await runtime.close();
    }
  } finally {
    await rm(publicDir, { recursive: true, force: true });
  }
});
