import { Inject, Service } from "@tsed/di";
import { and, asc, eq, sql } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { NEWSDIFY_DB, type NewsdifyDatabase } from "../db/client.ts";
import { WorkflowDefinitionsSchema } from "../db/schema/workflow-definitions.schema.ts";
import type { WorkflowDefinitionDto } from "../dto/workflow-engine.dto.ts";
import { BaseRepository } from "./base.repo.ts";

export interface CreateWorkflowDefinitionInput {
  slug: string;
  name: string;
  description?: string;
  isTemplate?: boolean;
  enabled?: boolean;
  version?: number;
  graph: Record<string, unknown>;
  createdBy?: string | null;
}

export interface UpdateWorkflowDefinitionInput {
  slug?: string;
  name?: string;
  description?: string;
  isTemplate?: boolean;
  enabled?: boolean;
  graph?: Record<string, unknown>;
}

export interface ListWorkflowDefinitionsOptions {
  enabled?: boolean;
  isTemplate?: boolean;
}

function toDto(row: typeof WorkflowDefinitionsSchema.$inferSelect): WorkflowDefinitionDto {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    isTemplate: row.isTemplate,
    enabled: row.enabled,
    version: row.version,
    graph: (row.graph ?? {}) as Record<string, unknown>,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  };
}

@Service()
export class WorkflowDefinitionRepository extends BaseRepository<WorkflowDefinitionDto> {
  constructor(@Inject(NEWSDIFY_DB) private readonly db: NewsdifyDatabase) {
    super();
  }

  override async create(input: CreateWorkflowDefinitionInput): Promise<WorkflowDefinitionDto> {
    const id = uuidv7();
    const now = new Date();
    const [row] = await this.db
      .insert(WorkflowDefinitionsSchema)
      .values({
        id,
        slug: input.slug,
        name: input.name,
        description: input.description ?? "",
        isTemplate: input.isTemplate ?? false,
        enabled: input.enabled ?? false,
        version: input.version ?? 1,
        graph: input.graph,
        createdBy: input.createdBy ?? null,
        createdAt: now,
        updatedAt: now
      })
      .returning();

    return toDto(row);
  }

  override async getById(id: string): Promise<WorkflowDefinitionDto | null> {
    const [row] = await this.db
      .select()
      .from(WorkflowDefinitionsSchema)
      .where(eq(WorkflowDefinitionsSchema.id, id))
      .limit(1);

    return row ? toDto(row) : null;
  }

  async getBySlug(slug: string): Promise<WorkflowDefinitionDto | null> {
    const [row] = await this.db
      .select()
      .from(WorkflowDefinitionsSchema)
      .where(eq(WorkflowDefinitionsSchema.slug, slug))
      .limit(1);

    return row ? toDto(row) : null;
  }

  async list(options: ListWorkflowDefinitionsOptions = {}): Promise<WorkflowDefinitionDto[]> {
    const conditions = [];
    if (options.enabled !== undefined) {
      conditions.push(eq(WorkflowDefinitionsSchema.enabled, options.enabled));
    }
    if (options.isTemplate !== undefined) {
      conditions.push(eq(WorkflowDefinitionsSchema.isTemplate, options.isTemplate));
    }

    const baseQuery = this.db.select().from(WorkflowDefinitionsSchema);
    const rows =
      conditions.length > 0
        ? await baseQuery
            .where(and(...conditions))
            .orderBy(asc(WorkflowDefinitionsSchema.name))
        : await baseQuery.orderBy(asc(WorkflowDefinitionsSchema.name));

    return rows.map(toDto);
  }

  async listEnabled(): Promise<WorkflowDefinitionDto[]> {
    const rows = await this.db
      .select()
      .from(WorkflowDefinitionsSchema)
      .where(
        and(
          eq(WorkflowDefinitionsSchema.enabled, true),
          eq(WorkflowDefinitionsSchema.isTemplate, false)
        )
      )
      .orderBy(asc(WorkflowDefinitionsSchema.name));

    return rows.map(toDto);
  }

  override async updateById(
    id: string,
    input: UpdateWorkflowDefinitionInput
  ): Promise<WorkflowDefinitionDto | null> {
    const setValues: Record<string, unknown> = {
      updatedAt: new Date(),
      version: sql`${WorkflowDefinitionsSchema.version} + 1`
    };

    if (input.slug !== undefined) setValues.slug = input.slug;
    if (input.name !== undefined) setValues.name = input.name;
    if (input.description !== undefined) setValues.description = input.description;
    if (input.isTemplate !== undefined) setValues.isTemplate = input.isTemplate;
    if (input.enabled !== undefined) setValues.enabled = input.enabled;
    if (input.graph !== undefined) setValues.graph = input.graph;

    const [row] = await this.db
      .update(WorkflowDefinitionsSchema)
      .set(setValues)
      .where(eq(WorkflowDefinitionsSchema.id, id))
      .returning();

    return row ? toDto(row) : null;
  }

  override async deleteById(id: string): Promise<boolean> {
    const [row] = await this.db
      .delete(WorkflowDefinitionsSchema)
      .where(eq(WorkflowDefinitionsSchema.id, id))
      .returning({ id: WorkflowDefinitionsSchema.id });

    return Boolean(row);
  }
}
