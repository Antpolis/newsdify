import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WorkflowRunDto, WorkflowRunStepDto } from "../src/dto/workflow-engine.dto.js";
import type {
  CoreModuleContext,
  ModuleRouteHandler,
  ModuleRouteOptions
} from "../src/interfaces/index.js";
import { ModuleRouteError } from "../src/interfaces/index.js";
import {
  registerWorkflowRunRoutes,
  type WorkflowRunInspectionRepo,
  type WorkflowRunStepInspectionRepo
} from "../src/modules/workflow/engine/run-routes.js";

interface RegisteredRoute {
  method: "GET" | "POST" | "PUT" | "DELETE";
  path: string;
  handler: ModuleRouteHandler;
  options?: ModuleRouteOptions;
}

function makeGraph(allowedRoles?: string[]) {
  return {
    entryNodeId: "triage-1",
    nodes: [
      {
        id: "triage-1",
        type: "triage",
        position: { x: 0, y: 0 },
        config: allowedRoles ? { allowedRoles } : {}
      },
      {
        id: "create-1",
        type: "create_article",
        position: { x: 200, y: 0 },
        config: {}
      }
    ],
    edges: [{ id: "e1", source: "triage-1", target: "create-1" }]
  };
}

function createHarness() {
  const routes: RegisteredRoute[] = [];
  const runs = new Map<string, WorkflowRunDto>();
  const steps = new Map<string, WorkflowRunStepDto>();
  const resumedRunIds: string[] = [];
  let seq = 0;

  const runRepo: WorkflowRunInspectionRepo = {
    async getById(id) {
      return runs.get(id) ?? null;
    },
    async list(options = {}) {
      const limit = options.limit ?? 50;
      const offset = options.offset ?? 0;
      const filtered = Array.from(runs.values()).filter((run) => {
        if (options.status !== undefined && run.status !== options.status) return false;
        if (options.definitionId !== undefined && run.definitionId !== options.definitionId) {
          return false;
        }
        if (options.assignedTo !== undefined && run.assignedTo !== options.assignedTo) {
          return false;
        }
        return true;
      });
      return {
        items: filtered.slice(offset, offset + limit),
        total: filtered.length,
        limit,
        offset
      };
    },
    async updateState(id, input) {
      const existing = runs.get(id);
      if (!existing) return null;
      const updated: WorkflowRunDto = {
        ...existing,
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.currentNodeId !== undefined ? { currentNodeId: input.currentNodeId } : {}),
        ...(input.context !== undefined ? { context: structuredClone(input.context) } : {}),
        ...(input.stepCount !== undefined ? { stepCount: input.stepCount } : {}),
        ...(input.contentId !== undefined ? { contentId: input.contentId } : {}),
        ...(input.assignedTo !== undefined ? { assignedTo: input.assignedTo } : {}),
        ...(input.lastError !== undefined ? { lastError: input.lastError } : {}),
        ...(input.completedAt !== undefined
          ? { completedAt: input.completedAt ? input.completedAt.toISOString() : null }
          : {}),
        updatedAt: new Date().toISOString()
      };
      runs.set(id, updated);
      return updated;
    }
  };

  const stepRepo: WorkflowRunStepInspectionRepo = {
    async create(input) {
      seq += 1;
      const dto: WorkflowRunStepDto = {
        id: `step-${seq}`,
        runId: input.runId,
        nodeId: input.nodeId,
        nodeType: input.nodeType,
        status: input.status ?? "running",
        input: structuredClone(input.input ?? {}),
        output: structuredClone(input.output ?? {}),
        error: input.error ?? null,
        actorId: input.actorId ?? null,
        startedAt: (input.startedAt ?? new Date()).toISOString(),
        completedAt: null
      };
      steps.set(dto.id, dto);
      return dto;
    },
    async completeStep(id, output, completedAt = new Date()) {
      const existing = steps.get(id);
      if (!existing) return null;
      const updated: WorkflowRunStepDto = {
        ...existing,
        status: "completed",
        output: structuredClone(output),
        error: null,
        completedAt: completedAt.toISOString()
      };
      steps.set(id, updated);
      return updated;
    },
    async failStep(id, error, output = {}, completedAt = new Date()) {
      const existing = steps.get(id);
      if (!existing) return null;
      const updated: WorkflowRunStepDto = {
        ...existing,
        status: "failed",
        error,
        output: structuredClone(output),
        completedAt: completedAt.toISOString()
      };
      steps.set(id, updated);
      return updated;
    },
    async listByRunId(runId) {
      return Array.from(steps.values())
        .filter((step) => step.runId === runId)
        .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
    }
  };

  const register =
    (method: RegisteredRoute["method"]) =>
    (path: string, handler: ModuleRouteHandler, options?: ModuleRouteOptions) => {
      routes.push({ method, path, handler, options });
    };

  const ctx = {
    moduleId: "workflow",
    db: null,
    isEnabled: () => true,
    secrets: { get: () => undefined },
    adminRoutes: {
      get: register("GET"),
      post: register("POST"),
      put: register("PUT"),
      delete: register("DELETE")
    }
  } as unknown as CoreModuleContext;

  registerWorkflowRunRoutes(ctx, {
    runRepo,
    stepRepo,
    resumeRun: async (runId) => {
      resumedRunIds.push(runId);
    }
  });

  function seedRun(overrides: Partial<WorkflowRunDto> & { id: string }): WorkflowRunDto {
    const now = new Date().toISOString();
    const run: WorkflowRunDto = {
      definitionId: "def-1",
      definitionVersion: 1,
      graphSnapshot: makeGraph(),
      triggerSource: "imap",
      dedupeKey: null,
      status: "waiting_triage",
      currentNodeId: "triage-1",
      context: {},
      contentId: null,
      assignedTo: null,
      stepCount: 1,
      lastError: null,
      createdAt: now,
      updatedAt: now,
      completedAt: null,
      ...overrides
    };
    runs.set(run.id, run);
    return run;
  }

  async function call(
    method: RegisteredRoute["method"],
    path: string,
    options: {
      role?: string;
      userId?: string;
      params?: Record<string, string>;
      query?: Record<string, unknown>;
      body?: unknown;
    } = {}
  ) {
    const route = routes.find((r) => r.method === method && r.path === path);
    assert.ok(route, `Expected route ${method} ${path} to be registered`);
    return route.handler({
      params: options.params ?? {},
      query: options.query ?? {},
      body: options.body ?? {},
      user: {
        id: options.userId ?? "user-1",
        role: options.role ?? "admin",
        email: "user@example.com"
      }
    } as never);
  }

  return { routes, runs, steps, resumedRunIds, seedRun, call, stepRepo };
}

