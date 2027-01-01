import assert from "node:assert/strict";
import test from "node:test";
import { v7 as uuidv7 } from "uuid";
import type { WorkflowApprovalDto, WorkflowAuditLogDto, WorkflowCommentDto } from "../src/dto/workflow.dto.js";
import type {
  CoreModuleContext,
  ModuleAdminRouteHandler,
  ModuleAdminRouteOptions
} from "../src/interfaces/module.js";
import { ModuleRouteError } from "../src/interfaces/module.js";
import {
  DEFAULT_WORKFLOW_SETTINGS,
  registerWorkflowReviewRoutes,
  type WorkflowReviewContentRecord,
  type WorkflowReviewDeps,
  type WorkflowReviewSummary,
  type WorkflowSettings,
  type WorkflowTransitionEvent
} from "../src/modules/workflow/index.js";

function createHarness(options?: { settings?: Partial<WorkflowSettings> }) {
  const routes = new Map<string, { handler: ModuleAdminRouteHandler; options?: ModuleAdminRouteOptions }>();
  const logs: Array<{ level: string; message: string; meta?: Record<string, unknown> }> = [];
  const emittedEvents: WorkflowTransitionEvent[] = [];

  const settings: WorkflowSettings = {
    ...structuredClone(DEFAULT_WORKFLOW_SETTINGS),
    ...options?.settings
  };

  const contentStore = new Map<string, WorkflowReviewContentRecord>();
  const approvalsStore: WorkflowApprovalDto[] = [];
  const commentsStore: WorkflowCommentDto[] = [];
  const auditLogsStore: WorkflowAuditLogDto[] = [];

  const ctx = {
    moduleId: "workflow",
    isEnabled: () => true,
    adminRoutes: {
      get: (path: string, handler: ModuleAdminRouteHandler, opts?: ModuleAdminRouteOptions) => {
        routes.set(`GET ${path}`, { handler, options: opts });
      },
      post: (path: string, handler: ModuleAdminRouteHandler, opts?: ModuleAdminRouteOptions) => {
        routes.set(`POST ${path}`, { handler, options: opts });
      },
      put: (path: string, handler: ModuleAdminRouteHandler, opts?: ModuleAdminRouteOptions) => {
        routes.set(`PUT ${path}`, { handler, options: opts });
      },
      patch: (path: string, handler: ModuleAdminRouteHandler, opts?: ModuleAdminRouteOptions) => {
        routes.set(`PATCH ${path}`, { handler, options: opts });
      },
      delete: (path: string, handler: ModuleAdminRouteHandler, opts?: ModuleAdminRouteOptions) => {
        routes.set(`DELETE ${path}`, { handler, options: opts });
      }
    },
    logger: {
      info: (message: string, meta?: Record<string, unknown>) => logs.push({ level: "info", message, meta }),
      warn: (message: string, meta?: Record<string, unknown>) => logs.push({ level: "warn", message, meta }),
      error: (message: string, meta?: Record<string, unknown>) => logs.push({ level: "error", message, meta })
    }
  } as unknown as CoreModuleContext;

  const deps: WorkflowReviewDeps = {
    getSettings: async () => structuredClone(settings),
    content: {
      async getById(id) {
        const row = contentStore.get(id);
        return row ? { ...row } : null;
      },
      async listQueue(filter) {
        const all = Array.from(contentStore.values()).filter((item) => {
          if (filter.status && item.status !== filter.status) return false;
          if (!filter.status && item.status === "published") return false;
          if (filter.type && item.type !== filter.type) return false;
          if (filter.authorId && item.authorId !== filter.authorId) return false;
          return true;
        });
        const start = (filter.page - 1) * filter.pageSize;
        return {
          items: all.slice(start, start + filter.pageSize).map((item) => ({ ...item })),
          total: all.length
        };
      },
      async updateStatus(id, status, publishedAt) {
        const existing = contentStore.get(id);
        if (!existing) return null;
        const next: WorkflowReviewContentRecord = {
          ...existing,
          status,
          publishedAt:
            publishedAt === undefined
              ? existing.publishedAt
              : publishedAt
                ? publishedAt.toISOString()
                : null,
          updatedAt: new Date().toISOString()
        };
        contentStore.set(id, next);
        return { ...next };
      }
    },
    approvals: {
      async recordVote(input) {
        const existingIndex = approvalsStore.findIndex(
          (a) =>
            a.contentId === input.contentId &&
            a.cycleNumber === input.cycleNumber &&
            a.approverId === input.approverId
        );
        const dto: WorkflowApprovalDto = {
          id: uuidv7(),
          contentId: input.contentId,
          cycleNumber: input.cycleNumber,
          approverId: input.approverId,
          decision: input.decision,
          note: input.note ?? null,
          createdAt: new Date().toISOString()
        };
        if (existingIndex >= 0) {
          approvalsStore[existingIndex] = dto;
        } else {
          approvalsStore.push(dto);
        }
        return dto;
      },
      async listByCycle(contentId, cycleNumber) {
        return approvalsStore.filter((a) => a.contentId === contentId && a.cycleNumber === cycleNumber);
      },
      async getLatestCycleNumber(contentId) {
        let max = 0;
        for (const a of approvalsStore) {
          if (a.contentId === contentId && a.cycleNumber > max) {
            max = a.cycleNumber;
          }
        }
        return max;
      },
      async countApprovedInCycle(contentId, cycleNumber) {
        return approvalsStore.filter(
          (a) => a.contentId === contentId && a.cycleNumber === cycleNumber && a.decision === "approved"
        ).length;
      }
    },
    comments: {
      async create(input) {
        const now = new Date().toISOString();
        const dto: WorkflowCommentDto = {
          id: uuidv7(),
          contentId: input.contentId,
          parentId: input.parentId ?? null,
          authorId: input.authorId ?? null,
          kind: input.kind ?? "comment",
          body: input.body,
          resolvedAt: null,
          resolvedBy: null,
          createdAt: now,
          updatedAt: now
        };
        commentsStore.push(dto);
        return dto;
      }
    },
    auditLogs: {
      async append(input) {
        const dto: WorkflowAuditLogDto = {
          id: uuidv7(),
          contentId: input.contentId,
          actorId: input.actorId ?? null,
          actorType: input.actorType,
          action: input.action,
          fromStatus: input.fromStatus ?? null,
          toStatus: input.toStatus ?? null,
          metadata: input.metadata ?? {},
          createdAt: new Date().toISOString()
        };
        auditLogsStore.push(dto);
        return dto;
      }
    },
    emitTransition: async (event) => {
      emittedEvents.push(event);
    }
  };

  registerWorkflowReviewRoutes(ctx, deps);

  const seedContent = (overrides?: Partial<WorkflowReviewContentRecord>): WorkflowReviewContentRecord => {
    const record: WorkflowReviewContentRecord = {
      id: uuidv7(),
      type: "article",
      slug: `article-${uuidv7().slice(0, 8)}`,
      title: "Sample Article",
      status: "draft",
      authorId: "author-1",
      publishedAt: null,
      updatedAt: new Date().toISOString(),
      ...overrides
    };
    contentStore.set(record.id, record);
    return record;
  };

  const call = async <T = unknown>(
    routeKey: string,
    req: {
      user: { id: string; role: string };
      params?: Record<string, string>;
      query?: Record<string, string>;
      body?: unknown;
    }
  ): Promise<T> => {
    const entry = routes.get(routeKey);
    assert.ok(entry, `Route not registered: ${routeKey}`);
    return (await entry.handler(req as never)) as T;
  };

  return {
    settings,
    contentStore,
    approvalsStore,
    commentsStore,
    auditLogsStore,
    logs,
    emittedEvents,
    seedContent,
    call
  };
}

