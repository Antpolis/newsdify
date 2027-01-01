import { and, count, desc, eq, inArray } from "drizzle-orm";
import { validate as isValidUuid } from "uuid";
import type { NewsdifyDatabase } from "../../db/client.js";
import { contents } from "../../db/schema/contents.js";
import type { WorkflowApprovalDto, WorkflowCommentDto } from "../../dto/workflow.dto.js";
import type { CoreModuleContext, ModuleAdminRouteRequest } from "../../interfaces/index.js";
import { ModuleRouteError } from "../../interfaces/index.js";
import { WorkflowApprovalRepository } from "../../repo/workflow-approval.repo.js";
import { WorkflowAuditLogRepository } from "../../repo/workflow-audit-log.repo.js";
import { WorkflowCommentRepository } from "../../repo/workflow-comment.repo.js";
import type { WorkflowSettingsStorage } from "./storage.js";
import { DEFAULT_WORKFLOW_SETTINGS, type WorkflowSettings } from "./types.js";

export interface WorkflowReviewContentRecord {
  id: string;
  type: string;
  slug: string;
  title: string;
  status: string;
  authorId: string | null;
  publishedAt: string | null;
  updatedAt: string;
}

export interface WorkflowQueueFilter {
  status?: string;
  type?: string;
  authorId?: string;
  page: number;
  pageSize: number;
}

export interface WorkflowReviewContentStore {
  getById(id: string): Promise<WorkflowReviewContentRecord | null>;
  listQueue(
    filter: WorkflowQueueFilter
  ): Promise<{ items: WorkflowReviewContentRecord[]; total: number }>;
  updateStatus(
    id: string,
    status: string,
    publishedAt?: Date | null
  ): Promise<WorkflowReviewContentRecord | null>;
}

export interface WorkflowTransitionEvent {
  contentId: string;
  actorId: string;
  actorRole: string;
  action: string;
  fromStatus: string;
  toStatus: string;
  cycleNumber?: number;
  approvalCount?: number;
  requiredApprovals?: number;
  publishedAt?: string | null;
}

export interface WorkflowReviewDeps {
  getSettings: () => Promise<WorkflowSettings>;
  content: WorkflowReviewContentStore;
  approvals: Pick<
    WorkflowApprovalRepository,
    "recordVote" | "listByCycle" | "getLatestCycleNumber" | "countApprovedInCycle"
  >;
  comments: Pick<WorkflowCommentRepository, "create">;
  auditLogs: Pick<WorkflowAuditLogRepository, "append">;
  emitTransition?: (event: WorkflowTransitionEvent) => void | Promise<void>;
}

export interface WorkflowReviewSummary {
  contentId: string;
  type: string;
  slug: string;
  title: string;
  status: string;
  authorId: string | null;
  publishedAt: string | null;
  updatedAt: string;
  cycleNumber: number;
  approvalCount: number;
  requiredApprovals: number;
  approvals: WorkflowApprovalDto[];
  allowedActions: string[];
}

function toContentRecord(row: typeof contents.$inferSelect): WorkflowReviewContentRecord {
  return {
    id: row.id,
    type: row.type,
    slug: row.slug,
    title: row.title,
    status: row.status,
    authorId: row.authorId,
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    updatedAt: row.updatedAt.toISOString()
  };
}

