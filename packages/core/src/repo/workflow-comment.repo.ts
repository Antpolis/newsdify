import { Inject, Service } from "@tsed/di";
import { asc, eq } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { NEWSDIFY_DB, type NewsdifyDatabase } from "../db/client.ts";
import { WorkflowCommentsSchema } from "../db/schema/workflow-comments.schema.ts";
import type { WorkflowCommentDto } from "../dto/workflow.dto.ts";
import { BaseRepository } from "./base.repo.ts";

export interface CreateWorkflowCommentInput {
  contentId: string;
  parentId?: string | null;
  authorId?: string | null;
  kind?: "comment" | "changes_requested" | "approved";
  body: string;
}

function toDto(row: typeof WorkflowCommentsSchema.$inferSelect): WorkflowCommentDto {
  return {
    id: row.id,
    contentId: row.contentId,
    parentId: row.parentId,
    authorId: row.authorId,
    kind: row.kind as WorkflowCommentDto["kind"],
    body: row.body,
    resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
    resolvedBy: row.resolvedBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  };
}

@Service()
export class WorkflowCommentRepository extends BaseRepository<WorkflowCommentDto> {
  constructor(@Inject(NEWSDIFY_DB) private readonly db: NewsdifyDatabase) {
    super();
  }

  override async create(input: CreateWorkflowCommentInput): Promise<WorkflowCommentDto> {
    const id = uuidv7();
    const now = new Date();
    const [row] = await this.db
      .insert(WorkflowCommentsSchema)
      .values({
        id,
        contentId: input.contentId,
        parentId: input.parentId ?? null,
        authorId: input.authorId ?? null,
        kind: input.kind ?? "comment",
        body: input.body,
        resolvedAt: null,
        resolvedBy: null,
        createdAt: now,
        updatedAt: now
      })
      .returning();

    return toDto(row);
  }

  override async getById(id: string): Promise<WorkflowCommentDto | null> {
    const [row] = await this.db
      .select()
      .from(WorkflowCommentsSchema)
      .where(eq(WorkflowCommentsSchema.id, id))
      .limit(1);

    return row ? toDto(row) : null;
  }

  async listByContentId(contentId: string): Promise<WorkflowCommentDto[]> {
    const rows = await this.db
      .select()
      .from(WorkflowCommentsSchema)
      .where(eq(WorkflowCommentsSchema.contentId, contentId))
      .orderBy(asc(WorkflowCommentsSchema.createdAt));

    return rows.map(toDto);
  }

  async setResolved(
    id: string,
    resolved: boolean,
    resolvedBy: string | null
  ): Promise<WorkflowCommentDto | null> {
    const now = new Date();
    const [row] = await this.db
      .update(WorkflowCommentsSchema)
      .set({
        resolvedAt: resolved ? now : null,
        resolvedBy: resolved ? resolvedBy : null,
        updatedAt: now
      })
      .where(eq(WorkflowCommentsSchema.id, id))
      .returning();

    return row ? toDto(row) : null;
  }

  async listParticipantIds(contentId: string): Promise<string[]> {
    const rows = await this.db
      .selectDistinct({ authorId: WorkflowCommentsSchema.authorId })
      .from(WorkflowCommentsSchema)
      .where(eq(WorkflowCommentsSchema.contentId, contentId));

    return rows
      .map((row) => row.authorId)
      .filter((id): id is string => typeof id === "string" && id.length > 0);
  }
}
