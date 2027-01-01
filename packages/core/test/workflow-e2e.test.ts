import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { v7 as uuidv7 } from "uuid";
import type {
  WorkflowApprovalDto,
  WorkflowAuditLogDto,
  WorkflowCommentDto,
  WorkflowNotificationDto,
  WorkflowReferenceDto
} from "../src/dto/workflow.dto.js";
import type {
  CoreModuleContext,
  ModuleAdminRouteHandler,
  ModuleAdminRouteOptions,
  ModuleAdminRouteRequest
} from "../src/interfaces/module.js";
import { ModuleRouteError } from "../src/interfaces/module.js";
import {
  DEFAULT_WORKFLOW_SETTINGS,
  evaluateWorkflowStatusTransition,
  registerWorkflowAuditRoutes,
  registerWorkflowReviewRoutes,
  type WorkflowReviewContentRecord,
  type WorkflowReviewDeps,
  type WorkflowSettings,
  type WorkflowTransitionEvent
} from "../src/modules/workflow/index.js";
import { registerWorkflowAdminRoutes } from "../src/modules/workflow/admin-routes.js";
import {
  registerWorkflowCollaborationRoutes,
  validateReferenceUrl,
  type WorkflowCollaborationDeps
} from "../src/modules/workflow/collaboration-routes.js";
import {
  runScheduledPublishTick,
  type ScheduledPublishContentRow
} from "../src/modules/workflow/scheduler.js";
import {
  runNotificationOutboxTick,
  WORKFLOW_SMTP_RETRY_DELAYS_MS
} from "../src/modules/workflow/smtp-worker.js";
import type { WorkflowSettingsStorage } from "../src/modules/workflow/storage.js";
import type { WorkflowNotificationOutboxRepository } from "../src/repo/workflow-notification-outbox.repo.js";

/**
 * Integrated E2E QA suite for SPEC-012 Editorial Workflow Module (AC-01 through AC-08).
 *
 * Uses in-memory stores and mocked SMTP transport so all scenarios run deterministically
 * via `pnpm test` with zero external network or database dependencies.
 */

interface RouteEntry {
  handler: ModuleAdminRouteHandler;
  options?: ModuleAdminRouteOptions;
}