describe("workflow run & triage routes", () => {
  it("filters GET /triage by per-node allowedRoles (default admin/editor, optional author)", async () => {
    const h = createHarness();
    h.seedRun({ id: "run-default", graphSnapshot: makeGraph() });
    h.seedRun({ id: "run-author", graphSnapshot: makeGraph(["admin", "editor", "author"]) });
    h.seedRun({ id: "run-completed", status: "completed", graphSnapshot: makeGraph(["author"]) });

    const editorRes = (await h.call("GET", "/triage", { role: "editor" })) as {
      items: WorkflowRunDto[];
      total: number;
    };
    assert.equal(editorRes.total, 2);
    assert.deepEqual(
      editorRes.items.map((r) => r.id).sort(),
      ["run-author", "run-default"]
    );

    const authorRes = (await h.call("GET", "/triage", { role: "author", userId: "author-1" })) as {
      items: WorkflowRunDto[];
      total: number;
    };
    assert.equal(authorRes.total, 1);
    assert.equal(authorRes.items[0].id, "run-author");
  });

  it("supports claim, assign, approve (with async resume), and discard on POST /runs/:id/triage", async () => {
    const h = createHarness();
    h.seedRun({ id: "run-1", graphSnapshot: makeGraph(["admin", "editor", "author"]) });

    // Author self-claim allowed when configured
    const claimed = (await h.call("POST", "/runs/:id/triage", {
      role: "author",
      userId: "author-1",
      params: { id: "run-1" },
      body: { action: "claim" }
    })) as WorkflowRunDto;
    assert.equal(claimed.assignedTo, "author-1");

    // Assign
    const assigned = (await h.call("POST", "/runs/:id/triage", {
      role: "editor",
      userId: "editor-1",
      params: { id: "run-1" },
      body: { action: "assign", assignedTo: "writer-2" }
    })) as WorkflowRunDto;
    assert.equal(assigned.assignedTo, "writer-2");

    // Approve advances to pending and triggers async resume
    const approved = (await h.call("POST", "/runs/:id/triage", {
      role: "editor",
      userId: "editor-1",
      params: { id: "run-1" },
      body: { action: "approve", title: "Final Headline", notes: "Looks good" }
    })) as WorkflowRunDto;
    assert.equal(approved.status, "pending");
    assert.equal(approved.currentNodeId, "create-1");

    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(h.resumedRunIds, ["run-1"]);

    // Non-waiting_triage returns 409
    await assert.rejects(
      () =>
        h.call("POST", "/runs/:id/triage", {
          role: "admin",
          params: { id: "run-1" },
          body: { action: "discard" }
        }),
      (err: unknown) => err instanceof ModuleRouteError && err.status === 409
    );

    // Discard works on waiting_triage
    h.seedRun({ id: "run-2", graphSnapshot: makeGraph() });
    const discarded = (await h.call("POST", "/runs/:id/triage", {
      role: "admin",
      params: { id: "run-2" },
      body: { action: "discard", notes: "Out of scope" }
    })) as WorkflowRunDto;
    assert.equal(discarded.status, "discarded");
  });

  it("returns 403 on POST /runs/:id/triage when role is not allowed for the node", async () => {
    const h = createHarness();
    h.seedRun({ id: "run-restricted", graphSnapshot: makeGraph(["admin", "editor"]) });

    await assert.rejects(
      () =>
        h.call("POST", "/runs/:id/triage", {
          role: "author",
          userId: "author-1",
          params: { id: "run-restricted" },
          body: { action: "claim" }
        }),
      (err: unknown) => err instanceof ModuleRouteError && err.status === 403
    );
  });

  it("scopes GET /runs and GET /runs/:id for author and returns chronological steps", async () => {
    const h = createHarness();
    h.seedRun({
      id: "run-assigned",
      status: "completed",
      assignedTo: "author-1",
      graphSnapshot: makeGraph(["admin", "editor"])
    });
    h.seedRun({
      id: "run-triage-ok",
      status: "waiting_triage",
      graphSnapshot: makeGraph(["admin", "editor", "author"])
    });
    h.seedRun({
      id: "run-other",
      status: "completed",
      assignedTo: "editor-1",
      graphSnapshot: makeGraph(["admin", "editor"])
    });

    await h.stepRepo.create({
      runId: "run-assigned",
      nodeId: "create-1",
      nodeType: "create_article",
      startedAt: new Date("2027-01-01T12:00:00Z")
    });
    await h.stepRepo.create({
      runId: "run-assigned",
      nodeId: "triage-1",
      nodeType: "triage",
      startedAt: new Date("2027-01-01T11:00:00Z")
    });

    const authorList = (await h.call("GET", "/runs", {
      role: "author",
      userId: "author-1"
    })) as { items: WorkflowRunDto[]; total: number };
    assert.equal(authorList.total, 2);
    assert.deepEqual(
      authorList.items.map((r) => r.id).sort(),
      ["run-assigned", "run-triage-ok"]
    );

    // Author gets chronological steps for assigned run
    const detail = (await h.call("GET", "/runs/:id", {
      role: "author",
      userId: "author-1",
      params: { id: "run-assigned" }
    })) as WorkflowRunDto & { steps: WorkflowRunStepDto[] };
    assert.equal(detail.steps.length, 2);
    assert.equal(detail.steps[0].nodeId, "triage-1");
    assert.equal(detail.steps[1].nodeId, "create-1");

    // Author gets 403 for unrelated run
    await assert.rejects(
      () =>
        h.call("GET", "/runs/:id", {
          role: "author",
          userId: "author-1",
          params: { id: "run-other" }
        }),
      (err: unknown) => err instanceof ModuleRouteError && err.status === 403
    );
  });

  it("retries failed runs from currentNodeId and returns 409 for non-failed runs", async () => {
    const h = createHarness();
    h.seedRun({
      id: "run-failed",
      status: "failed",
      currentNodeId: "create-1",
      lastError: "BOOM"
    });
    h.seedRun({ id: "run-ok", status: "completed" });

    const retried = (await h.call("POST", "/runs/:id/retry", {
      role: "editor",
      params: { id: "run-failed" }
    })) as WorkflowRunDto;
    assert.equal(retried.status, "pending");
    assert.equal(retried.currentNodeId, "create-1");
    assert.equal(retried.lastError, null);

    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(h.resumedRunIds, ["run-failed"]);

    await assert.rejects(
      () =>
        h.call("POST", "/runs/:id/retry", {
          role: "admin",
          params: { id: "run-ok" }
        }),
      (err: unknown) => err instanceof ModuleRouteError && err.status === 409
    );
  });
});
