import { eq } from "drizzle-orm";
import type { NewsdifyDatabase } from "../../db/client.js";
import { contents } from "../../db/schema/contents.js";
import { media } from "../../db/schema/media.js";
import { users } from "../../db/schema/users.js";
import type { CoreModuleContext, ModuleAdminRouteRequest } from "../../interfaces/index.js";
import { ModuleRouteError } from "../../interfaces/index.js";
import { WorkflowAuditLogRepository } from "../../repo/workflow-audit-log.repo.js";
import { WorkflowCommentRepository } from "../../repo/workflow-comment.repo.js";
import { WorkflowReferenceRepository } from "../../repo/workflow-reference.repo.js";

const COLLABORATION_ALLOWED_ROLES = ["admin", "editor", "author"] as const;

export interface WorkflowContentRef {
  id: string;
  authorId: string | null;
}

export interface WorkflowAuthorMeta {
  id: string;
  name: string;
  email: string;
}

export interface WorkflowCollaborationDeps {
  comments: Pick<WorkflowCommentRepository, "create" | "getById" | "listByContentId" | "setResolved">;
  references: Pick<
    WorkflowReferenceRepository,
    "create" | "getById" | "listByContentId" | "deleteById"
  >;
  auditLogs: Pick<WorkflowAuditLogRepository, "append">;
  getContent: (contentId: string) => Promise<WorkflowContentRef | null>;
  getMedia: (mediaId: string) => Promise<Record<string, unknown> | null>;
  getUser?: (userId: string) => Promise<WorkflowAuthorMeta | null>;
  emitEvent?: (name: string, payload: Record<string, unknown>) => void | Promise<void>;
}

export function createWorkflowCollaborationDeps(db: NewsdifyDatabase): WorkflowCollaborationDeps {
  return {
    comments: new WorkflowCommentRepository(db),
    references: new WorkflowReferenceRepository(db),
    auditLogs: new WorkflowAuditLogRepository(db),
    getContent: async (contentId: string) => {
      const [row] = await db
        .select({ id: contents.id, authorId: contents.authorId })
        .from(contents)
        .where(eq(contents.id, contentId))
        .limit(1);
      return row ?? null;
    },
    getMedia: async (mediaId: string) => {
      const [row] = await db.select().from(media).where(eq(media.id, mediaId)).limit(1);
      return (row as Record<string, unknown> | undefined) ?? null;
    },
    getUser: async (userId: string) => {
      const [row] = await db
        .select({ id: users.id, name: users.name, email: users.email })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);
      return row ?? null;
    }
  };
}

export function validateReferenceUrl(raw: unknown): string {
  if (typeof raw !== "string" || raw.trim().length === 0) {
    throw new ModuleRouteError(400, "Reference URL must be a non-empty string", "INVALID_REFERENCE_URL");
  }
  const trimmed = raw.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ModuleRouteError(400, "Invalid reference URL", "INVALID_REFERENCE_URL");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ModuleRouteError(
      400,
      "Reference URL must use http: or https: protocol",
      "INVALID_REFERENCE_URL_PROTOCOL"
    );
  }
  return parsed.toString();
}

function getBodyObject(req: ModuleAdminRouteRequest): Record<string, unknown> {
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
    throw new ModuleRouteError(400, "Request body must be a JSON object", "INVALID_BODY");
  }
  return req.body as Record<string, unknown>;
}

function requireContentId(req: ModuleAdminRouteRequest): string {
  const contentId = req.params?.contentId;
  if (typeof contentId !== "string" || contentId.trim().length === 0) {
    throw new ModuleRouteError(400, "Missing contentId parameter", "INVALID_CONTENT_ID");
  }
  return contentId;
}

async function assertCanAccessContent(
  req: ModuleAdminRouteRequest,
  contentId: string,
  deps: WorkflowCollaborationDeps
): Promise<WorkflowContentRef> {
  const content = await deps.getContent(contentId);
  if (!content) {
    throw new ModuleRouteError(404, "Content not found", "CONTENT_NOT_FOUND");
  }
  if (req.user.role === "author" && content.authorId !== req.user.id) {
    throw new ModuleRouteError(
      403,
      "Authors can only access comments and references on their own content",
      "FORBIDDEN"
    );
  }
  return content;
}

function requireDeps(deps: WorkflowCollaborationDeps | null): WorkflowCollaborationDeps {
  if (!deps) {
    throw new ModuleRouteError(503, "Database is unavailable for workflow module");
  }
  return deps;
}