export function createWorkflowReviewDepsFromDb(
  db: NewsdifyDatabase,
  storage: WorkflowSettingsStorage
): WorkflowReviewDeps {
  const approvals = new WorkflowApprovalRepository(db);
  const comments = new WorkflowCommentRepository(db);
  const auditLogs = new WorkflowAuditLogRepository(db);

  const content: WorkflowReviewContentStore = {
    async getById(id: string): Promise<WorkflowReviewContentRecord | null> {
      const [row] = await db.select().from(contents).where(eq(contents.id, id)).limit(1);
      return row ? toContentRecord(row) : null;
    },

    async listQueue(filter: WorkflowQueueFilter) {
      const conditions = [];
      if (filter.status) {
        conditions.push(eq(contents.status, filter.status));
      } else {
        conditions.push(
          inArray(contents.status, ["draft", "in_review", "changes_requested", "approved", "scheduled"])
        );
      }
      if (filter.type) {
        conditions.push(eq(contents.type, filter.type));
      }
      if (filter.authorId) {
        conditions.push(eq(contents.authorId, filter.authorId));
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
      const offset = (filter.page - 1) * filter.pageSize;

      const [rows, countRows] = await Promise.all([
        db
          .select()
          .from(contents)
          .where(whereClause)
          .orderBy(desc(contents.updatedAt))
          .limit(filter.pageSize)
          .offset(offset),
        db.select({ total: count() }).from(contents).where(whereClause)
      ]);

      return {
        items: rows.map(toContentRecord),
        total: Number(countRows[0]?.total ?? 0)
      };
    },

    async updateStatus(
      id: string,
      status: string,
      publishedAt?: Date | null
    ): Promise<WorkflowReviewContentRecord | null> {
      const now = new Date();
      const patch: { status: string; updatedAt: Date; publishedAt?: Date | null } = {
        status,
        updatedAt: now
      };
      if (publishedAt !== undefined) {
        patch.publishedAt = publishedAt;
      }
      const [row] = await db.update(contents).set(patch).where(eq(contents.id, id)).returning();
      return row ? toContentRecord(row) : null;
    }
  };

  return {
    getSettings: () => storage.getSettings(),
    content,
    approvals,
    comments,
    auditLogs
  };
}

function getContentIdParam(req: ModuleAdminRouteRequest): string {
  const id = req.params?.contentId;
  if (!id || typeof id !== "string" || !isValidUuid(id)) {
    throw new ModuleRouteError(400, "Invalid contentId parameter", "INVALID_CONTENT_ID");
  }
  return id;
}

function assertAuthorOwnership(
  user: ModuleAdminRouteRequest["user"],
  content: WorkflowReviewContentRecord
): void {
  if (user.role === "author" && content.authorId !== user.id) {
    throw new ModuleRouteError(403, "Authors can only access their own content", "FORBIDDEN");
  }
}

function assertRoleCanSetStatus(
  settings: WorkflowSettings,
  role: string,
  contentType: string,
  nextStatus: string
): void {
  if (!settings.enabledContentTypes.includes(contentType)) {
    return;
  }
  const allowed = settings.roleStatusPermissions[role] ?? [];
  if (!allowed.includes(nextStatus)) {
    throw new ModuleRouteError(
      403,
      `Role "${role}" is not permitted to set status "${nextStatus}" on content type "${contentType}"`,
      "STATUS_TRANSITION_FORBIDDEN"
    );
  }
}

function roleCanSetStatus(
  settings: WorkflowSettings,
  role: string,
  contentType: string,
  nextStatus: string
): boolean {
  if (!settings.enabledContentTypes.includes(contentType)) {
    return true;
  }
  return (settings.roleStatusPermissions[role] ?? []).includes(nextStatus);
}

function computeAllowedActions(
  settings: WorkflowSettings,
  user: ModuleAdminRouteRequest["user"],
  content: WorkflowReviewContentRecord,
  approvals: WorkflowApprovalDto[]
): string[] {
  const actions: string[] = [];
  const isApprover = settings.approverRoles.includes(user.role);
  const alreadyApproved = approvals.some(
    (a) => a.approverId === user.id && a.decision === "approved"
  );

  if (
    (content.status === "draft" || content.status === "changes_requested") &&
    roleCanSetStatus(settings, user.role, content.type, "in_review")
  ) {
    actions.push("submit");
  }

  if (content.status === "in_review" && isApprover) {
    if (!alreadyApproved) {
      actions.push("approve");
    }
    actions.push("request-changes");
  }

  if (
    (content.status === "approved" || content.status === "scheduled") &&
    roleCanSetStatus(settings, user.role, content.type, "scheduled")
  ) {
    actions.push("schedule");
  }

  if (
    (content.status === "approved" || content.status === "scheduled") &&
    roleCanSetStatus(settings, user.role, content.type, "published")
  ) {
    actions.push("publish");
  }

  return actions;
}

function parsePositiveInt(value: unknown, fallback: number, max?: number): number {
  const parsed = typeof value === "string" || typeof value === "number" ? Number(value) : NaN;
  if (!Number.isFinite(parsed) || parsed < 1) {
    return fallback;
  }
  const intVal = Math.floor(parsed);
  return max ? Math.min(intVal, max) : intVal;
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function getBodyObject(body: unknown): Record<string, unknown> {
  if (body && typeof body === "object" && !Array.isArray(body)) {
    return body as Record<string, unknown>;
  }
  return {};
}

async function getCurrentCycleNumber(
  deps: WorkflowReviewDeps,
  content: WorkflowReviewContentRecord
): Promise<number> {
  const latestCycle = await deps.approvals.getLatestCycleNumber(content.id);
  if (latestCycle === 0) {
    return content.status === "in_review" ? 1 : 0;
  }
  if (content.status === "in_review") {
    const votes = await deps.approvals.listByCycle(content.id, latestCycle);
    if (votes.some((v) => v.decision === "changes_requested")) {
      return latestCycle + 1;
    }
  }
  return latestCycle;
}

async function buildSummary(
  deps: WorkflowReviewDeps,
  settings: WorkflowSettings,
  user: ModuleAdminRouteRequest["user"],
  content: WorkflowReviewContentRecord
): Promise<WorkflowReviewSummary> {
  const cycleNumber = await getCurrentCycleNumber(deps, content);
  const approvals = cycleNumber > 0 ? await deps.approvals.listByCycle(content.id, cycleNumber) : [];
  const approvalCount = approvals.filter((a) => a.decision === "approved").length;

  return {
    contentId: content.id,
    type: content.type,
    slug: content.slug,
    title: content.title,
    status: content.status,
    authorId: content.authorId,
    publishedAt: content.publishedAt,
    updatedAt: content.updatedAt,
    cycleNumber,
    approvalCount,
    requiredApprovals: settings.requiredApprovals,
    approvals,
    allowedActions: computeAllowedActions(settings, user, content, approvals)
  };
}

async function recordAndEmitTransition(
  ctx: CoreModuleContext,
  deps: WorkflowReviewDeps,
  event: WorkflowTransitionEvent,
  metadata: Record<string, unknown>
): Promise<void> {
  await deps.auditLogs.append({
    contentId: event.contentId,
    actorId: event.actorId,
    actorType: "user",
    action: event.action,
    fromStatus: event.fromStatus,
    toStatus: event.toStatus,
    metadata
  });

  ctx.logger.info("workflow.transition", {
    event: "workflow.transition",
    ...event,
    ...metadata
  });

  if (deps.emitTransition) {
    await deps.emitTransition(event);
  }
}

export function registerWorkflowReviewRoutes(
  ctx: CoreModuleContext,
  deps: WorkflowReviewDeps | null
): void {
  const allRoles = ["admin", "editor", "author"] as const;

  const requireDeps = (): WorkflowReviewDeps => {
    if (!deps) {
      throw new ModuleRouteError(503, "Database is unavailable for workflow module");
    }
    return deps;
  };

  ctx.adminRoutes.get(
    "/queue",
    async (req) => {
      const activeDeps = requireDeps();
      const settings = (await activeDeps.getSettings()) ?? structuredClone(DEFAULT_WORKFLOW_SETTINGS);
      const query = req.query ?? {};

      const status = asString(query.status);
      const type = asString(query.type);
      const requestedAuthorId = asString(query.authorId);
      const authorId = req.user.role === "author" ? req.user.id : requestedAuthorId;
      const page = parsePositiveInt(query.page, 1);
      const pageSize = parsePositiveInt(query.pageSize, 20, 100);

      const { items, total } = await activeDeps.content.listQueue({
        status,
        type,
        authorId,
        page,
        pageSize
      });

      const hydrated = await Promise.all(
        items.map(async (item) => {
          const cycleNumber = await activeDeps.approvals.getLatestCycleNumber(item.id);
          const approvalCount =
            cycleNumber > 0
              ? await activeDeps.approvals.countApprovedInCycle(item.id, cycleNumber)
              : 0;
          return {
            ...item,
            cycleNumber,
            approvalCount,
            requiredApprovals: settings.requiredApprovals
          };
        })
      );

      return { items: hydrated, total, page, pageSize };
    },
    { allowedRoles: allRoles }
  );

  ctx.adminRoutes.get(
    "/content/:contentId",
    async (req) => {
      const activeDeps = requireDeps();
      const contentId = getContentIdParam(req);
      const content = await activeDeps.content.getById(contentId);
      if (!content) {
        throw new ModuleRouteError(404, "Content not found", "CONTENT_NOT_FOUND");
      }
      assertAuthorOwnership(req.user, content);
      const settings = await activeDeps.getSettings();
      return buildSummary(activeDeps, settings, req.user, content);
    },
    { allowedRoles: allRoles }
  );

  ctx.adminRoutes.post(
    "/content/:contentId/submit",
    async (req) => {
      const activeDeps = requireDeps();
      const contentId = getContentIdParam(req);
      const content = await activeDeps.content.getById(contentId);
      if (!content) {
        throw new ModuleRouteError(404, "Content not found", "CONTENT_NOT_FOUND");
      }
      assertAuthorOwnership(req.user, content);

      if (content.status !== "draft" && content.status !== "changes_requested") {
        throw new ModuleRouteError(
          409,
          `Cannot submit content from status "${content.status}"`,
          "INVALID_WORKFLOW_STATE"
        );
      }

      const settings = await activeDeps.getSettings();
      assertRoleCanSetStatus(settings, req.user.role, content.type, "in_review");

      const latestCycle = await activeDeps.approvals.getLatestCycleNumber(content.id);
      const nextCycle =
        latestCycle === 0 ? 1 : content.status === "changes_requested" ? latestCycle + 1 : latestCycle;

      const updated = await activeDeps.content.updateStatus(content.id, "in_review");
      if (!updated) {
        throw new ModuleRouteError(404, "Content not found", "CONTENT_NOT_FOUND");
      }

      await recordAndEmitTransition(
        ctx,
        activeDeps,
        {
          contentId: content.id,
          actorId: req.user.id,
          actorRole: req.user.role,
          action: "workflow.submitted",
          fromStatus: content.status,
          toStatus: "in_review",
          cycleNumber: nextCycle
        },
        { cycleNumber: nextCycle }
      );

      return buildSummary(activeDeps, settings, req.user, updated);
    },
    { allowedRoles: allRoles }
  );

  ctx.adminRoutes.post(
    "/content/:contentId/approve",
    async (req) => {
      const activeDeps = requireDeps();
      const contentId = getContentIdParam(req);
      const content = await activeDeps.content.getById(contentId);
      if (!content) {
        throw new ModuleRouteError(404, "Content not found", "CONTENT_NOT_FOUND");
      }
      assertAuthorOwnership(req.user, content);

      const settings = await activeDeps.getSettings();
      if (!settings.approverRoles.includes(req.user.role)) {
        throw new ModuleRouteError(
          403,
          `Role "${req.user.role}" is not allowed to approve content`,
          "APPROVER_ROLE_REQUIRED"
        );
      }

      if (content.status !== "in_review") {
        throw new ModuleRouteError(
          409,
          `Cannot approve content in status "${content.status}"`,
          "INVALID_WORKFLOW_STATE"
        );
      }

      const cycleNumber = Math.max(1, await getCurrentCycleNumber(activeDeps, content));
      const existingVotes = await activeDeps.approvals.listByCycle(content.id, cycleNumber);
      const alreadyApproved = existingVotes.some(
        (vote) => vote.approverId === req.user.id && vote.decision === "approved"
      );
      if (alreadyApproved) {
        throw new ModuleRouteError(
          409,
          "You have already approved this content in the current review cycle",
          "DUPLICATE_APPROVAL"
        );
      }

      const body = getBodyObject(req.body);
      const note = asString(body.note) ?? null;

      await activeDeps.approvals.recordVote({
        contentId: content.id,
        cycleNumber,
        approverId: req.user.id,
        decision: "approved",
        note
      });

      const approvalCount = await activeDeps.approvals.countApprovedInCycle(content.id, cycleNumber);
      const shouldTransition = approvalCount >= settings.requiredApprovals;
      let currentContent = content;

      if (shouldTransition) {
        const updated = await activeDeps.content.updateStatus(content.id, "approved");
        if (updated) {
          currentContent = updated;
        }
      }

      await recordAndEmitTransition(
        ctx,
        activeDeps,
        {
          contentId: content.id,
          actorId: req.user.id,
          actorRole: req.user.role,
          action: shouldTransition ? "workflow.approved" : "workflow.approval_recorded",
          fromStatus: content.status,
          toStatus: currentContent.status,
          cycleNumber,
          approvalCount,
          requiredApprovals: settings.requiredApprovals
        },
        {
          cycleNumber,
          approvalCount,
          requiredApprovals: settings.requiredApprovals
        }
      );

      return buildSummary(activeDeps, settings, req.user, currentContent);
    },
    { allowedRoles: allRoles }
  );

  ctx.adminRoutes.post(
    "/content/:contentId/request-changes",
    async (req) => {
      const activeDeps = requireDeps();
      const contentId = getContentIdParam(req);
      const content = await activeDeps.content.getById(contentId);
      if (!content) {
        throw new ModuleRouteError(404, "Content not found", "CONTENT_NOT_FOUND");
      }
      assertAuthorOwnership(req.user, content);

      const settings = await activeDeps.getSettings();
      if (!settings.approverRoles.includes(req.user.role)) {
        throw new ModuleRouteError(
          403,
          `Role "${req.user.role}" is not allowed to request changes`,
          "APPROVER_ROLE_REQUIRED"
        );
      }

      if (content.status !== "in_review") {
        throw new ModuleRouteError(
          409,
          `Cannot request changes for content in status "${content.status}"`,
          "INVALID_WORKFLOW_STATE"
        );
      }

      const body = getBodyObject(req.body);
      const commentBody = asString(body.comment);
      if (!commentBody) {
        throw new ModuleRouteError(
          400,
          "A non-empty comment is required when requesting changes",
          "COMMENT_REQUIRED"
        );
      }

      const cycleNumber = Math.max(1, await getCurrentCycleNumber(activeDeps, content));
      await activeDeps.approvals.recordVote({
        contentId: content.id,
        cycleNumber,
        approverId: req.user.id,
        decision: "changes_requested",
        note: commentBody
      });

      const comment: WorkflowCommentDto = await activeDeps.comments.create({
        contentId: content.id,
        authorId: req.user.id,
        kind: "changes_requested",
        body: commentBody
      });

      const updated = await activeDeps.content.updateStatus(content.id, "changes_requested");
      if (!updated) {
        throw new ModuleRouteError(404, "Content not found", "CONTENT_NOT_FOUND");
      }

      await recordAndEmitTransition(
        ctx,
        activeDeps,
        {
          contentId: content.id,
          actorId: req.user.id,
          actorRole: req.user.role,
          action: "workflow.changes_requested",
          fromStatus: content.status,
          toStatus: "changes_requested",
          cycleNumber
        },
        { cycleNumber, commentId: comment.id }
      );

      const summary = await buildSummary(activeDeps, settings, req.user, updated);
      return { ...summary, comment };
    },
    { allowedRoles: allRoles }
  );

  ctx.adminRoutes.post(
    "/content/:contentId/schedule",
    async (req) => {
      const activeDeps = requireDeps();
      const contentId = getContentIdParam(req);
      const content = await activeDeps.content.getById(contentId);
      if (!content) {
        throw new ModuleRouteError(404, "Content not found", "CONTENT_NOT_FOUND");
      }
      assertAuthorOwnership(req.user, content);

      const settings = await activeDeps.getSettings();
      assertRoleCanSetStatus(settings, req.user.role, content.type, "scheduled");

      if (content.status !== "approved" && content.status !== "scheduled") {
        throw new ModuleRouteError(
          409,
          `Cannot schedule content from status "${content.status}"`,
          "INVALID_WORKFLOW_STATE"
        );
      }

      const body = getBodyObject(req.body);
      const rawPublishedAt = asString(body.publishedAt);
      if (!rawPublishedAt) {
        throw new ModuleRouteError(400, "publishedAt is required", "INVALID_PUBLISHED_AT");
      }
      const parsedDate = new Date(rawPublishedAt);
      if (Number.isNaN(parsedDate.getTime()) || parsedDate.getTime() <= Date.now()) {
        throw new ModuleRouteError(
          400,
          "publishedAt must be a valid future ISO timestamp",
          "INVALID_PUBLISHED_AT"
        );
      }

      const updated = await activeDeps.content.updateStatus(content.id, "scheduled", parsedDate);
      if (!updated) {
        throw new ModuleRouteError(404, "Content not found", "CONTENT_NOT_FOUND");
      }

      await recordAndEmitTransition(
        ctx,
        activeDeps,
        {
          contentId: content.id,
          actorId: req.user.id,
          actorRole: req.user.role,
          action: "workflow.scheduled",
          fromStatus: content.status,
          toStatus: "scheduled",
          publishedAt: parsedDate.toISOString()
        },
        { publishedAt: parsedDate.toISOString() }
      );

      return buildSummary(activeDeps, settings, req.user, updated);
    },
    { allowedRoles: allRoles }
  );

  ctx.adminRoutes.post(
    "/content/:contentId/publish",
    async (req) => {
      const activeDeps = requireDeps();
      const contentId = getContentIdParam(req);
      const content = await activeDeps.content.getById(contentId);
      if (!content) {
        throw new ModuleRouteError(404, "Content not found", "CONTENT_NOT_FOUND");
      }
      assertAuthorOwnership(req.user, content);

      const settings = await activeDeps.getSettings();
      assertRoleCanSetStatus(settings, req.user.role, content.type, "published");

      if (content.status !== "approved" && content.status !== "scheduled") {
        throw new ModuleRouteError(
          409,
          `Cannot publish content from status "${content.status}"`,
          "INVALID_WORKFLOW_STATE"
        );
      }

      const publishedAt = content.publishedAt ? new Date(content.publishedAt) : new Date();
      const updated = await activeDeps.content.updateStatus(content.id, "published", publishedAt);
      if (!updated) {
        throw new ModuleRouteError(404, "Content not found", "CONTENT_NOT_FOUND");
      }

      await recordAndEmitTransition(
        ctx,
        activeDeps,
        {
          contentId: content.id,
          actorId: req.user.id,
          actorRole: req.user.role,
          action: "workflow.published",
          fromStatus: content.status,
          toStatus: "published",
          publishedAt: publishedAt.toISOString()
        },
        { publishedAt: publishedAt.toISOString() }
      );

      return buildSummary(activeDeps, settings, req.user, updated);
    },
    { allowedRoles: allRoles }
  );
}
