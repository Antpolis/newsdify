import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { createWebsiteRuntime } from "../src/runtime.js";
import type { CoreModuleDefinition } from "../src/interfaces/index.js";
import { ModuleRouteError } from "../src/interfaces/index.js";

test("runtime boots extraModules and isolates setup() errors in moduleErrors", async () => {
  const throwingModule: CoreModuleDefinition = {
    id: "broken-mod",
    name: "Broken Module",
    description: "Throws during setup",
    version: "1.0.0",
    setup() {
      throw new Error("boom in setup");
    }
  };

  let healthyRan = false;
  const healthyModule: CoreModuleDefinition = {
    id: "healthy-mod",
    name: "Healthy Module",
    description: "Boots cleanly",
    version: "1.0.0",
    setup() {
      healthyRan = true;
    }
  };

  const runtime = createWebsiteRuntime({
    extraModules: [throwingModule, healthyModule],
    siteConfig: {
      modules: {
        "healthy-mod": { enabled: true }
      }
    }
  });
  runtime.markReady();

  const server = await runtime.listen(0, "127.0.0.1");
  const { port } = server.address() as AddressInfo;

  try {
    assert.equal(healthyRan, true);
    assert.equal(runtime.moduleManager.isModuleEnabled("healthy-mod"), true);
    assert.equal(runtime.moduleManager.isModuleEnabled("broken-mod"), false);
    assert.equal(runtime.moduleErrors.length, 1);
    assert.equal(runtime.moduleErrors[0].moduleId, "broken-mod");
    assert.equal(runtime.moduleErrors[0].phase, "setup");
    assert.match(runtime.moduleErrors[0].error, /boom in setup/);

    const health = await fetch(`http://127.0.0.1:${port}/health`);
    assert.equal(health.status, 200);
  } finally {
    await runtime.close();
  }
});

test("modulePublicRouter serves when enabled, falls through when disabled, and respects site/public/* precedence", async () => {
  const publicDir = await mkdtemp(path.join(os.tmpdir(), "newsdify-mod-pub-"));
  try {
    await writeFile(path.join(publicDir, "robots.txt"), "static robots", "utf-8");

    const enabledMod: CoreModuleDefinition = {
      id: "seo-enabled",
      name: "SEO Enabled",
      description: "Enabled test module",
      version: "1.0.0",
      setup(ctx) {
        ctx.publicRoutes.get("/sitemap.xml", () => ({ ok: true, source: "module" }));
        ctx.publicRoutes.get("/robots.txt", () => ({ ok: true, source: "module-robots" }));
      }
    };

    const disabledMod: CoreModuleDefinition = {
      id: "seo-disabled",
      name: "SEO Disabled",
      description: "Disabled test module",
      version: "1.0.0",
      setup(ctx) {
        ctx.publicRoutes.get("/disabled-route.xml", () => ({ ok: true }));
      }
    };

    const runtime = createWebsiteRuntime({
      publicDir,
      extraModules: [enabledMod, disabledMod],
      siteConfig: {
        modules: {
          "seo-enabled": { enabled: true },
          "seo-disabled": { enabled: false }
        }
      }
    });
    runtime.markReady();

    const server = await runtime.listen(0, "127.0.0.1");
    const { port } = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      // Enabled module root route works
      const sitemap = await fetch(`${baseUrl}/sitemap.xml`);
      assert.equal(sitemap.status, 200);
      assert.deepEqual(await sitemap.json(), { ok: true, source: "module" });

      // Static site/public/* file takes precedence over dynamic module root route
      const robots = await fetch(`${baseUrl}/robots.txt`);
      assert.equal(robots.status, 200);
      assert.equal(await robots.text(), "static robots");

      // Disabled module root route falls through to 404
      const disabled = await fetch(`${baseUrl}/disabled-route.xml`);
      assert.equal(disabled.status, 404);
    } finally {
      await runtime.close();
    }
  } finally {
    await rm(publicDir, { recursive: true, force: true });
  }
});