test("single-approval PR lifecycle transitions draft -> in_review -> changes_requested -> in_review -> approved -> scheduled -> published", async () => {
  const h = createHarness({ settings: { requiredApprovals: 1 } });
  const article = h.seedContent({ authorId: "author-1", status: "draft" });

  // Author submits draft -> in_review
  const submitted = await h.call<WorkflowReviewSummary>("POST /content/:contentId/submit", {
    user: { id: "author-1", role: "author" },
    params: { contentId: article.id }
  });
  assert.equal(submitted.status, "in_review");
  assert.equal(submitted.approvalCount, 0);
  assert.equal(submitted.requiredApprovals, 1);

  // Empty comment on request-changes is rejected with 400
  await assert.rejects(
    () =>
      h.call("POST /content/:contentId/request-changes", {
        user: { id: "editor-1", role: "editor" },
        params: { contentId: article.id },
        body: { comment: "   " }
      }),
    (err: unknown) => err instanceof ModuleRouteError && err.status === 400 && err.code === "COMMENT_REQUIRED"
  );

  // Editor requests changes with comment
  const changed = await h.call<WorkflowReviewSummary & { comment: WorkflowCommentDto }>(
    "POST /content/:contentId/request-changes",
    {
      user: { id: "editor-1", role: "editor" },
      params: { contentId: article.id },
      body: { comment: "Please tighten the intro paragraph." }
    }
  );
  assert.equal(changed.status, "changes_requested");
  assert.equal(changed.comment.kind, "changes_requested");
  assert.equal(changed.comment.body, "Please tighten the intro paragraph.");
  assert.equal(h.commentsStore.length, 1);

  // Author re-submits -> cycle increments to 2
  const resubmitted = await h.call<WorkflowReviewSummary>("POST /content/:contentId/submit", {
    user: { id: "author-1", role: "author" },
    params: { contentId: article.id }
  });
  assert.equal(resubmitted.status, "in_review");

  // Editor approves -> auto-transitions to approved
  const approved = await h.call<WorkflowReviewSummary>("POST /content/:contentId/approve", {
    user: { id: "editor-1", role: "editor" },
    params: { contentId: article.id },
    body: { note: "Looks good now." }
  });
  assert.equal(approved.status, "approved");
  assert.equal(approved.cycleNumber, 2);
  assert.equal(approved.approvalCount, 1);
  assert.deepEqual(approved.allowedActions, ["schedule", "publish"]);

  // Past publishedAt rejected with 400
  await assert.rejects(
    () =>
      h.call("POST /content/:contentId/schedule", {
        user: { id: "editor-1", role: "editor" },
        params: { contentId: article.id },
        body: { publishedAt: "2020-01-01T00:00:00.000Z" }
      }),
    (err: unknown) => err instanceof ModuleRouteError && err.status === 400
  );

  // Editor schedules with future ISO timestamp
  const futureIso = new Date(Date.now() + 86_400_000).toISOString();
  const scheduled = await h.call<WorkflowReviewSummary>("POST /content/:contentId/schedule", {
    user: { id: "editor-1", role: "editor" },
    params: { contentId: article.id },
    body: { publishedAt: futureIso }
  });
  assert.equal(scheduled.status, "scheduled");
  assert.equal(scheduled.publishedAt, futureIso);

  // Editor publishes
  const published = await h.call<WorkflowReviewSummary>("POST /content/:contentId/publish", {
    user: { id: "editor-1", role: "editor" },
    params: { contentId: article.id }
  });
  assert.equal(published.status, "published");
  assert.ok(published.publishedAt);

  // Audit logs and workflow.transition events emitted for every transition
  assert.equal(h.auditLogsStore.length, 6);
  assert.equal(h.emittedEvents.length, 6);
  assert.ok(h.logs.every((l) => l.message === "workflow.transition"));
});

