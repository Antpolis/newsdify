import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, unlink, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createWebsiteRuntime } from "../src/runtime.js";
import { ModuleManager, type ModuleSettingsStore } from "../src/modules/module-manager.js";
import { ModulesController } from "../src/controllers/api/ModulesController.js";
import { SESSION_COOKIE_NAME } from "../src/admin/auth.js";
import { ModuleLockedError, type CoreModuleDefinition } from "../src/interfaces/index.js";
import type { NewsdifyDatabase } from "../src/db/client.js";
import type { Request, Response } from "express";
import { createReferenceModule } from "./fixtures/reference-module.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../../..");

function createInMemorySettingsStore(initial: Record<string, unknown> = {}): ModuleSettingsStore {
  let data: Record<string, unknown> = { ...initial };
  return {
    async getByNamespace() {
      return { ...data };
    },
    async upsertNamespace(_ns, next) {
      data = { ...next };
      return { ...data };
    }
  };
}

function createMockDb(userRole: string | null): NewsdifyDatabase {
  const sessionRow = userRole
    ? {
        sessionId: "sess-1",
        userId: "user-1",
        email: `${userRole}@example.com`,
        name: userRole,
        role: userRole
      }
    : undefined;

  return {
    select() {
      return {
        from() {
          return {
            innerJoin() {
              return {
                where() {
                  return {
                    limit: async () => (sessionRow ? [sessionRow] : [])
                  };
                }
              };
            }
          };
        }
      };
    },
    update() {
      return {
        set() {
          return {
            where: async () => undefined
          };
        }
      };
    }
  } as unknown as NewsdifyDatabase;
}

function createMockRes() {
  let statusCode = 200;
  let body: unknown;
  const res = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: unknown) {
      body = payload;
      return res;
    }
  } as unknown as Response;
  return { res, getStatus: () => statusCode, getBody: () => body };
}

function createMockReq(options: {
  method?: string;
  sessionToken?: string;
  csrfValid?: boolean;
  params?: Record<string, string>;
  body?: Record<string, unknown>;
}): Request {
  const cookies: Record<string, string> = {};
  const headers: Record<string, string> = {};
  if (options.sessionToken) cookies[SESSION_COOKIE_NAME] = options.sessionToken;
  if (options.csrfValid) headers["x-requested-with"] = "newsdify-admin";
  return {
    method: options.method ?? "GET",
    cookies,
    headers,
    params: options.params ?? {},
    body: options.body ?? {},
    header(name: string) {
      return headers[name.toLowerCase()];
    }
  } as unknown as Request;
}

test("AC-4: starter site/newsdify.config.json enables seo module by configuration", async () => {
  const raw = await readFile(path.join(repoRoot, "site/newsdify.config.json"), "utf-8");
  const parsed = JSON.parse(raw) as { modules?: Record<string, { enabled?: boolean }> };
  assert.equal(parsed.modules?.seo?.enabled, true);
});

