import assert from "node:assert/strict";
import test from "node:test";
import type { WorkflowAuditLogDto } from "../src/dto/workflow.dto.js";
import type {
  CoreModuleContext,
  ModuleAdminRouteHandler,
  ModuleAdminRouteOptions
} from "../src/interfaces/module.js";
import { ModuleRouteError } from "../src/interfaces/module.js";
import {
  type WorkflowAuditStore,
  type WorkflowAuditUserSummary,
  recordWorkflowAuditEvent,
  registerWorkflowAuditRoutes,
  workflowModule
} from "../src/modules/workflow/index.js";

const CONTENT_ID = "01950000-0000-7000-8000-000000000001";
const OTHER_CONTENT_ID = "01950000-0000-7000-8000-000000000002";
const AUTHOR_ID = "01950000-0000-7000-8000-000000000010";
const EDITOR_ID = "01950000-0000-7000-8000-000000000020";
const ADMIN_ID = "01950000-0000-7000-8000-000000000030";

function createMockContext() {
  const adminRoutes = new Map<
    string,
    { handler: ModuleAdminRouteHandler; options?: ModuleAdminRouteOptions }
  >();

  const ctx: CoreModuleContext = {
    moduleId: "workflow",
    siteConfig: { name: "Test", url: "https://example.com", port: 3000 } as CoreModuleContext["siteConfig"],
    moduleConfig: {},
    isEnabled: () => true,
    secrets: { get: () => undefined, has: () => false },
    onClose: () => {},
    authorizeContentStatusChange: () => {},
    events: { on: () => {} },
    filters: { add: () => {} },
    publicRoutes: { get: () => {}, post: () => {}, use: () => {} },
    adminRoutes: {
      get: (path, handler, options) => {
        adminRoutes.set(`GET ${path}`, { handler, options });
      },
      post: (path, handler, options) => {
        adminRoutes.set(`POST ${path}`, { handler, options });
      },
      put: (path, handler, options) => {
        adminRoutes.set(`PUT ${path}`, { handler, options });
      },
      patch: (path, handler, options) => {
        adminRoutes.set(`PATCH ${path}`, { handler, options });
      },
      delete: (path, handler, options) => {
        adminRoutes.set(`DELETE ${path}`, { handler, options });
      }
    },
    publicMiddlewares: { use: () => {} },
    services: { register: () => {}, get: () => undefined as never },
    logger: { info: () => {}, warn: () => {}, error: () => {} }
  };

  return { ctx, adminRoutes };
}