test("multi-approval (requiredApprovals: 2) rejects duplicate vote with 409 and waits for second approver", async () => {
  const h = createHarness({ settings: { requiredApprovals: 2 } });
  const article = h.seedContent({ authorId: "author-1", status: "in_review" });

  // First approver votes -> stays in_review (1/2)
  const first = await h.call<WorkflowReviewSummary>("POST /content/:contentId/approve", {
    user: { id: "editor-1", role: "editor" },
    params: { contentId: article.id }
  });
  assert.equal(first.status, "in_review");
  assert.equal(first.approvalCount, 1);
  assert.equal(first.requiredApprovals, 2);
  assert.ok(!first.allowedActions.includes("approve"));

  // Duplicate vote by same approver -> 409 DUPLICATE_APPROVAL
  await assert.rejects(
    () =>
      h.call("POST /content/:contentId/approve", {
        user: { id: "editor-1", role: "editor" },
        params: { contentId: article.id }
      }),
    (err: unknown) => err instanceof ModuleRouteError && err.status === 409 && err.code === "DUPLICATE_APPROVAL"
  );

  // Second distinct approver votes -> transitions to approved (2/2)
  const second = await h.call<WorkflowReviewSummary>("POST /content/:contentId/approve", {
    user: { id: "admin-1", role: "admin" },
    params: { contentId: article.id }
  });
  assert.equal(second.status, "approved");
  assert.equal(second.approvalCount, 2);
});

test("RBAC enforces own-scoped author access on queue & content and approverRoles on approve/request-changes", async () => {
  const h = createHarness();
  const mine = h.seedContent({ authorId: "author-1", status: "draft" });
  const theirs = h.seedContent({ authorId: "author-2", status: "in_review" });

  // Queue is own-scoped for author
  const queue = await h.call<{ items: Array<{ id: string }>; total: number }>("GET /queue", {
    user: { id: "author-1", role: "author" },
    query: { authorId: "author-2", page: "1", pageSize: "10" }
  });
  assert.equal(queue.total, 1);
  assert.equal(queue.items[0]?.id, mine.id);

  // Author cannot read another author's content
  await assert.rejects(
    () =>
      h.call("GET /content/:contentId", {
        user: { id: "author-1", role: "author" },
        params: { contentId: theirs.id }
      }),
    (err: unknown) => err instanceof ModuleRouteError && err.status === 403
  );

  // Author cannot approve or request-changes
  await assert.rejects(
    () =>
      h.call("POST /content/:contentId/approve", {
        user: { id: "author-1", role: "author" },
        params: { contentId: mine.id }
      }),
    (err: unknown) => err instanceof ModuleRouteError && err.status === 403
  );
  await assert.rejects(
    () =>
      h.call("POST /content/:contentId/request-changes", {
        user: { id: "author-1", role: "author" },
        params: { contentId: mine.id },
        body: { comment: "Nope" }
      }),
    (err: unknown) => err instanceof ModuleRouteError && err.status === 403
  );
});