test("modulePublicRouter rejects reserved core prefixes", async () => {
  const reservedPaths = ["/api/foo", "/admin/foo", "/themes/foo", "/uploads/foo", "/ready", "/health"];

  for (const reserved of reservedPaths) {
    const mod: CoreModuleDefinition = {
      id: "bad-prefix",
      name: "Bad Prefix",
      description: "Tries to shadow a core prefix",
      version: "1.0.0",
      setup(ctx) {
        ctx.publicRoutes.get(reserved, () => ({ shadowed: true }));
      }
    };

    const runtime = createWebsiteRuntime({
      extraModules: [mod],
      siteConfig: { modules: { "bad-prefix": { enabled: true } } }
    });
    await runtime.listen(0, "127.0.0.1");
    try {
      assert.equal(runtime.moduleErrors.length, 1, `Expected error for reserved path ${reserved}`);
      assert.equal(runtime.moduleErrors[0].phase, "setup");
      assert.match(runtime.moduleErrors[0].error, /reserved/i);
    } finally {
      await runtime.close();
    }
  }
});

test("module event and filter hooks are live-gated and isolate errors", async () => {
  const receivedEvents: string[] = [];
  const mod: CoreModuleDefinition = {
    id: "hook-mod",
    name: "Hook Module",
    description: "Tests event and filter gating",
    version: "1.0.0",
    setup(ctx) {
      ctx.events.on("test.event", () => {
        receivedEvents.push("hook-mod");
      });
      ctx.filters.add<string, string>("test.filter", (val) => `${val}+mod`);
      ctx.filters.add<string, string>("test.throwing", () => {
        throw new Error("filter boom");
      });
    }
  };

  // Disabled module: event & filter skipped
  const disabledRuntime = createWebsiteRuntime({
    extraModules: [mod],
    siteConfig: { modules: { "hook-mod": { enabled: false } } }
  });
  await disabledRuntime.listen(0, "127.0.0.1");
  try {
    await disabledRuntime.emitEvent("test.event", {});
    assert.deepEqual(receivedEvents, []);
    const filtered = await disabledRuntime.applyFilters("test.filter", "base");
    assert.equal(filtered, "base");
  } finally {
    await disabledRuntime.close();
  }

  // Enabled module: event & filter run, error isolated in moduleErrors
  const enabledRuntime = createWebsiteRuntime({
    extraModules: [mod],
    siteConfig: { modules: { "hook-mod": { enabled: true } } }
  });
  await enabledRuntime.listen(0, "127.0.0.1");
  try {
    await enabledRuntime.emitEvent("test.event", {});
    assert.deepEqual(receivedEvents, ["hook-mod"]);
    const filtered = await enabledRuntime.applyFilters("test.filter", "base");
    assert.equal(filtered, "base+mod");

    const safeValue = await enabledRuntime.applyFilters("test.throwing", "keep-me");
    assert.equal(safeValue, "keep-me");
    assert.equal(enabledRuntime.moduleErrors.length, 1);
    assert.equal(enabledRuntime.moduleErrors[0].moduleId, "hook-mod");
    assert.equal(enabledRuntime.moduleErrors[0].phase, "filter");
  } finally {
    await enabledRuntime.close();
  }
});

test("moduleAdminRouter enforces CSRF on mutating methods and auth", async () => {
  const mod: CoreModuleDefinition = {
    id: "admin-mod",
    name: "Admin Module",
    description: "Tests module admin routes",
    version: "1.0.0",
    setup(ctx) {
      ctx.adminRoutes.get("/ping", () => ({ pong: true }));
      ctx.adminRoutes.post("/action", () => ({ acted: true }));
    }
  };

  const runtime = createWebsiteRuntime({
    extraModules: [mod],
    siteConfig: { modules: { "admin-mod": { enabled: true } } }
  });
  runtime.markReady();

  const server = await runtime.listen(0, "127.0.0.1");
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Mutating request without CSRF header/origin is rejected with 403
    const csrfFail = await fetch(`${baseUrl}/api/admin/modules/admin-mod/action`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({})
    });
    assert.equal(csrfFail.status, 403);

    // GET without DB returns 503 from requireAdminAuth (not 404 or 200)
    const getRes = await fetch(`${baseUrl}/api/admin/modules/admin-mod/ping`);
    assert.equal(getRes.status, 503);
  } finally {
    await runtime.close();
  }
});

