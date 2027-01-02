import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CoreModuleContext, ModuleRouteHandler, ModuleRouteOptions } from "../src/interfaces/index.js";
import { ModuleRouteError } from "../src/interfaces/index.js";
import type { WorkflowDefinitionDto, WorkflowRunDto } from "../src/dto/workflow-engine.dto.js";
import {
  registerWorkflowDefinitionRoutes,
  type WorkflowDefinitionRouteRepo,
  type WorkflowRunRouteRepo
} from "../src/modules/workflow/engine/definition-routes.js";
import { WORKFLOW_TEMPLATES } from "../src/modules/workflow/engine/templates.js";

interface RegisteredRoute {
  method: "GET" | "POST" | "PUT" | "DELETE";
  path: string;
  handler: ModuleRouteHandler;
  options?: ModuleRouteOptions;
}

function createHarness(secrets: Record<string, string> = {}) {
  const routes: RegisteredRoute[] = [];
  const definitions = new Map<string, WorkflowDefinitionDto>();
  const runs: WorkflowRunDto[] = [];
  let seq = 0;

  const definitionRepo: WorkflowDefinitionRouteRepo = {
    async create(input) {
      seq += 1;
      const now = new Date().toISOString();
      const dto: WorkflowDefinitionDto = {
        id: `def-${seq}`,
        slug: input.slug,
        name: input.name,
        description: input.description ?? "",
        isTemplate: input.isTemplate ?? false,
        enabled: input.enabled ?? false,
        version: input.version ?? 1,
        graph: structuredClone(input.graph),
        createdBy: input.createdBy ?? null,
        createdAt: now,
        updatedAt: now
      };
      definitions.set(dto.id, dto);
      return dto;
    },
    async getById(id) {
      return definitions.get(id) ?? null;
    },
    async getBySlug(slug) {
      for (const item of definitions.values()) {
        if (item.slug === slug) return item;
      }
      return null;
    },
    async list() {
      return Array.from(definitions.values());
    },
    async updateById(id, input) {
      const existing = definitions.get(id);
      if (!existing) return null;
      const updated: WorkflowDefinitionDto = {
        ...existing,
        ...(input.slug !== undefined ? { slug: input.slug } : {}),
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
        ...(input.isTemplate !== undefined ? { isTemplate: input.isTemplate } : {}),
        ...(input.graph !== undefined ? { graph: structuredClone(input.graph) } : {}),
        version: existing.version + 1,
        updatedAt: new Date().toISOString()
      };
      definitions.set(id, updated);
      return updated;
    },
    async deleteById(id) {
      return definitions.delete(id);
    }
  };

  const runRepo: WorkflowRunRouteRepo = {
    async create(input) {
      seq += 1;
      const now = new Date().toISOString();
      const dto: WorkflowRunDto = {
        id: `run-${seq}`,
        definitionId: input.definitionId,
        definitionVersion: input.definitionVersion,
        graphSnapshot: structuredClone(input.graphSnapshot),
        triggerSource: input.triggerSource,
        dedupeKey: input.dedupeKey ?? null,
        status: input.status ?? "pending",
        currentNodeId: input.currentNodeId ?? null,
        context: structuredClone(input.context ?? {}),
        contentId: input.contentId ?? null,
        assignedTo: input.assignedTo ?? null,
        stepCount: input.stepCount ?? 0,
        lastError: input.lastError ?? null,
        createdAt: now,
        updatedAt: now,
        completedAt: null
      };
      runs.push(dto);
      return dto;
    }
  };

  const ctx = {
    db: null,
    isEnabled: () => true,
    secrets: {
      get: (key: string) => secrets[key],
      has: (key: string) => Boolean(secrets[key])
    },
    adminRoutes: {
      get: (path: string, handler: ModuleRouteHandler, options?: ModuleRouteOptions) => {
        routes.push({ method: "GET", path, handler, options });
      },
      post: (path: string, handler: ModuleRouteHandler, options?: ModuleRouteOptions) => {
        routes.push({ method: "POST", path, handler, options });
      },
      put: (path: string, handler: ModuleRouteHandler, options?: ModuleRouteOptions) => {
        routes.push({ method: "PUT", path, handler, options });
      },
      delete: (path: string, handler: ModuleRouteHandler, options?: ModuleRouteOptions) => {
        routes.push({ method: "DELETE", path, handler, options });
      }
    }
  } as unknown as CoreModuleContext;

  const findRoute = (method: RegisteredRoute["method"], path: string): RegisteredRoute => {
    const found = routes.find((r) => r.method === method && r.path === path);
    assert.ok(found, `Expected route ${method} ${path} to be registered`);
    return found;
  };

  const invoke = async (
    method: RegisteredRoute["method"],
    path: string,
    opts: {
      role?: "admin" | "editor" | "author";
      params?: Record<string, string>;
      body?: unknown;
    } = {}
  ) => {
    const route = findRoute(method, path);
    const role = opts.role ?? "admin";
    if (route.options?.allowedRoles && !route.options.allowedRoles.includes(role)) {
      throw new ModuleRouteError(403, "Forbidden", "FORBIDDEN");
    }
    return route.handler({
      params: opts.params ?? {},
      query: {},
      body: opts.body,
      headers: {},
      user: { id: `user-${role}`, role }
    } as Parameters<ModuleRouteHandler>[0]);
  };

  return { ctx, routes, definitionRepo, runRepo, definitions, runs, findRoute, invoke };
}