function createFakeAuditStore(seed?: {
  contents?: Record<string, string | null>;
  users?: WorkflowAuditUserSummary[];
}): WorkflowAuditStore {
  const rows: WorkflowAuditLogDto[] = [];
  const contentsMap = new Map(Object.entries(seed?.contents ?? {}));
  const usersList = seed?.users ?? [];
  let seq = 0;

  return {
    async append(input) {
      seq += 1;
      const entry: WorkflowAuditLogDto = {
        id: `01950000-0000-7000-8000-${String(seq).padStart(12, "0")}`,
        contentId: input.contentId,
        actorId: input.actorId ?? null,
        actorType: input.actorType,
        action: input.action,
        fromStatus: input.fromStatus ?? null,
        toStatus: input.toStatus ?? null,
        metadata: input.metadata ?? {},
        createdAt: new Date(Date.UTC(2027, 0, 1, 12, 0, seq)).toISOString()
      };
      rows.push(entry);
      return entry;
    },
    async listByContentId(contentId, options) {
      return rows
        .filter((row) => row.contentId === contentId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(options.offset, options.offset + options.limit);
    },
    async getContentAuthor(contentId) {
      if (!contentsMap.has(contentId)) {
        return null;
      }
      return { id: contentId, authorId: contentsMap.get(contentId) ?? null };
    },
    async getUsersByIds(ids) {
      return usersList.filter((user) => ids.includes(user.id));
    }
  };
}

test("recordWorkflowAuditEvent normalizes system actorId to null and defaults metadata", async () => {
  const store = createFakeAuditStore();
  const entry = await recordWorkflowAuditEvent(store, {
    contentId: CONTENT_ID,
    actorType: "system",
    actorId: AUTHOR_ID,
    action: "content.auto_published",
    fromStatus: "scheduled",
    toStatus: "published"
  });

  assert.equal(entry.actorType, "system");
  assert.equal(entry.actorId, null);
  assert.equal(entry.action, "content.auto_published");
  assert.equal(entry.fromStatus, "scheduled");
  assert.equal(entry.toStatus, "published");
  assert.deepEqual(entry.metadata, {});
});

test("workflowModule registers read-only audit route and no mutation routes", () => {
  const { ctx, adminRoutes } = createMockContext();
  workflowModule.setup(ctx);

  const getRoute = adminRoutes.get("GET /content/:contentId/audit");
  assert.ok(getRoute, "GET /content/:contentId/audit should be registered");
  assert.deepEqual(getRoute.options?.allowedRoles, ["admin", "editor", "author"]);

  assert.equal(adminRoutes.has("POST /content/:contentId/audit"), false);
  assert.equal(adminRoutes.has("PUT /content/:contentId/audit"), false);
  assert.equal(adminRoutes.has("PATCH /content/:contentId/audit"), false);
  assert.equal(adminRoutes.has("DELETE /content/:contentId/audit"), false);
});

test("GET /content/:contentId/audit returns paginated DESC entries with hydrated user and system actors", async () => {
  const store = createFakeAuditStore({
    contents: { [CONTENT_ID]: AUTHOR_ID },
    users: [
      { id: AUTHOR_ID, name: "Alice Author", email: "alice@example.com" },
      { id: EDITOR_ID, name: "Ed Editor", email: "ed@example.com" }
    ]
  });

  await recordWorkflowAuditEvent(store, {
    contentId: CONTENT_ID,
    actorType: "user",
    actorId: AUTHOR_ID,
    action: "content.submitted",
    fromStatus: "draft",
    toStatus: "in_review"
  });
  await recordWorkflowAuditEvent(store, {
    contentId: CONTENT_ID,
    actorType: "user",
    actorId: EDITOR_ID,
    action: "content.approved",
    fromStatus: "in_review",
    toStatus: "approved"
  });
  await recordWorkflowAuditEvent(store, {
    contentId: CONTENT_ID,
    actorType: "system",
    action: "content.auto_published",
    fromStatus: "scheduled",
    toStatus: "published"
  });

  const { ctx, adminRoutes } = createMockContext();
  registerWorkflowAuditRoutes(ctx, store);
  const route = adminRoutes.get("GET /content/:contentId/audit")!;

  const page1 = (await route.handler({
    params: { contentId: CONTENT_ID },
    query: { limit: "2", offset: "0" },
    body: undefined,
    headers: {},
    user: { id: EDITOR_ID, role: "editor" }
  })) as { items: Array<{ action: string; actor: { id: string | null; type: string; name: string | null; email: string | null } }>; limit: number; offset: number };

  assert.equal(page1.limit, 2);
  assert.equal(page1.offset, 0);
  assert.equal(page1.items.length, 2);
  assert.equal(page1.items[0].action, "content.auto_published");
  assert.deepEqual(page1.items[0].actor, {
    id: null,
    type: "system",
    name: "System",
    email: null
  });
  assert.equal(page1.items[1].action, "content.approved");
  assert.deepEqual(page1.items[1].actor, {
    id: EDITOR_ID,
    type: "user",
    name: "Ed Editor",
    email: "ed@example.com"
  });

  const page2 = (await route.handler({
    params: { contentId: CONTENT_ID },
    query: { limit: "2", offset: "2" },
    body: undefined,
    headers: {},
    user: { id: ADMIN_ID, role: "admin" }
  })) as { items: Array<{ action: string; actor: { id: string | null; type: string; name: string | null; email: string | null } }> };

  assert.equal(page2.items.length, 1);
  assert.equal(page2.items[0].action, "content.submitted");
  assert.deepEqual(page2.items[0].actor, {
    id: AUTHOR_ID,
    type: "user",
    name: "Alice Author",
    email: "alice@example.com"
  });
});

test("GET /content/:contentId/audit enforces own-scoped RBAC for authors", async () => {
  const store = createFakeAuditStore({
    contents: {
      [CONTENT_ID]: AUTHOR_ID,
      [OTHER_CONTENT_ID]: EDITOR_ID
    }
  });

  const { ctx, adminRoutes } = createMockContext();
  registerWorkflowAuditRoutes(ctx, store);
  const route = adminRoutes.get("GET /content/:contentId/audit")!;

  const ownResult = (await route.handler({
    params: { contentId: CONTENT_ID },
    query: {},
    body: undefined,
    headers: {},
    user: { id: AUTHOR_ID, role: "author" }
  })) as { items: unknown[] };
  assert.deepEqual(ownResult.items, []);

  await assert.rejects(
    async () =>
      route.handler({
        params: { contentId: OTHER_CONTENT_ID },
        query: {},
        body: undefined,
        headers: {},
        user: { id: AUTHOR_ID, role: "author" }
      }),
    (error: unknown) => {
      assert.ok(error instanceof ModuleRouteError);
      assert.equal(error.status, 403);
      return true;
    }
  );
});