test("AC-3 & AC-5: activation precedence matrix (config > settings > false) and 409 lock enforcement", async () => {
  const { module: refMod, state } = createReferenceModule({ id: "ref-test" });
  assert.equal(state.hasSettingsRepoClass, true);

  const lockedTrue: CoreModuleDefinition = {
    id: "locked-true",
    name: "Locked True",
    description: "Explicitly enabled in config",
    version: "1.0.0",
    setup() {}
  };
  const lockedFalse: CoreModuleDefinition = {
    id: "locked-false",
    name: "Locked False",
    description: "Explicitly disabled in config",
    version: "1.0.0",
    setup() {}
  };
  const delegatedNull: CoreModuleDefinition = {
    id: "delegated-null",
    name: "Delegated Null",
    description: "Null in config delegates to DB settings",
    version: "1.0.0",
    setup() {}
  };

  const store = createInMemorySettingsStore({
    "locked-true": { enabled: false },
    "locked-false": { enabled: true },
    "delegated-null": { enabled: true }
  });

  const manager = new ModuleManager({
    modules: [refMod, lockedTrue, lockedFalse, delegatedNull],
    siteConfig: {
      modules: {
        "locked-true": { enabled: true },
        "locked-false": { enabled: false },
        "delegated-null": { enabled: null }
      }
    },
    settingsRepo: store
  });
  await manager.loadFromDatabase();

  // Explicit config overrides DB
  assert.deepEqual(
    {
      enabled: manager.getModuleState("locked-true")?.enabled,
      source: manager.getModuleState("locked-true")?.source,
      lockedByConfig: manager.getModuleState("locked-true")?.lockedByConfig
    },
    { enabled: true, source: "config", lockedByConfig: true }
  );
  assert.deepEqual(
    {
      enabled: manager.getModuleState("locked-false")?.enabled,
      source: manager.getModuleState("locked-false")?.source,
      lockedByConfig: manager.getModuleState("locked-false")?.lockedByConfig
    },
    { enabled: false, source: "config", lockedByConfig: true }
  );

  // null delegates to DB settings
  assert.deepEqual(
    {
      enabled: manager.getModuleState("delegated-null")?.enabled,
      source: manager.getModuleState("delegated-null")?.source,
      lockedByConfig: manager.getModuleState("delegated-null")?.lockedByConfig
    },
    { enabled: true, source: "settings", lockedByConfig: false }
  );

  // Unset defaults to false
  assert.deepEqual(
    {
      enabled: manager.getModuleState("ref-test")?.enabled,
      source: manager.getModuleState("ref-test")?.source,
      lockedByConfig: manager.getModuleState("ref-test")?.lockedByConfig
    },
    { enabled: false, source: "default", lockedByConfig: false }
  );

  // Direct manager toggle on config-locked module throws ModuleLockedError
  await assert.rejects(() => manager.setModuleEnabled("locked-true", false), ModuleLockedError);

  // ModulesController returns 409 MODULE_LOCKED_BY_CONFIG for locked module
  const controller = new ModulesController();
  controller.setDependencies({ db: createMockDb("admin"), moduleManager: manager });
  const res = createMockRes();
  await controller.updateModule(
    createMockReq({
      method: "PATCH",
      sessionToken: "tok",
      csrfValid: true,
      params: { id: "locked-true" },
      body: { enabled: false }
    }),
    res.res
  );
  assert.equal(res.getStatus(), 409);
  assert.equal((res.getBody() as { code: string }).code, "MODULE_LOCKED_BY_CONFIG");
  assert.equal(manager.isModuleEnabled("locked-true"), true);
});

test("AC-6 & AC-8: live toggle without restart affects public routes, events, and SSR filter hooks", async () => {
  const { module: refMod, state } = createReferenceModule({ id: "ref-test", lang: "es" });
  const runtime = createWebsiteRuntime({
    extraModules: [refMod],
    siteConfig: {
      modules: {
        // undefined delegates to settings/default (false)
        "ref-test": { enabled: undefined }
      }
    }
  });
  runtime.markReady();

  // Inject in-memory settings store so setModuleEnabled persists cleanly without Postgres
  const store = createInMemorySettingsStore();
  (runtime.moduleManager as unknown as { settingsRepo: ModuleSettingsStore }).settingsRepo = store;

  const server = await runtime.listen(0, "127.0.0.1");
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Initially disabled: route returns 404, event skipped, SSR filters skipped
    const rDisabled = await fetch(`${baseUrl}/test-module.txt`);
    assert.equal(rDisabled.status, 404);

    await runtime.emitEvent("ref.ping", { step: "disabled" });
    assert.deepEqual(state.eventsReceived, []);

    const langDisabled = await runtime.applyFilters("public.html.lang", {
      lang: "en",
      ctx: { site: { name: "Site" } }
    });
    assert.equal((langDisabled as { lang: string }).lang, "en");

    // 2. Toggle ON live (no restart)
    await runtime.moduleManager.setModuleEnabled("ref-test", true);

    const rEnabled = await fetch(`${baseUrl}/test-module.txt`);
    assert.equal(rEnabled.status, 200);
    assert.deepEqual(await rEnabled.json(), {
      ok: true,
      moduleId: "ref-test",
      source: "reference-module"
    });

    await runtime.emitEvent("ref.ping", { step: "enabled" });
    assert.equal(state.eventsReceived.length, 1);

    const langEnabled = await runtime.applyFilters("public.html.lang", {
      lang: "en",
      ctx: { site: { name: "Site" } }
    });
    assert.equal((langEnabled as { lang: string }).lang, "es");

    const seoEnabled = await runtime.applyFilters("public.seo.meta", {
      seo: { title: "Home" },
      ctx: { site: { name: "Site" } }
    });
    assert.equal((seoEnabled as { seo: { title: string } }).seo.title, "Home | RefSEO");

    const tagsEnabled = await runtime.applyFilters("public.head.tags", {
      tags: [],
      ctx: { site: { name: "Site" } }
    });
    assert.equal((tagsEnabled as { tags: Array<{ attrs: { name: string } }> }).tags[0].attrs.name, "x-ref-module");

    const jsonLdEnabled = await runtime.applyFilters("public.json_ld", {
      jsonLd: { "@type": "WebSite" },
      ctx: { site: { name: "Site" } }
    });
    assert.equal((jsonLdEnabled as { jsonLd: Record<string, unknown> }).jsonLd["x-ref-module"], "ref-test");

    const ctxEnabled = await runtime.applyFilters("public.context.resolved", {
      site: { name: "Site" }
    });
    assert.equal((ctxEnabled as { site: { name: string } }).site.name, "Site [ref-mod]");

    // 3. Toggle OFF live (no restart)
    await runtime.moduleManager.setModuleEnabled("ref-test", false);

    const rOffAgain = await fetch(`${baseUrl}/test-module.txt`);
    assert.equal(rOffAgain.status, 404);

    const langOffAgain = await runtime.applyFilters("public.html.lang", {
      lang: "en",
      ctx: { site: { name: "Site" } }
    });
    assert.equal((langOffAgain as { lang: string }).lang, "en");
  } finally {
    await runtime.close();
  }
});