describe("workflow definition routes", () => {
  it("registers all 7 endpoints with expected RBAC policies", () => {
    const h = createHarness();
    registerWorkflowDefinitionRoutes(h.ctx, {
      definitionRepo: h.definitionRepo,
      runRepo: h.runRepo
    });

    assert.deepEqual(h.findRoute("GET", "/templates").options?.allowedRoles, ["admin", "editor"]);
    assert.deepEqual(h.findRoute("GET", "/definitions").options?.allowedRoles, ["admin", "editor"]);
    assert.deepEqual(h.findRoute("GET", "/definitions/:id").options?.allowedRoles, ["admin", "editor"]);
    assert.deepEqual(h.findRoute("POST", "/definitions").options?.allowedRoles, ["admin"]);
    assert.deepEqual(h.findRoute("PUT", "/definitions/:id").options?.allowedRoles, ["admin"]);
    assert.deepEqual(h.findRoute("DELETE", "/definitions/:id").options?.allowedRoles, ["admin"]);
    assert.deepEqual(h.findRoute("POST", "/definitions/:id/run").options?.allowedRoles, ["admin", "editor"]);
  });

  it("GET /templates returns the 3 built-in cloneable templates", async () => {
    const h = createHarness();
    registerWorkflowDefinitionRoutes(h.ctx, {
      definitionRepo: h.definitionRepo,
      runRepo: h.runRepo
    });

    const res = (await h.invoke("GET", "/templates", { role: "editor" })) as {
      items: typeof WORKFLOW_TEMPLATES;
    };
    assert.equal(res.items.length, 3);
    assert.equal(res.items[0].id, WORKFLOW_TEMPLATES[0].id);

    await assert.rejects(
      () => h.invoke("GET", "/templates", { role: "author" }),
      (err: unknown) => err instanceof ModuleRouteError && err.status === 403
    );
  });

  it("GET /definitions returns derived imapConfigured/openaiConfigured booleans without secrets", async () => {
    const h = createHarness({
      NEWSDIFY_SECRET_IMAP_HOST: "imap.example.com",
      NEWSDIFY_SECRET_IMAP_USER: "desk@example.com",
      NEWSDIFY_SECRET_IMAP_PASS: "super-secret-imap-pass",
      NEWSDIFY_SECRET_OPENAI_API_KEY: "sk-super-secret-openai-key"
    });
    registerWorkflowDefinitionRoutes(h.ctx, {
      definitionRepo: h.definitionRepo,
      runRepo: h.runRepo
    });

    const res = (await h.invoke("GET", "/definitions", { role: "editor" })) as {
      items: WorkflowDefinitionDto[];
      imapConfigured: boolean;
      openaiConfigured: boolean;
    };
    assert.equal(res.imapConfigured, true);
    assert.equal(res.openaiConfigured, true);
    const serialized = JSON.stringify(res);
    assert.equal(serialized.includes("super-secret-imap-pass"), false);
    assert.equal(serialized.includes("sk-super-secret-openai-key"), false);
  });

  it("POST /definitions clones template, rejects invalid/cyclic DAG (400), and rejects duplicate slug (409)", async () => {
    const h = createHarness();
    registerWorkflowDefinitionRoutes(h.ctx, {
      definitionRepo: h.definitionRepo,
      runRepo: h.runRepo
    });

    const created = (await h.invoke("POST", "/definitions", {
      role: "admin",
      body: {
        slug: "editorial-default",
        name: "Editorial Default",
        templateId: WORKFLOW_TEMPLATES[0].id
      }
    })) as WorkflowDefinitionDto;

    assert.equal(created.slug, "editorial-default");
    assert.equal(created.version, 1);

    await assert.rejects(
      () =>
        h.invoke("POST", "/definitions", {
          role: "admin",
          body: {
            slug: "editorial-default",
            name: "Duplicate",
            templateId: WORKFLOW_TEMPLATES[0].id
          }
        }),
      (err: unknown) => err instanceof ModuleRouteError && err.status === 409
    );

    await assert.rejects(
      () =>
        h.invoke("POST", "/definitions", {
          role: "admin",
          body: {
            slug: "cyclic-graph",
            name: "Cyclic",
            graph: {
              entryNodeId: "a",
              nodes: [
                { id: "a", type: "input", position: { x: 0, y: 0 }, config: {} },
                { id: "b", type: "triage", position: { x: 100, y: 0 }, config: {} }
              ],
              edges: [
                { id: "e1", source: "a", target: "b" },
                { id: "e2", source: "b", target: "a" }
              ]
            }
          }
        }),
      (err: unknown) => err instanceof ModuleRouteError && err.status === 400
    );

    await assert.rejects(
      () =>
        h.invoke("POST", "/definitions", {
          role: "editor",
          body: { slug: "nope", name: "Nope", templateId: WORKFLOW_TEMPLATES[0].id }
        }),
      (err: unknown) => err instanceof ModuleRouteError && err.status === 403
    );
  });

  it("PUT /definitions/:id increments version, DELETE /definitions/:id removes it, and POST /definitions/:id/run creates a manual snapshot run", async () => {
    const h = createHarness();
    registerWorkflowDefinitionRoutes(h.ctx, {
      definitionRepo: h.definitionRepo,
      runRepo: h.runRepo
    });

    const created = (await h.invoke("POST", "/definitions", {
      role: "admin",
      body: {
        slug: "fast-intake",
        name: "Fast Intake",
        templateId: "template-fast-intake"
      }
    })) as WorkflowDefinitionDto;

    const updated = (await h.invoke("PUT", "/definitions/:id", {
      role: "admin",
      params: { id: created.id },
      body: { name: "Fast Intake v2" }
    })) as WorkflowDefinitionDto;
    assert.equal(updated.name, "Fast Intake v2");
    assert.equal(updated.version, 2);

    const run = (await h.invoke("POST", "/definitions/:id/run", {
      role: "editor",
      params: { id: created.id },
      body: {
        subject: "Breaking news tip",
        from: "source@example.com",
        urls: ["https://example.com/story"],
        instructions: "Focus on verified facts"
      }
    })) as WorkflowRunDto;

    assert.equal(run.triggerSource, "manual");
    assert.equal(run.definitionId, created.id);
    assert.equal(run.definitionVersion, 2);
    assert.equal(run.status, "pending");
    assert.deepEqual(run.graphSnapshot, updated.graph);
    assert.equal((run.context.email as { subject?: string }).subject, "Breaking news tip");
    assert.equal(run.context.instructions, "Focus on verified facts");

    const del = (await h.invoke("DELETE", "/definitions/:id", {
      role: "admin",
      params: { id: created.id }
    })) as { deleted: boolean; id: string };
    assert.equal(del.deleted, true);

    await assert.rejects(
      () => h.invoke("GET", "/definitions/:id", { role: "admin", params: { id: created.id } }),
      (err: unknown) => err instanceof ModuleRouteError && err.status === 404
    );
  });
});
