import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { createWebsiteRuntime } from "../src/runtime.js";

test("serves /admin/* SPA fallback and /admin/assets/* without shadowing /api/admin/*", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "newsdify-admin-spa-"));
  const assetsDir = path.join(tmpDir, "assets");
  await mkdir(assetsDir, { recursive: true });
  await writeFile(path.join(tmpDir, "index.html"), "<!doctype html><div id=\"app\">admin-spa</div>");
  await writeFile(path.join(assetsDir, "app.js"), "console.log('admin');");

  const runtime = createWebsiteRuntime({ adminDistDir: tmpDir });
  runtime.markReady();
  const server = await runtime.listen(0, "127.0.0.1");
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    for (const spaPath of ["/admin", "/admin/", "/admin/login", "/admin/setup", "/admin/contents/abc"]) {
      const res = await fetch(`${baseUrl}${spaPath}`);
      assert.equal(res.status, 200, `expected 200 for ${spaPath}`);
      const contentType = res.headers.get("content-type") ?? "";
      assert.ok(contentType.includes("text/html"), `expected text/html for ${spaPath}, got ${contentType}`);
      const body = await res.text();
      assert.ok(body.includes("admin-spa"), `expected SPA HTML for ${spaPath}`);
    }

    const assetRes = await fetch(`${baseUrl}/admin/assets/app.js`);
    assert.equal(assetRes.status, 200);
    const assetBody = await assetRes.text();
    assert.ok(assetBody.includes("console.log('admin')"));

    // Unknown /api/admin/* must return JSON 404, NOT SPA HTML
    const api404 = await fetch(`${baseUrl}/api/admin/unknown-endpoint`);
    assert.equal(api404.status, 404);
    const apiContentType = api404.headers.get("content-type") ?? "";
    assert.ok(apiContentType.includes("application/json"), `expected JSON 404, got ${apiContentType}`);
    const apiJson = (await api404.json()) as Record<string, unknown>;
    assert.ok(apiJson && typeof apiJson === "object");
  } finally {
    await runtime.close();
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test("returns 404 for /admin when adminDistDir is absent", async () => {
  const runtime = createWebsiteRuntime({ adminDistDir: "" });
  runtime.markReady();
  const server = await runtime.listen(0, "127.0.0.1");
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const res = await fetch(`${baseUrl}/admin`);
    assert.equal(res.status, 404);
  } finally {
    await runtime.close();
  }
});
