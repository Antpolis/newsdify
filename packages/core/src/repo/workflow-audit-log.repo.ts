import { Inject, Service } from "@tsed/di";
import { desc, eq } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { NEWSDIFY_DB, type NewsdifyDatabase } from "../db/client.ts";
import { WorkflowAuditLogsSchema } from "../db/schema/workflow-audit-logs.schema.ts";
import type { WorkflowAuditLogDto } from "../dto/workflow.dto.ts";

export interface AppendWorkflowAuditLogInput {
  contentId: string;
  actorId?: string | null;
  actorType: "user" | "system";
  action: string;
  fromStatus?: string | null;
  toStatus?: string | null;
  metadata?: Record<string, unknown>;
}

export interface ListWorkflowAuditLogsOptions {
  limit?: number;
  offset?: number;
}

function toDto(row: typeof WorkflowAuditLogsSchema.$inferSelect): WorkflowAuditLogDto {
  return {
    id: row.id,
    contentId: row.contentId,
    actorId: row.actorId,
    actorType: row.actorType as "user" | "system",
    action: row.action,
    fromStatus: row.fromStatus,
    toStatus: row.toStatus,
    metadata: (row.metadata ?? {}) as Record<string, unknown>,
    createdAt: row.createdAt.toISOString()
  };
}

/**
 * Strictly append-only repository for editorial workflow audit logs.
 * Intentionally does NOT expose update or delete methods.
 */
@Service()
export class WorkflowAuditLogRepository {
  constructor(@Inject(NEWSDIFY_DB) private readonly db: NewsdifyDatabase) {}

  async append(input: AppendWorkflowAuditLogInput): Promise<WorkflowAuditLogDto> {
    const id = uuidv7();
    const createdAt = new Date();
    const [row] = await this.db
      .insert(WorkflowAuditLogsSchema)
      .values({
        id,
        contentId: input.contentId,
        actorId: input.actorId ?? null,
        actorType: input.actorType,
        action: input.action,
        fromStatus: input.fromStatus ?? null,
        toStatus: input.toStatus ?? null,
        metadata: input.metadata ?? {},
        createdAt
      })
      .returning();

    return toDto(row);
  }

  async listByContentId(
    contentId: string,
    options: ListWorkflowAuditLogsOptions = {}
  ): Promise<WorkflowAuditLogDto[]> {
    const limit = Math.max(1, Math.min(options.limit ?? 50, 200));
    const offset = Math.max(0, options.offset ?? 0);

    const rows = await this.db
      .select()
      .from(WorkflowAuditLogsSchema)
      .where(eq(WorkflowAuditLogsSchema.contentId, contentId))
      .orderBy(desc(WorkflowAuditLogsSchema.createdAt))
      .limit(limit)
      .offset(offset);

    return rows.map(toDto);
  }
}