export function registerWorkflowCollaborationRoutes(
  ctx: CoreModuleContext,
  deps: WorkflowCollaborationDeps | null
): void {
  const opts = { allowedRoles: COLLABORATION_ALLOWED_ROLES };

  ctx.adminRoutes.get(
    "/content/:contentId/comments",
    async (req) => {
      const resolvedDeps = requireDeps(deps);
      const contentId = requireContentId(req);
      await assertCanAccessContent(req, contentId, resolvedDeps);

      const items = await resolvedDeps.comments.listByContentId(contentId);
      if (!resolvedDeps.getUser) {
        return { comments: items };
      }

      const authorCache = new Map<string, WorkflowAuthorMeta | null>();
      const commentsWithAuthors = await Promise.all(
        items.map(async (comment) => {
          let author: WorkflowAuthorMeta | null = null;
          if (comment.authorId) {
            if (!authorCache.has(comment.authorId)) {
              authorCache.set(comment.authorId, await resolvedDeps.getUser!(comment.authorId));
            }
            author = authorCache.get(comment.authorId) ?? null;
          }
          return { ...comment, author };
        })
      );

      return { comments: commentsWithAuthors };
    },
    opts
  );

  ctx.adminRoutes.post(
    "/content/:contentId/comments",
    async (req) => {
      const resolvedDeps = requireDeps(deps);
      const contentId = requireContentId(req);
      await assertCanAccessContent(req, contentId, resolvedDeps);

      const bodyObj = getBodyObject(req);
      const bodyText = typeof bodyObj.body === "string" ? bodyObj.body.trim() : "";
      if (bodyText.length === 0) {
        throw new ModuleRouteError(400, "Comment body must be a non-empty string", "INVALID_COMMENT_BODY");
      }

      let parentId: string | null = null;
      if (bodyObj.parentId !== undefined && bodyObj.parentId !== null) {
        if (typeof bodyObj.parentId !== "string" || bodyObj.parentId.trim().length === 0) {
          throw new ModuleRouteError(400, "Invalid parentId", "INVALID_PARENT_COMMENT");
        }
        parentId = bodyObj.parentId.trim();
        const parent = await resolvedDeps.comments.getById(parentId);
        if (!parent || parent.contentId !== contentId) {
          throw new ModuleRouteError(
            400,
            "Parent comment does not belong to this content",
            "INVALID_PARENT_COMMENT"
          );
        }
      }

      const created = await resolvedDeps.comments.create({
        contentId,
        parentId,
        authorId: req.user.id,
        kind: "comment",
        body: bodyText
      });

      await resolvedDeps.auditLogs.append({
        contentId,
        actorId: req.user.id,
        actorType: "user",
        action: "comment_added",
        metadata: {
          commentId: created.id,
          parentId: created.parentId
        }
      });

      const eventPayload = {
        contentId,
        commentId: created.id,
        parentId: created.parentId,
        authorId: req.user.id,
        body: created.body
      };
      if (resolvedDeps.emitEvent) {
        await resolvedDeps.emitEvent("workflow.comment_added", eventPayload);
      } else {
        ctx.logger.info("workflow.comment_added", eventPayload);
      }

      return { comment: created };
    },
    opts
  );

  ctx.adminRoutes.patch(
    "/content/:contentId/comments/:commentId/resolve",
    async (req) => {
      const resolvedDeps = requireDeps(deps);
      const contentId = requireContentId(req);
      await assertCanAccessContent(req, contentId, resolvedDeps);

      const commentId = req.params?.commentId;
      if (typeof commentId !== "string" || commentId.trim().length === 0) {
        throw new ModuleRouteError(400, "Missing commentId parameter", "INVALID_COMMENT_ID");
      }

      const bodyObj = getBodyObject(req);
      if (typeof bodyObj.resolved !== "boolean") {
        throw new ModuleRouteError(400, "resolved must be a boolean", "INVALID_RESOLVED_FLAG");
      }

      const existing = await resolvedDeps.comments.getById(commentId);
      if (!existing || existing.contentId !== contentId) {
        throw new ModuleRouteError(404, "Comment not found", "COMMENT_NOT_FOUND");
      }

      const updated = await resolvedDeps.comments.setResolved(commentId, bodyObj.resolved, req.user.id);
      await resolvedDeps.auditLogs.append({
        contentId,
        actorId: req.user.id,
        actorType: "user",
        action: bodyObj.resolved ? "comment_resolved" : "comment_unresolved",
        metadata: {
          commentId,
          resolved: bodyObj.resolved
        }
      });

      return { comment: updated };
    },
    opts
  );

  ctx.adminRoutes.get(
    "/content/:contentId/references",
    async (req) => {
      const resolvedDeps = requireDeps(deps);
      const contentId = requireContentId(req);
      await assertCanAccessContent(req, contentId, resolvedDeps);

      const items = await resolvedDeps.references.listByContentId(contentId);
      const hydrated = await Promise.all(
        items.map(async (ref) => {
          if (ref.kind === "media" && ref.mediaId) {
            const mediaItem = await resolvedDeps.getMedia(ref.mediaId);
            return { ...ref, media: mediaItem };
          }
          return { ...ref, media: null };
        })
      );

      return { references: hydrated };
    },
    opts
  );

  ctx.adminRoutes.post(
    "/content/:contentId/references",
    async (req) => {
      const resolvedDeps = requireDeps(deps);
      const contentId = requireContentId(req);
      await assertCanAccessContent(req, contentId, resolvedDeps);

      const bodyObj = getBodyObject(req);
      const note = typeof bodyObj.note === "string" ? bodyObj.note : "";
      const hasUrl = bodyObj.url !== undefined && bodyObj.url !== null;
      const hasMediaId = bodyObj.mediaId !== undefined && bodyObj.mediaId !== null;

      if (hasUrl && hasMediaId) {
        throw new ModuleRouteError(
          400,
          "Provide either url or mediaId, not both",
          "INVALID_REFERENCE"
        );
      }

      let created;
      if (hasUrl || bodyObj.kind === "url") {
        const validatedUrl = validateReferenceUrl(bodyObj.url);
        const title =
          typeof bodyObj.title === "string" && bodyObj.title.trim().length > 0
            ? bodyObj.title.trim()
            : validatedUrl;

        created = await resolvedDeps.references.create({
          contentId,
          kind: "url",
          url: validatedUrl,
          title,
          note,
          createdBy: req.user.id
        });
      } else if (hasMediaId || bodyObj.kind === "media") {
        const mediaId = typeof bodyObj.mediaId === "string" ? bodyObj.mediaId.trim() : "";
        if (mediaId.length === 0) {
          throw new ModuleRouteError(400, "Invalid mediaId", "INVALID_MEDIA_ID");
        }
        const mediaItem = await resolvedDeps.getMedia(mediaId);
        if (!mediaItem) {
          throw new ModuleRouteError(404, "Media item not found", "MEDIA_NOT_FOUND");
        }
        const title =
          typeof bodyObj.title === "string" && bodyObj.title.trim().length > 0
            ? bodyObj.title.trim()
            : typeof mediaItem.alt === "string" && mediaItem.alt.trim().length > 0
              ? mediaItem.alt.trim()
              : mediaId;

        created = await resolvedDeps.references.create({
          contentId,
          kind: "media",
          mediaId,
          title,
          note,
          createdBy: req.user.id
        });
      } else {
        throw new ModuleRouteError(
          400,
          "Reference must include either a valid http(s) url or a mediaId",
          "INVALID_REFERENCE"
        );
      }

      await resolvedDeps.auditLogs.append({
        contentId,
        actorId: req.user.id,
        actorType: "user",
        action: "reference_added",
        metadata: {
          referenceId: created.id,
          kind: created.kind,
          url: created.url,
          mediaId: created.mediaId
        }
      });

      return { reference: created };
    },
    opts
  );

  ctx.adminRoutes.delete(
    "/content/:contentId/references/:referenceId",
    async (req) => {
      const resolvedDeps = requireDeps(deps);
      const contentId = requireContentId(req);
      await assertCanAccessContent(req, contentId, resolvedDeps);

      const referenceId = req.params?.referenceId;
      if (typeof referenceId !== "string" || referenceId.trim().length === 0) {
        throw new ModuleRouteError(400, "Missing referenceId parameter", "INVALID_REFERENCE_ID");
      }

      const existing = await resolvedDeps.references.getById(referenceId);
      if (!existing || existing.contentId !== contentId) {
        throw new ModuleRouteError(404, "Reference not found", "REFERENCE_NOT_FOUND");
      }

      await resolvedDeps.references.deleteById(referenceId);
      await resolvedDeps.auditLogs.append({
        contentId,
        actorId: req.user.id,
        actorType: "user",
        action: "reference_removed",
        metadata: {
          referenceId,
          kind: existing.kind,
          url: existing.url,
          mediaId: existing.mediaId
        }
      });

      return { deleted: true, id: referenceId };
    },
    opts
  );
}