function createE2EHarness(options?: {
  enabled?: boolean;
  settings?: Partial<WorkflowSettings>;
  secrets?: Record<string, string>;
}) {
  const enabled = options?.enabled ?? true;
  const routes = new Map<string, RouteEntry>();
  const logs: Array<{ level: string; message: string; meta?: Record<string, unknown> }> = [];
  const emittedEvents: Array<{ name: string; payload: Record<string, unknown> }> = [];
  const transitionEvents: WorkflowTransitionEvent[] = [];

  const settings: WorkflowSettings = {
    ...structuredClone(DEFAULT_WORKFLOW_SETTINGS),
    ...options?.settings
  };

  const contentStore = new Map<string, WorkflowReviewContentRecord>();
  const approvalsStore: WorkflowApprovalDto[] = [];
  const commentsStore: WorkflowCommentDto[] = [];
  const referencesStore: WorkflowReferenceDto[] = [];
  const auditLogsStore: WorkflowAuditLogDto[] = [];
  const outboxStore: WorkflowNotificationDto[] = [];
  const mediaStore = new Map<string, Record<string, unknown>>([
    ["media-1", { id: "media-1", path: "/uploads/hero.png", alt: "Hero image", mimeType: "image/png" }]
  ]);
  const usersStore = new Map<string, { id: string; name: string; email: string; role: string }>([
    ["admin-1", { id: "admin-1", name: "Ada Admin", email: "admin@example.com", role: "admin" }],
    ["editor-1", { id: "editor-1", name: "Ed Editor", email: "editor1@example.com", role: "editor" }],
    ["editor-2", { id: "editor-2", name: "Eve Editor", email: "editor2@example.com", role: "editor" }],
    ["author-1", { id: "author-1", name: "Alice Author", email: "author@example.com", role: "author" }]
  ]);

  const ctx = {
    moduleId: "workflow",
    siteConfig: {
      name: "Newsdify E2E",
      url: "https://example.com",
      port: 3000
    } as CoreModuleContext["siteConfig"],
    moduleConfig: {},
    isEnabled: () => enabled,
    secrets: {
      get: (key: string) => options?.secrets?.[key],
      has: (key: string) => Boolean(options?.secrets?.[key])
    },
    onClose: () => {},
    authorizeContentStatusChange: () => {},
    events: {
      on: () => () => undefined,
      emit: async (name: string, payload: unknown) => {
        emittedEvents.push({ name, payload: (payload ?? {}) as Record<string, unknown> });
      }
    },
    filters: { add: () => {} },
    publicRoutes: { get: () => {}, post: () => {}, use: () => {} },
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
    publicMiddlewares: { use: () => {} },
    services: {
      register: () => {},
      get: () => undefined as never
    },
    logger: {
      info: (message: string, meta?: Record<string, unknown>) => logs.push({ level: "info", message, meta }),
      warn: (message: string, meta?: Record<string, unknown>) => logs.push({ level: "warn", message, meta }),
      error: (message: string, meta?: Record<string, unknown>) => logs.push({ level: "error", message, meta })
    }
  } as unknown as CoreModuleContext;

  const auditStore = {
    async append(input: {
      contentId: string;
      actorType: "user" | "system";
      actorId: string | null;
      action: string;
      fromStatus: string | null;
      toStatus: string | null;
      metadata?: Record<string, unknown>;
    }): Promise<WorkflowAuditLogDto> {
      const dto: WorkflowAuditLogDto = {
        id: uuidv7(),
        contentId: input.contentId,
        actorType: input.actorType,
        actorId: input.actorId,
        action: input.action,
        fromStatus: input.fromStatus,
        toStatus: input.toStatus,
        metadata: input.metadata ?? {},
        createdAt: new Date().toISOString()
      };
      auditLogsStore.push(dto);
      return { ...dto };
    },
    async listByContentId(contentId: string): Promise<WorkflowAuditLogDto[]> {
      return auditLogsStore
        .filter((e) => e.contentId === contentId)
        .map((e) => ({ ...e }));
    }
  };

  const reviewDeps: WorkflowReviewDeps = {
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
        return { ...dto };
      },
      async listByContentId(contentId) {
        return approvalsStore.filter((a) => a.contentId === contentId).map((a) => ({ ...a }));
      },
      async listByCycle(contentId, cycleNumber) {
        return approvalsStore
          .filter((a) => a.contentId === contentId && a.cycleNumber === cycleNumber)
          .map((a) => ({ ...a }));
      },
      async countApprovedInCycle(contentId, cycleNumber) {
        return approvalsStore.filter(
          (a) =>
            a.contentId === contentId &&
            a.cycleNumber === cycleNumber &&
            a.decision === "approved"
        ).length;
      },
      async getLatestCycleNumber(contentId) {
        const max = approvalsStore
          .filter((a) => a.contentId === contentId)
          .reduce((acc, a) => Math.max(acc, a.cycleNumber), 0);
        return max;
      }
    },
    auditLogs: auditStore,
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
        return { ...dto };
      },
      async countOpen(contentId) {
        return commentsStore.filter((c) => c.contentId === contentId && !c.resolvedAt).length;
      }
    },
    emitEvent: async (event) => {
      transitionEvents.push(event);
    }
  };

  const collabDeps: WorkflowCollaborationDeps = {
    comments: {
      create: async (input) => {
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
        return { ...dto };
      },
      getById: async (id) => commentsStore.find((c) => c.id === id) ?? null,
      listByContentId: async (contentId) => commentsStore.filter((c) => c.contentId === contentId),
      setResolved: async (id, resolved, resolvedBy) => {
        const found = commentsStore.find((c) => c.id === id);
        if (!found) return null;
        found.resolvedAt = resolved ? new Date().toISOString() : null;
        found.resolvedBy = resolved ? resolvedBy : null;
        found.updatedAt = new Date().toISOString();
        return { ...found };
      }
    },
    references: {
      create: async (input) => {
        const dto: WorkflowReferenceDto = {
          id: uuidv7(),
          contentId: input.contentId,
          kind: input.kind,
          url: input.url ?? null,
          mediaId: input.mediaId ?? null,
          title: input.title,
          note: input.note ?? "",
          source: "manual",
          createdBy: input.createdBy ?? null,
          createdAt: new Date().toISOString()
        };
        referencesStore.push(dto);
        return { ...dto };
      },
      getById: async (id) => referencesStore.find((r) => r.id === id) ?? null,
      listByContentId: async (contentId) => referencesStore.filter((r) => r.contentId === contentId),
      deleteById: async (id) => {
        const idx = referencesStore.findIndex((r) => r.id === id);
        if (idx === -1) return false;
        referencesStore.splice(idx, 1);
        return true;
      }
    },
    auditLogs: auditStore,
    getContent: async (id) => {
      const c = contentStore.get(id);
      return c ? { id: c.id, authorId: c.authorId } : null;
    },
    getMedia: async (id) => mediaStore.get(id) ?? null,
    getUser: async (id) => {
      const u = usersStore.get(id);
      return u ? { id: u.id, name: u.name, email: u.email } : null;
    },
    emitEvent: async (name, payload) => {
      emittedEvents.push({ name, payload });
    }
  };

  const settingsStorage = {
    getSettings: async () => structuredClone(settings),
    saveSettings: async (next: WorkflowSettings) => {
      Object.assign(settings, structuredClone(next));
      return structuredClone(settings);
    }
  } as unknown as WorkflowSettingsStorage;

  const outboxRepo = {
    claimDueBatch: async () => outboxStore.filter((r) => r.status === "pending"),
    markSent: async (id: string, now: Date) => {
      const row = outboxStore.find((r) => r.id === id);
      if (!row) return null;
      row.status = "sent";
      row.sentAt = now.toISOString();
      row.lastError = null;
      return structuredClone(row);
    },
    markRetryOrFailed: async (id: string, errorMessage: string) => {
      const row = outboxStore.find((r) => r.id === id);
      if (!row) return null;
      row.attempts += 1;
      row.lastError = errorMessage;
      row.status = row.attempts >= row.maxAttempts ? "failed" : "pending";
      return structuredClone(row);
    }
  } as unknown as WorkflowNotificationOutboxRepository;

  registerWorkflowAdminRoutes(ctx, settingsStorage);
  registerWorkflowReviewRoutes(ctx, reviewDeps);
  registerWorkflowCollaborationRoutes(ctx, collabDeps);
  registerWorkflowAuditRoutes(ctx, auditStore);

  async function callRoute(
    method: string,
    path: string,
    req: Partial<ModuleAdminRouteRequest> & { userId?: string; userRole?: string }
  ) {
    const entry = routes.get(`${method.toUpperCase()} ${path}`);
    assert.ok(entry, `Route ${method} ${path} should be registered`);
    const request: ModuleAdminRouteRequest = {
      params: req.params ?? {},
      query: req.query ?? {},
      body: req.body ?? {},
      user: {
        id: req.userId ?? "editor-1",
        role: req.userRole ?? "editor"
      }
    } as ModuleAdminRouteRequest;
    return entry.handler(request);
  }

  return {
    ctx,
    routes,
    logs,
    emittedEvents,
    transitionEvents,
    settings,
    settingsStorage,
    contentStore,
    approvalsStore,
    commentsStore,
    referencesStore,
    auditLogsStore,
    outboxStore,
    outboxRepo,
    auditStore,
    callRoute
  };
}

