import test from "node:test";
import assert from "node:assert/strict";
import type { Request, Response } from "express";
import { ModulesController } from "../src/controllers/api/ModulesController.js";
import { ModuleManager, type ModuleSettingsStore } from "../src/modules/module-manager.js";
import { SESSION_COOKIE_NAME } from "../src/admin/auth.js";
import type { CoreModuleDefinition } from "../src/interfaces/index.js";
import type { NewsdifyDatabase } from "../src/db/client.js";

function createMockDb(userRole: string | null) {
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
  return {
    res,
    getStatus: () => statusCode,
    getBody: () => body
  };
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
  if (options.sessionToken) {
    cookies[SESSION_COOKIE_NAME] = options.sessionToken;
  }
  if (options.csrfValid) {
    headers["x-requested-with"] = "newsdify-admin";
  }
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

function createTestModules(): CoreModuleDefinition[] {
  return [
    {
      id: "seo",
      name: "SEO",
      description: "Built-in SEO module",
      version: "1.0.0",
      setup() {}
    },
    {
      id: "multilang",
      name: "Multi-Lang",
      description: "Built-in Multi-Lang module",
      version: "1.0.0",
      setup() {}
    }
  ];
}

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

test("GET /api/admin/modules enforces auth and RBAC (admin/editor allowed, author 403)", async () => {
  const manager = new ModuleManager({
    modules: createTestModules(),
    siteConfig: { modules: { seo: { enabled: true } } },
    settingsRepo: createInMemorySettingsStore()
  });

  const controller = new ModulesController();

  // Unauthenticated -> 401
  controller.setDependencies({ db: createMockDb(null), moduleManager: manager });
  const rUnauth = createMockRes();
  await controller.listModules(createMockReq({}), rUnauth.res);
  assert.equal(rUnauth.getStatus(), 401);

  // Author -> 403
  controller.setDependencies({ db: createMockDb("author"), moduleManager: manager });
  const rAuthor = createMockRes();
  await controller.listModules(createMockReq({ sessionToken: "tok" }), rAuthor.res);
  assert.equal(rAuthor.getStatus(), 403);

  // Editor -> 200
  controller.setDependencies({ db: createMockDb("editor"), moduleManager: manager });
  const rEditor = createMockRes();
  await controller.listModules(createMockReq({ sessionToken: "tok" }), rEditor.res);
  assert.equal(rEditor.getStatus(), 200);
  const editorBody = rEditor.getBody() as { modules: Array<{ id: string; enabled: boolean; lockedByConfig: boolean }> };
  assert.equal(editorBody.modules.length, 2);
  assert.equal(editorBody.modules[0].id, "seo");
  assert.equal(editorBody.modules[0].enabled, true);
  assert.equal(editorBody.modules[0].lockedByConfig, true);
});

test("PATCH /api/admin/modules/:id enforces CSRF, admin role, validation, 404, 409, 503, and 200", async () => {
  const manager = new ModuleManager({
    modules: createTestModules(),
    siteConfig: { modules: { seo: { enabled: true } } },
    settingsRepo: createInMemorySettingsStore()
  });
  const controller = new ModulesController();
  controller.setDependencies({ db: createMockDb("admin"), moduleManager: manager });

  // Missing CSRF -> 403
  const rNoCsrf = createMockRes();
  await controller.updateModule(
    createMockReq({
      method: "PATCH",
      sessionToken: "tok",
      params: { id: "multilang" },
      body: { enabled: true }
    }),
    rNoCsrf.res
  );
  assert.equal(rNoCsrf.getStatus(), 403);

  // Editor role -> 403
  controller.setDependencies({ db: createMockDb("editor"), moduleManager: manager });
  const rEditor = createMockRes();
  await controller.updateModule(
    createMockReq({
      method: "PATCH",
      sessionToken: "tok",
      csrfValid: true,
      params: { id: "multilang" },
      body: { enabled: true }
    }),
    rEditor.res
  );
  assert.equal(rEditor.getStatus(), 403);

  // Admin role for remaining cases
  controller.setDependencies({ db: createMockDb("admin"), moduleManager: manager });

  // Invalid body -> 400
  const rBadBody = createMockRes();
  await controller.updateModule(
    createMockReq({
      method: "PATCH",
      sessionToken: "tok",
      csrfValid: true,
      params: { id: "multilang" },
      body: { enabled: "yes" }
    }),
    rBadBody.res
  );
  assert.equal(rBadBody.getStatus(), 400);

  // Unknown module -> 404
  const rUnknown = createMockRes();
  await controller.updateModule(
    createMockReq({
      method: "PATCH",
      sessionToken: "tok",
      csrfValid: true,
      params: { id: "does-not-exist" },
      body: { enabled: true }
    }),
    rUnknown.res
  );
  assert.equal(rUnknown.getStatus(), 404);

  // Config-locked module -> 409
  const rLocked = createMockRes();
  await controller.updateModule(
    createMockReq({
      method: "PATCH",
      sessionToken: "tok",
      csrfValid: true,
      params: { id: "seo" },
      body: { enabled: false }
    }),
    rLocked.res
  );
  assert.equal(rLocked.getStatus(), 409);
  assert.equal((rLocked.getBody() as { code: string }).code, "MODULE_LOCKED_BY_CONFIG");

  // Unlocked module -> 200
  const rOk = createMockRes();
  await controller.updateModule(
    createMockReq({
      method: "PATCH",
      sessionToken: "tok",
      csrfValid: true,
      params: { id: "multilang" },
      body: { enabled: true }
    }),
    rOk.res
  );
  assert.equal(rOk.getStatus(), 200);
  assert.deepEqual(rOk.getBody(), {
    id: "multilang",
    name: "Multi-Lang",
    description: "Built-in Multi-Lang module",
    version: "1.0.0",
    enabled: true,
    source: "settings",
    lockedByConfig: false
  });
  assert.equal(manager.isModuleEnabled("multilang"), true);

  // Database unavailable -> 503
  const noDbManager = new ModuleManager({
    modules: createTestModules(),
    siteConfig: {}
  });
  controller.setDependencies({ db: createMockDb("admin"), moduleManager: noDbManager });
  const rNoDb = createMockRes();
  await controller.updateModule(
    createMockReq({
      method: "PATCH",
      sessionToken: "tok",
      csrfValid: true,
      params: { id: "multilang" },
      body: { enabled: true }
    }),
    rNoDb.res
  );
  assert.equal(rNoDb.getStatus(), 503);
});
