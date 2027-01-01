import { eq, inArray } from "drizzle-orm";
import { validate as validateUuid } from "uuid";
import type { NewsdifyDatabase } from "../../db/client.js";
import { contents } from "../../db/schema/contents.js";
import { users } from "../../db/schema/users.js";
import type { WorkflowAuditLogDto } from "../../dto/workflow.dto.js";
import type { CoreModuleContext } from "../../interfaces/index.js";
import { ModuleRouteError } from "../../interfaces/index.js";
import {
  type AppendWorkflowAuditLogInput,
  WorkflowAuditLogRepository
} from "../../repo/workflow-audit-log.repo.js";

export interface WorkflowAuditActor {
  id: string | null;
  type: "user" | "system";
  name: string | null;
  email: string | null;
}

export interface HydratedWorkflowAuditEntry extends WorkflowAuditLogDto {
  actor: WorkflowAuditActor;
}

export interface WorkflowAuditUserSummary {
  id: string;
  name: string;
  email: string;
}

export interface WorkflowAuditStore {
  append(input: AppendWorkflowAuditLogInput): Promise<WorkflowAuditLogDto>;
  listByContentId(
    contentId: string,
    options: { limit: number; offset: number }
  ): Promise<WorkflowAuditLogDto[]>;
  getContentAuthor(contentId: string): Promise<{ id: string; authorId: string | null } | null>;
  getUsersByIds(ids: string[]): Promise<WorkflowAuditUserSummary[]>;
}

export function createWorkflowAuditStore(db: NewsdifyDatabase): WorkflowAuditStore {
  const repo = new WorkflowAuditLogRepository(db);

  return {
    append: (input) => repo.append(input),
    listByContentId: (contentId, options) => repo.listByContentId(contentId, options),
    async getContentAuthor(contentId) {
      const [row] = await db
        .select({ id: contents.id, authorId: contents.authorId })
        .from(contents)
        .where(eq(contents.id, contentId))
        .limit(1);
      return row ?? null;
    },
    async getUsersByIds(ids) {
      if (ids.length === 0) {
        return [];
      }
      return db
        .select({ id: users.id, name: users.name, email: users.email })
        .from(users)
        .where(inArray(users.id, ids));
    }
  };
}

export async function recordWorkflowAuditEvent(
  store: Pick<WorkflowAuditStore, "append">,
  input: AppendWorkflowAuditLogInput
): Promise<WorkflowAuditLogDto> {
  return store.append({
    contentId: input.contentId,
    actorType: input.actorType,
    actorId: input.actorType === "system" ? null : (input.actorId ?? null),
    action: input.action,
    fromStatus: input.fromStatus ?? null,
    toStatus: input.toStatus ?? null,
    metadata: input.metadata ?? {}
  });
}

export function hydrateWorkflowAuditEntries(
  entries: WorkflowAuditLogDto[],
  usersById: Map<string, WorkflowAuditUserSummary>
): HydratedWorkflowAuditEntry[] {
  return entries.map((entry) => {
    if (entry.actorType === "system" || !entry.actorId) {
      return {
        ...entry,
        actor: {
          id: entry.actorType === "system" ? null : entry.actorId,
          type: entry.actorType,
          name: entry.actorType === "system" ? "System" : null,
          email: null
        }
      };
    }

    const user = usersById.get(entry.actorId);
    return {
      ...entry,
      actor: {
        id: entry.actorId,
        type: "user",
        name: user?.name ?? null,
        email: user?.email ?? null
      }
    };
  });
}

function parsePaginationParam(raw: unknown, fallback: number, min: number, max?: number): number {
  const value = typeof raw === "string" ? Number.parseInt(raw, 10) : Number.NaN;
  if (!Number.isFinite(value)) {
    return fallback;
  }
  const clampedMin = Math.max(min, value);
  return max !== undefined ? Math.min(clampedMin, max) : clampedMin;
}

/**
 * Registers the strictly read-only workflow audit timeline endpoint.
 * Intentionally does NOT register PUT, PATCH, or DELETE routes.
 */
export function registerWorkflowAuditRoutes(
  ctx: CoreModuleContext,
  store: WorkflowAuditStore | null
): void {
  ctx.adminRoutes.get(
    "/content/:contentId/audit",
    async (req) => {
      if (!store) {
        throw new ModuleRouteError(503, "Database is unavailable for workflow module");
      }

      const contentId = req.params.contentId;
      if (!contentId || !validateUuid(contentId)) {
        throw new ModuleRouteError(400, "Invalid content ID", "INVALID_CONTENT_ID");
      }

      const content = await store.getContentAuthor(contentId);
      if (!content) {
        throw new ModuleRouteError(404, "Content not found", "CONTENT_NOT_FOUND");
      }

      if (req.user.role === "author" && content.authorId !== req.user.id) {
        throw new ModuleRouteError(
          403,
          "Authors can only view audit logs for their own content",
          "FORBIDDEN"
        );
      }

      const limit = parsePaginationParam(req.query.limit, 50, 1, 200);
      const offset = parsePaginationParam(req.query.offset, 0, 0);

      const entries = await store.listByContentId(contentId, { limit, offset });
      const userIds = Array.from(
        new Set(
          entries
            .filter((entry) => entry.actorType === "user" && Boolean(entry.actorId))
            .map((entry) => entry.actorId as string)
        )
      );

      const actorRows = await store.getUsersByIds(userIds);
      const usersById = new Map(actorRows.map((user) => [user.id, user]));

      return {
        items: hydrateWorkflowAuditEntries(entries, usersById),
        limit,
        offset
      };
    },
    { allowedRoles: ["admin", "editor", "author"] }
  );
}