function seedContent(
  harness: ReturnType<typeof createE2EHarness>,
  overrides?: Partial<WorkflowReviewContentRecord>
): WorkflowReviewContentRecord {
  const id = overrides?.id ?? uuidv7();
  const now = new Date().toISOString();
  const record: WorkflowReviewContentRecord = {
    id,
    title: "E2E Editorial Article",
    slug: `e2e-${id.slice(0, 8)}`,
    type: "post",
    status: "draft",
    authorId: "author-1",
    publishedAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides
  };
  harness.contentStore.set(id, record);
  return record;
}

describe("SPEC-012 Workflow E2E QA suite", () => {
  it("AC-01: enforces role status policy and post-publish edit exception", () => {
    const settings = structuredClone(DEFAULT_WORKFLOW_SETTINGS);

    const contentType = settings.enabledContentTypes[0] ?? "article";

    // Author cannot transition draft -> published or draft -> scheduled
    assert.equal(
      evaluateWorkflowStatusTransition(settings, {
        contentType,
        isCreate: false,
        existingStatus: "draft",
        nextStatus: "published",
        actor: { id: "author-1", role: "author" }
      }).allowed,
      false
    );
    assert.equal(
      evaluateWorkflowStatusTransition(settings, {
        contentType,
        isCreate: false,
        existingStatus: "draft",
        nextStatus: "scheduled",
        actor: { id: "author-1", role: "author" }
      }).allowed,
      false
    );

    // Author CAN submit draft -> in_review
    assert.equal(
      evaluateWorkflowStatusTransition(settings, {
        contentType,
        isCreate: false,
        existingStatus: "draft",
        nextStatus: "in_review",
        actor: { id: "author-1", role: "author" }
      }).allowed,
      true
    );

    // Post-publish edit exception: author editing published content may keep published or demote to draft
    assert.equal(
      evaluateWorkflowStatusTransition(settings, {
        contentType,
        isCreate: false,
        existingStatus: "published",
        nextStatus: "published",
        actor: { id: "author-1", role: "author" }
      }).allowed,
      true
    );
    assert.equal(
      evaluateWorkflowStatusTransition(settings, {
        contentType,
        isCreate: false,
        existingStatus: "published",
        nextStatus: "draft",
        actor: { id: "author-1", role: "author" }
      }).allowed,
      true
    );

    // Admin and editor can publish directly
    assert.equal(
      evaluateWorkflowStatusTransition(settings, {
        contentType,
        isCreate: false,
        existingStatus: "draft",
        nextStatus: "published",
        actor: { id: "admin-1", role: "admin" }
      }).allowed,
      true
    );
    assert.equal(
      evaluateWorkflowStatusTransition(settings, {
        contentType,
        isCreate: false,
        existingStatus: "approved",
        nextStatus: "scheduled",
        actor: { id: "editor-1", role: "editor" }
      }).allowed,
      true
    );
  });

  it("AC-02/AC-03: completes full PR review lifecycle with requiredApprovals = 1", async () => {
    const h = createE2EHarness({ settings: { requiredApprovals: 1 } });
    const content = seedContent(h, { status: "draft", authorId: "author-1" });

    // draft -> in_review
    await h.callRoute("POST", "/content/:contentId/submit", {
      params: { contentId: content.id },
      userId: "author-1",
      userRole: "author"
    });
    assert.equal(h.contentStore.get(content.id)?.status, "in_review");

    // in_review -> changes_requested
    await h.callRoute("POST", "/content/:contentId/request-changes", {
      params: { contentId: content.id },
      body: { comment: "Please tighten the lede." },
      userId: "editor-1",
      userRole: "editor"
    });
    assert.equal(h.contentStore.get(content.id)?.status, "changes_requested");

    // changes_requested -> in_review (re-submit)
    await h.callRoute("POST", "/content/:contentId/submit", {
      params: { contentId: content.id },
      userId: "author-1",
      userRole: "author"
    });
    assert.equal(h.contentStore.get(content.id)?.status, "in_review");

    // in_review -> approved (1 approval satisfies requiredApprovals = 1)
    await h.callRoute("POST", "/content/:contentId/approve", {
      params: { contentId: content.id },
      body: { note: "Looks good!" },
      userId: "editor-1",
      userRole: "editor"
    });
    assert.equal(h.contentStore.get(content.id)?.status, "approved");

    // approved -> scheduled
    const scheduledFor = new Date(Date.now() + 60 * 60 * 1000);
    await h.callRoute("POST", "/content/:contentId/schedule", {
      params: { contentId: content.id },
      body: { publishedAt: scheduledFor.toISOString() },
      userId: "editor-1",
      userRole: "editor"
    });
    assert.equal(h.contentStore.get(content.id)?.status, "scheduled");

    // scheduled -> auto-published via scheduler tick
    const tick = await runScheduledPublishTick({
      ctx: h.ctx,
      auditStore: h.auditStore,
      advisoryLock: { tryLock: async () => true, unlock: async () => {} },
      publishDueContents: async (): Promise<ScheduledPublishContentRow[]> => {
        const row = h.contentStore.get(content.id)!;
        row.status = "published";
        return [{ id: row.id, title: row.title, slug: row.slug, publishedAt: scheduledFor }];
      }
    });
    assert.equal(tick.published, 1);
    assert.equal(h.contentStore.get(content.id)?.status, "published");

    // Audit trail includes system auto-publish
    const audit = h.auditLogsStore.filter((e) => e.contentId === content.id);
    assert.ok(audit.some((e) => e.actorType === "system" && e.toStatus === "published"));
  });

  it("AC-03: requires two distinct approvals when requiredApprovals = 2", async () => {
    const h = createE2EHarness({ settings: { requiredApprovals: 2 } });
    const content = seedContent(h, { status: "draft", authorId: "author-1" });

    await h.callRoute("POST", "/content/:contentId/submit", {
      params: { contentId: content.id },
      userId: "author-1",
      userRole: "author"
    });

    // First approval keeps status in_review
    await h.callRoute("POST", "/content/:contentId/approve", {
      params: { contentId: content.id },
      body: { note: "First approval" },
      userId: "editor-1",
      userRole: "editor"
    });
    assert.equal(h.contentStore.get(content.id)?.status, "in_review");

    // Second approval transitions to approved
    await h.callRoute("POST", "/content/:contentId/approve", {
      params: { contentId: content.id },
      body: { note: "Second approval" },
      userId: "editor-2",
      userRole: "editor"
    });
    assert.equal(h.contentStore.get(content.id)?.status, "approved");
  });

  it("AC-04/AC-05: supports comment threads (create, reply, resolve) and reference materials", async () => {
    const h = createE2EHarness();
    const content = seedContent(h);

    // Create comment
    const createdRes = (await h.callRoute("POST", "/content/:contentId/comments", {
      params: { contentId: content.id },
      body: { body: "Check source citation." },
      userId: "editor-1",
      userRole: "editor"
    })) as { comment: WorkflowCommentDto };
    const created = createdRes.comment ?? (createdRes as unknown as WorkflowCommentDto);
    assert.equal(created.body, "Check source citation.");

    // Reply to comment
    const replyRes = (await h.callRoute("POST", "/content/:contentId/comments", {
      params: { contentId: content.id },
      body: { body: "Citation added.", parentId: created.id },
      userId: "author-1",
      userRole: "author"
    })) as { comment: WorkflowCommentDto };
    const reply = replyRes.comment ?? (replyRes as unknown as WorkflowCommentDto);
    assert.equal(reply.parentId, created.id);

    // Resolve comment
    const resolvedRes = (await h.callRoute("PATCH", "/content/:contentId/comments/:commentId/resolve", {
      params: { contentId: content.id, commentId: created.id },
      body: { resolved: true },
      userId: "editor-1",
      userRole: "editor"
    })) as { comment: WorkflowCommentDto };
    const resolved = resolvedRes.comment ?? (resolvedRes as unknown as WorkflowCommentDto);
    assert.ok(resolved.resolvedAt);

    // Reference URL validation
    assert.doesNotThrow(() => validateReferenceUrl("https://example.com/source"));
    assert.throws(() => validateReferenceUrl("javascript:alert(1)"), ModuleRouteError);

    // Invalid protocol returns 400
    await assert.rejects(
      () =>
        h.callRoute("POST", "/content/:contentId/references", {
          params: { contentId: content.id },
          body: { kind: "url", url: "javascript:alert(1)", title: "Bad" },
          userId: "author-1",
          userRole: "author"
        }),
      (err: unknown) => err instanceof ModuleRouteError && err.status === 400
    );

    // Valid URL reference
    const urlRefRes = (await h.callRoute("POST", "/content/:contentId/references", {
      params: { contentId: content.id },
      body: { kind: "url", url: "https://example.com/source", title: "Primary source" },
      userId: "author-1",
      userRole: "author"
    })) as { reference: WorkflowReferenceDto };
    const urlRef = urlRefRes.reference ?? (urlRefRes as unknown as WorkflowReferenceDto);
    assert.equal(urlRef.url, "https://example.com/source");

    // Media Library attachment reference
    const mediaRefRes = (await h.callRoute("POST", "/content/:contentId/references", {
      params: { contentId: content.id },
      body: { kind: "media", mediaId: "media-1", title: "Hero image" },
      userId: "author-1",
      userRole: "author"
    })) as { reference: WorkflowReferenceDto };
    const mediaRef = mediaRefRes.reference ?? (mediaRefRes as unknown as WorkflowReferenceDto);
    assert.equal(mediaRef.mediaId, "media-1");

    // Delete reference
    await h.callRoute("DELETE", "/content/:contentId/references/:referenceId", {
      params: { contentId: content.id, referenceId: urlRef.id },
      userId: "editor-1",
      userRole: "editor"
    });
    assert.equal(h.referencesStore.some((r) => r.id === urlRef.id), false);
  });

  it("AC-06: exposes append-only audit trail with no update/delete routes", () => {
    const h = createE2EHarness();
    const auditRoutes = Array.from(h.routes.keys()).filter((k) => k.includes("/audit"));
    assert.ok(auditRoutes.some((k) => k.startsWith("GET ")));
    assert.equal(auditRoutes.some((k) => k.startsWith("PUT ") || k.startsWith("PATCH ") || k.startsWith("DELETE ")), false);
  });

  it("AC-07: handles async SMTP outbox (success, retry backoff, terminal failure, unconfigured no-op)", async () => {
    const h = createE2EHarness({
      settings: {
        smtp: {
          ...DEFAULT_WORKFLOW_SETTINGS.smtp,
          enabled: true,
          host: "smtp.example.com",
          port: 587,
          fromEmail: "noreply@example.com"
        }
      },
      secrets: {
        NEWSDIFY_SECRET_SMTP_HOST: "smtp.example.com",
        NEWSDIFY_SECRET_SMTP_PORT: "587",
        NEWSDIFY_SECRET_SMTP_FROM: "noreply@example.com"
      }
    });

    const mkNotification = (id: string, attempts = 0, maxAttempts = 3): WorkflowNotificationDto => ({
      id,
      recipientEmail: "editor@example.com",
      subject: "Review requested",
      bodyText: "Please review.",
      eventType: "workflow.submitted",
      status: "pending",
      attempts,
      maxAttempts,
      nextAttemptAt: new Date(0).toISOString(),
      sentAt: null,
      lastError: null,
      createdAt: new Date(0).toISOString()
    });

    // Success
    h.outboxStore.push(mkNotification("notif-ok"));
    const okResult = await runNotificationOutboxTick({
      ctx: h.ctx,
      storage: h.settingsStorage,
      outbox: h.outboxRepo,
      advisoryLock: { tryLock: async () => true, unlock: async () => {} },
      createTransport: () => ({
        sendMail: async () => ({ messageId: "msg-1" }),
        close: () => {}
      })
    });
    assert.equal(okResult.sent, 1);
    assert.equal(h.outboxStore[0].status, "sent");

    // Transient failure -> retry backoff
    h.outboxStore.push(mkNotification("notif-retry", 0, 3));
    const retryResult = await runNotificationOutboxTick({
      ctx: h.ctx,
      storage: h.settingsStorage,
      outbox: h.outboxRepo,
      advisoryLock: { tryLock: async () => true, unlock: async () => {} },
      createTransport: () => ({
        sendMail: async () => {
          throw new Error("ETIMEDOUT");
        },
        close: () => {}
      })
    });
    assert.equal(retryResult.retried, 1);
    assert.equal(h.outboxStore[1].status, "pending");
    assert.ok(WORKFLOW_SMTP_RETRY_DELAYS_MS.length > 0);

    // Terminal failure
    h.outboxStore.push(mkNotification("notif-fail", 2, 3));
    const failResult = await runNotificationOutboxTick({
      ctx: h.ctx,
      storage: h.settingsStorage,
      outbox: h.outboxRepo,
      advisoryLock: { tryLock: async () => true, unlock: async () => {} },
      createTransport: () => ({
        sendMail: async () => {
          throw new Error("550 Rejected");
        },
        close: () => {}
      })
    });
    assert.equal(failResult.failed, 1);
    assert.equal(h.outboxStore[2].status, "failed");

    // Unconfigured no-op
    const unconfigured = createE2EHarness({ secrets: {} });
    const noopResult = await runNotificationOutboxTick({
      ctx: unconfigured.ctx,
      storage: unconfigured.settingsStorage,
      outbox: unconfigured.outboxRepo,
      advisoryLock: { tryLock: async () => true, unlock: async () => {} }
    });
    assert.equal(noopResult.skipped, true);
  });

  it("AC-08: skips scheduler and outbox ticks cleanly when workflow module is disabled", async () => {
    const h = createE2EHarness({ enabled: false });

    const schedResult = await runScheduledPublishTick({
      ctx: h.ctx,
      auditStore: h.auditStore,
      advisoryLock: { tryLock: async () => true, unlock: async () => {} },
      publishDueContents: async () => {
        throw new Error("Should not be called when disabled");
      }
    });
    assert.equal(schedResult.skipped, true);
    assert.equal(schedResult.reason, "disabled");

    const smtpResult = await runNotificationOutboxTick({
      ctx: h.ctx,
      storage: h.settingsStorage,
      outbox: h.outboxRepo,
      advisoryLock: { tryLock: async () => true, unlock: async () => {} }
    });
    assert.equal(smtpResult.skipped, true);
  });
});
