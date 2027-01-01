import assert from "node:assert/strict";
import test from "node:test";
import type {
  ContentStatusAuthorizationGuard,
  CoreModuleContext,
  ModuleAdminRouteHandler,
  ModuleAdminRouteOptions
} from "../src/interfaces/module.js";
import { ModuleRouteError } from "../src/interfaces/module.js";
import { BUILT_IN_MODULES } from "../src/modules/index.js";
import {
  DEFAULT_WORKFLOW_SETTINGS,
  WORKFLOW_EXTRA_CONTENT_STATUSES,
  createWorkflowStatusGuard,
  evaluateWorkflowStatusTransition,
  isWorkflowSmtpConfigured,
  workflowModule
} from "../src/modules/workflow/index.js";
import type { WorkflowSettingsStorage } from "../src/modules/workflow/storage.js";
import type { WorkflowSettings } from "../src/modules/workflow/types.js";
import { ContentServiceError } from "../src/repo/content.repo.js";

function createMockContext(options: {
  enabled: boolean;
  secrets?: Record<string, string>;
  settings?: WorkflowSettings;
}) {
  const filters = new Map<string, Array<(input: unknown) => unknown>>();
  const guards: ContentStatusAuthorizationGuard[] = [];
  const adminRoutes = new Map<
    string,
    { handler: ModuleAdminRouteHandler; options?: ModuleAdminRouteOptions }
  >();
  const logs: Array<{ level: string; message: string; meta?: Record<string, unknown> }> = [];
  const services = new Map<string, unknown>();

  const ctx: CoreModuleContext = {
    moduleId: "workflow",
    siteConfig: {
      name: "Test",
      url: "https://example.com",
      port: 3000
    } as CoreModuleContext["siteConfig"],
    moduleConfig: {},
    isEnabled: () => options.enabled,
    secrets: {
      get: (key) => options.secrets?.[key],
      has: (key) => Boolean(options.secrets?.[key])
    },
    onClose: () => {},
    authorizeContentStatusChange: (guard) => {
      guards.push(guard);
    },
    events: {
      on: () => {}
    },
    filters: {
      add: (name, handler) => {
        const list = filters.get(name) ?? [];
        list.push(handler as (input: unknown) => unknown);
        filters.set(name, list);
      }
    },
    publicRoutes: {
      get: () => {},
      post: () => {},
      use: () => {}
    },
    adminRoutes: {
      get: (path, handler, opts) => {
        adminRoutes.set(`GET ${path}`, { handler, options: opts });
      },
      post: (path, handler, opts) => {
        adminRoutes.set(`POST ${path}`, { handler, options: opts });
      },
      put: (path, handler, opts) => {
        adminRoutes.set(`PUT ${path}`, { handler, options: opts });
      },
      patch: (path, handler, opts) => {
        adminRoutes.set(`PATCH ${path}`, { handler, options: opts });
      },
      delete: (path, handler, opts) => {
        adminRoutes.set(`DELETE ${path}`, { handler, options: opts });
      }
    },
    publicMiddlewares: {
      use: () => {}
    },
    services: {
      register: (key, value) => {
        services.set(key, value);
      },
      get: (key) => services.get(key) as never
    },
    logger: {
      info: (message, meta) => logs.push({ level: "info", message, meta }),
      warn: (message, meta) => logs.push({ level: "warn", message, meta }),
      error: (message, meta) => logs.push({ level: "error", message, meta })
    }
  };

  return { ctx, filters, guards, adminRoutes, logs, services };
}

function createFakeStorage(initial?: WorkflowSettings): WorkflowSettingsStorage {
  let state: WorkflowSettings = structuredClone(initial ?? DEFAULT_WORKFLOW_SETTINGS);
  return {
    getSettings: async () => structuredClone(state),
    saveSettings: async (next: WorkflowSettings) => {
      state = structuredClone(next);
      return structuredClone(state);
    }
  } as unknown as WorkflowSettingsStorage;
}

test("workflowModule is registered in BUILT_IN_MODULES", () => {
  const found = BUILT_IN_MODULES.find((mod) => mod.id === "workflow");
  assert.equal(found, workflowModule);
  assert.equal(found?.id, "workflow");
});

test("content.statuses filter is a no-op when disabled and registers workflow statuses when enabled", () => {
  const disabled = createMockContext({ enabled: false });
  workflowModule.setup(disabled.ctx);
  const disabledFilter = disabled.filters.get("content.statuses")?.[0];
  assert.ok(disabledFilter);
  assert.deepEqual(disabledFilter(["draft", "published"]), ["draft", "published"]);

  const enabled = createMockContext({ enabled: true });
  workflowModule.setup(enabled.ctx);
  const enabledFilter = enabled.filters.get("content.statuses")?.[0];
  assert.ok(enabledFilter);
  const result = enabledFilter(["draft", "published"]) as string[];
  for (const status of WORKFLOW_EXTRA_CONTENT_STATUSES) {
    assert.ok(result.includes(status), `expected status ${status}`);
  }
});