test("AC-7: site/public/* static files override dynamic module root routes; reserved prefixes rejected", async () => {
  const publicDir = await mkdtemp(path.join(os.tmpdir(), "newsdify-e2e-pub-"));
  const robotsPath = path.join(publicDir, "robots.txt");
  await writeFile(robotsPath, "User-agent: *\nAllow: /", "utf-8");

  const { module: refMod } = createReferenceModule({ id: "ref-static" });
  const badPrefixMod: CoreModuleDefinition = {
    id: "bad-prefix",
    name: "Bad Prefix",
    description: "Attempts to register reserved prefix",
    version: "1.0.0",
    setup(ctx) {
      ctx.publicRoutes.get("/api/admin/hijack", () => ({ hijacked: true }));
    }
  };

  const runtime = createWebsiteRuntime({
    publicDir,
    extraModules: [refMod, badPrefixMod],
    siteConfig: {
      modules: {
        "ref-static": { enabled: true },
        "bad-prefix": { enabled: true }
      }
    }
  });
  runtime.markReady();

  const server = await runtime.listen(0, "127.0.0.1");
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Reserved prefix error recorded during setup
    assert.ok(runtime.moduleErrors.some((e) => e.moduleId === "bad-prefix" && e.phase === "setup"));

    // Static file takes precedence over dynamic route
    const staticRes = await fetch(`${baseUrl}/robots.txt`);
    assert.equal(staticRes.status, 200);
    assert.match(await staticRes.text(), /User-agent:/);

    // Removing static file allows dynamic module route to serve /robots.txt
    await unlink(robotsPath);
    const dynamicRes = await fetch(`${baseUrl}/robots.txt`);
    assert.equal(dynamicRes.status, 200);
    assert.deepEqual(await dynamicRes.json(), { ok: true, source: "dynamic-robots" });
  } finally {
    await runtime.close();
    await rm(publicDir, { recursive: true, force: true });
  }
});

test("AC-9 & error isolation: moduleAdminRouter enforces CSRF/auth and throwing routes/filters are isolated", async () => {
  const { module: refMod } = createReferenceModule({
    id: "ref-err",
    throwOnFilter: true,
    throwOnEvent: true
  });

  const runtime = createWebsiteRuntime({
    extraModules: [refMod],
    siteConfig: { modules: { "ref-err": { enabled: true } } }
  });
  runtime.markReady();

  const server = await runtime.listen(0, "127.0.0.1");
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // CSRF required on POST sub-route
    const noCsrf = await fetch(`${baseUrl}/api/admin/modules/ref-err/action`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({})
    });
    assert.equal(noCsrf.status, 403);

    // Throwing filter returns original safe value & records error
    const safeLang = await runtime.applyFilters("public.html.lang", {
      lang: "en",
      ctx: { site: { name: "Site" } }
    });
    assert.equal((safeLang as { lang: string }).lang, "en");
    assert.ok(runtime.moduleErrors.some((e) => e.moduleId === "ref-err" && e.phase === "filter"));

    // Throwing event is isolated & records error
    await runtime.emitEvent("ref.ping", { fail: true });
    assert.ok(runtime.moduleErrors.some((e) => e.moduleId === "ref-err" && e.phase === "event"));

    // Throwing route returns 500 JSON & records error while /health stays 200
    const errRoute = await fetch(`${baseUrl}/ref-throw`);
    assert.equal(errRoute.status, 500);
    assert.ok(runtime.moduleErrors.some((e) => e.moduleId === "ref-err" && e.phase === "route"));

    const health = await fetch(`${baseUrl}/health`);
    assert.equal(health.status, 200);
  } finally {
    await runtime.close();
  }
});