test("CoreModuleContext exposes read-only ctx.secrets without leaking to process.env", async () => {
  const secretKey = "NEWSDIFY_SECRET_WORKFLOW_SMTP_PASS";
  let hasSecret = false;
  let secretValue: string | undefined;
  let hasMissing = true;
  let missingValue: string | undefined = "sentinel";

  const mod: CoreModuleDefinition = {
    id: "secrets-mod",
    name: "Secrets Module",
    description: "Reads internal secrets",
    version: "1.0.0",
    setup(ctx) {
      hasSecret = ctx.secrets.has(secretKey);
      secretValue = ctx.secrets.get(secretKey);
      hasMissing = ctx.secrets.has("NEWSDIFY_SECRET_DOES_NOT_EXIST");
      missingValue = ctx.secrets.get("NEWSDIFY_SECRET_DOES_NOT_EXIST");
    }
  };

  const secrets = new Map([[secretKey, "s3cr3t-value"]]);
  const runtime = createWebsiteRuntime({
    extraModules: [mod],
    secrets,
    siteConfig: { modules: { "secrets-mod": { enabled: true } } }
  });
  await runtime.listen(0, "127.0.0.1");
  try {
    assert.equal(hasSecret, true);
    assert.equal(secretValue, "s3cr3t-value");
    assert.equal(hasMissing, false);
    assert.equal(missingValue, undefined);
    assert.equal(process.env[secretKey], undefined);
  } finally {
    await runtime.close();
  }
});

test("ctx.onClose runs handlers sequentially before db.close() with error isolation", async () => {
  const order: string[] = [];

  const modA: CoreModuleDefinition = {
    id: "close-a",
    name: "Close A",
    description: "Registers failing onClose",
    version: "1.0.0",
    setup(ctx) {
      ctx.onClose(async () => {
        order.push("a:start");
        throw new Error("close boom");
      });
    }
  };

  const modB: CoreModuleDefinition = {
    id: "close-b",
    name: "Close B",
    description: "Registers healthy onClose",
    version: "1.0.0",
    setup(ctx) {
      ctx.onClose(() => {
        order.push("b:done");
      });
    }
  };

  const fakeDb = {
    db: undefined as unknown,
    ping: async () => {},
    close: async () => {
      order.push("db:close");
    }
  };

  const runtime = createWebsiteRuntime({
    extraModules: [modA, modB],
    db: fakeDb as Parameters<typeof createWebsiteRuntime>[0] extends { db?: infer D } ? D : never,
    siteConfig: {
      modules: {
        "close-a": { enabled: true },
        "close-b": { enabled: true }
      }
    }
  });
  await runtime.listen(0, "127.0.0.1");
  await runtime.close();

  assert.deepEqual(order, ["a:start", "b:done", "db:close"]);
  const closeErrors = runtime.moduleErrors.filter((e) => e.phase === "close");
  assert.equal(closeErrors.length, 1);
  assert.equal(closeErrors[0].moduleId, "close-a");
  assert.match(closeErrors[0].error, /close boom/);

  // Repeated close() is idempotent
  await runtime.close();
  assert.deepEqual(order, ["a:start", "b:done", "db:close"]);
});

test("ModuleRouteError carries typed HTTP status and optional code", () => {
  const err400 = new ModuleRouteError(400, "Invalid input", "INVALID_INPUT");
  assert.equal(err400.status, 400);
  assert.equal(err400.message, "Invalid input");
  assert.equal(err400.code, "INVALID_INPUT");
  assert.equal(err400.name, "ModuleRouteError");

  const err409 = new ModuleRouteError(409, "Conflict");
  assert.equal(err409.status, 409);
  assert.equal(err409.code, undefined);
});