test("evaluateWorkflowStatusTransition enforces role permissions and post-publish edit exception", () => {
  const settings: WorkflowSettings = {
    ...structuredClone(DEFAULT_WORKFLOW_SETTINGS),
    enabledContentTypes: ["article"]
  };

  // Unscoped content type is always allowed
  assert.equal(
    evaluateWorkflowStatusTransition(settings, {
      actor: { id: "u1", role: "author" },
      contentType: "page",
      existingStatus: null,
      nextStatus: "published",
      isCreate: true
    }).allowed,
    true
  );

  // Admin and editor can directly publish and schedule
  for (const role of ["admin", "editor"]) {
    for (const nextStatus of ["published", "scheduled"]) {
      assert.equal(
        evaluateWorkflowStatusTransition(settings, {
          actor: { id: "u1", role },
          contentType: "article",
          existingStatus: "draft",
          nextStatus,
          isCreate: false
        }).allowed,
        true
      );
    }
  }

  // Author can create/save draft and in_review
  for (const nextStatus of ["draft", "in_review"]) {
    assert.equal(
      evaluateWorkflowStatusTransition(settings, {
        actor: { id: "u2", role: "author" },
        contentType: "article",
        existingStatus: null,
        nextStatus,
        isCreate: true
      }).allowed,
      true
    );
  }

  // Author cannot create or transition non-published article to published/scheduled
  for (const nextStatus of ["published", "scheduled"]) {
    assert.equal(
      evaluateWorkflowStatusTransition(settings, {
        actor: { id: "u2", role: "author" },
        contentType: "article",
        existingStatus: null,
        nextStatus,
        isCreate: true
      }).allowed,
      false
    );
    assert.equal(
      evaluateWorkflowStatusTransition(settings, {
        actor: { id: "u2", role: "author" },
        contentType: "article",
        existingStatus: "draft",
        nextStatus,
        isCreate: false
      }).allowed,
      false
    );
  }

  // Post-publish edit exception: author can keep published or demote to draft
  assert.equal(
    evaluateWorkflowStatusTransition(settings, {
      actor: { id: "u2", role: "author" },
      contentType: "article",
      existingStatus: "published",
      nextStatus: "published",
      isCreate: false
    }).allowed,
    true
  );
  assert.equal(
    evaluateWorkflowStatusTransition(settings, {
      actor: { id: "u2", role: "author" },
      contentType: "article",
      existingStatus: "published",
      nextStatus: "draft",
      isCreate: false
    }).allowed,
    true
  );

  // Author still cannot move published article to scheduled
  assert.equal(
    evaluateWorkflowStatusTransition(settings, {
      actor: { id: "u2", role: "author" },
      contentType: "article",
      existingStatus: "published",
      nextStatus: "scheduled",
      isCreate: false
    }).allowed,
    false
  );
});

test("createWorkflowStatusGuard logs workflow.status_denied and throws ContentServiceError(403)", async () => {
  const storage = createFakeStorage({
    ...structuredClone(DEFAULT_WORKFLOW_SETTINGS),
    enabledContentTypes: ["article"]
  });

  // Disabled module is a no-op
  const disabled = createMockContext({ enabled: false });
  const disabledGuard = createWorkflowStatusGuard(disabled.ctx, storage);
  await disabledGuard({
    actor: { id: "author-1", role: "author" },
    contentType: "article",
    existingStatus: "draft",
    nextStatus: "published",
    isCreate: false
  });
  assert.equal(disabled.logs.length, 0);

  // Enabled module throws 403 STATUS_TRANSITION_FORBIDDEN and logs
  const enabled = createMockContext({ enabled: true });
  const enabledGuard = createWorkflowStatusGuard(enabled.ctx, storage);
  await assert.rejects(
    () =>
      enabledGuard({
        actor: { id: "author-1", role: "author" },
        contentType: "article",
        existingStatus: "draft",
        nextStatus: "published",
        isCreate: false
      }),
    (err: unknown) => {
      assert.ok(err instanceof ContentServiceError);
      assert.equal(err.status, 403);
      assert.equal(err.code, "STATUS_TRANSITION_FORBIDDEN");
      return true;
    }
  );
  assert.equal(enabled.logs.length, 1);
  assert.equal(enabled.logs[0]?.level, "warn");
  assert.equal(enabled.logs[0]?.message, "workflow.status_denied");
});

test("workflow admin settings routes configure roles and derive smtpConfigured without secrets", async () => {
  const mock = createMockContext({
    enabled: true,
    secrets: {
      NEWSDIFY_SECRET_SMTP_HOST: "smtp.example.com",
      NEWSDIFY_SECRET_SMTP_PASS: "super-secret"
    }
  });
  workflowModule.setup(mock.ctx);

  const getRoute = mock.adminRoutes.get("GET /settings");
  const putRoute = mock.adminRoutes.get("PUT /settings");
  assert.ok(getRoute);
  assert.ok(putRoute);
  assert.deepEqual(getRoute.options?.allowedRoles, ["admin", "editor", "author"]);
  assert.deepEqual(putRoute.options?.allowedRoles, ["admin"]);

  const settings = structuredClone(DEFAULT_WORKFLOW_SETTINGS);
  assert.equal(isWorkflowSmtpConfigured(mock.ctx, settings), false);
  settings.smtp.fromEmail = "editorial@example.com";
  assert.equal(isWorkflowSmtpConfigured(mock.ctx, settings), true);

  // Without storage, PUT returns 503 ModuleRouteError
  await assert.rejects(
    () =>
      putRoute.handler({
        user: { id: "admin-1", role: "admin" },
        body: {}
      } as never),
    (err: unknown) => err instanceof ModuleRouteError && err.status === 503
  );
});
