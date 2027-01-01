import { Inject, Service } from "@tsed/di";
import { asc, eq } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { NEWSDIFY_DB, type NewsdifyDatabase } from "../db/client.ts";
import { WorkflowReferencesSchema } from "../db/schema/workflow-references.schema.ts";
import type { WorkflowReferenceDto } from "../dto/workflow.dto.ts";
import { BaseRepository } from "./base.repo.ts";

export interface CreateWorkflowReferenceInput {
  contentId: string;
  kind: "url" | "media";
  url?: string | null;
  mediaId?: string | null;
  title: string;
  note?: string;
  createdBy?: string | null;
}

function toDto(row: typeof WorkflowReferencesSchema.$inferSelect): WorkflowReferenceDto {
  return {
    id: row.id,
    contentId: row.contentId,
    kind: row.kind as WorkflowReferenceDto["kind"],
    url: row.url,
    mediaId: row.mediaId,
    title: row.title,
    note: row.note,
    source: row.source as "manual",
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString()
  };
}

@Service()
export class WorkflowReferenceRepository extends BaseRepository<WorkflowReferenceDto> {
  constructor(@Inject(NEWSDIFY_DB) private readonly db: NewsdifyDatabase) {
    super();
  }

  override async create(input: CreateWorkflowReferenceInput): Promise<WorkflowReferenceDto> {
    const id = uuidv7();
    const createdAt = new Date();
    const [row] = await this.db
      .insert(WorkflowReferencesSchema)
      .values({
        id,
        contentId: input.contentId,
        kind: input.kind,
        url: input.url ?? null,
        mediaId: input.mediaId ?? null,
        title: input.title,
        note: input.note ?? "",
        source: "manual",
        createdBy: input.createdBy ?? null,
        createdAt
      })
      .returning();

    return toDto(row);
  }

  override async getById(id: string): Promise<WorkflowReferenceDto | null> {
    const [row] = await this.db
      .select()
      .from(WorkflowReferencesSchema)
      .where(eq(WorkflowReferencesSchema.id, id))
      .limit(1);

    return row ? toDto(row) : null;
  }

  async listByContentId(contentId: string): Promise<WorkflowReferenceDto[]> {
    const rows = await this.db
      .select()
      .from(WorkflowReferencesSchema)
      .where(eq(WorkflowReferencesSchema.contentId, contentId))
      .orderBy(asc(WorkflowReferencesSchema.createdAt));

    return rows.map(toDto);
  }

  override async deleteById(id: string): Promise<boolean> {
    const rows = await this.db
      .delete(WorkflowReferencesSchema)
      .where(eq(WorkflowReferencesSchema.id, id))
      .returning({ id: WorkflowReferencesSchema.id });

    return rows.length > 0;
  }
}
