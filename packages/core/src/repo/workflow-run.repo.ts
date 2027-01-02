import { Inject, Service } from "@tsed/di";
import { and, count, desc, eq, sql } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { NEWSDIFY_DB, type NewsdifyDatabase } from "../db/client.ts";
import { WorkflowRunsSchema } from "../db/schema/workflow-runs.schema.ts";
import type { WorkflowRunDto } from "../dto/workflow-engine.dto.ts";
import { BaseRepository } from "./base.repo.ts";

export interface CreateWorkflowRunInput {
  definitionId: string | null;
  definitionVersion: number;
  graphSnapshot: Record<string, unknown>;
  triggerSource: WorkflowRunDto["triggerSource"];
  dedupeKey?: string | null;
  status?: WorkflowRunDto["status"];
  currentNodeId?: string | null;
  context?: Record<string, unknown>;
  contentId?: string | null;
  assignedTo?: string | null;
  stepCount?: number;
  lastError?: string | null;
}

export interface ListWorkflowRunsOptions {
  status?: WorkflowRunDto["status"];
  definitionId?: string;
  assignedTo?: string;
  limit?: number;
  offset?: number;
}

export interface ListWorkflowRunsResult {
  items: WorkflowRunDto[];
  total: number;
  limit: number;
  offset: number;
}

export interface UpdateWorkflowRunStateInput {
  status?: WorkflowRunDto["status"];
  currentNodeId?: string | null;
  context?: Record<string, unknown>;
  stepCount?: number;
  contentId?: string | null;
  assignedTo?: string | null;
  lastError?: string | null;
  completedAt?: Date | null;
}

function toDto(row: typeof WorkflowRunsSchema.$inferSelect): WorkflowRunDto {
  return {
    id: row.id,
    definitionId: row.definitionId,
    definitionVersion: row.definitionVersion,
    graphSnapshot: (row.graphSnapshot ?? {}) as Record<string, unknown>,
    triggerSource: row.triggerSource as WorkflowRunDto["triggerSource"],
    dedupeKey: row.dedupeKey,
    status: row.status as WorkflowRunDto["status"],
    currentNodeId: row.currentNodeId,
    context: (row.context ?? {}) as Record<string, unknown>,
    contentId: row.contentId,
    assignedTo: row.assignedTo,
    stepCount: row.stepCount,
    lastError: row.lastError,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    completedAt: row.completedAt ? row.completedAt.toISOString() : null
  };
}

@Service()
export class WorkflowRunRepository extends BaseRepository<WorkflowRunDto> {
  constructor(@Inject(NEWSDIFY_DB) private readonly db: NewsdifyDatabase) {
    super();
  }

  override async create(input: CreateWorkflowRunInput): Promise<WorkflowRunDto> {
    const id = uuidv7();
    const now = new Date();
    const values = {
      id,
      definitionId: input.definitionId,
      definitionVersion: input.definitionVersion,
      graphSnapshot: input.graphSnapshot,
      triggerSource: input.triggerSource,
      dedupeKey: input.dedupeKey ?? null,
      status: input.status ?? "pending",
      currentNodeId: input.currentNodeId ?? null,
      context: input.context ?? {},
      contentId: input.contentId ?? null,
      assignedTo: input.assignedTo ?? null,
      stepCount: input.stepCount ?? 0,
      lastError: input.lastError ?? null,
      createdAt: now,
      updatedAt: now,
      completedAt: null
    };

    const insertQuery = this.db.insert(WorkflowRunsSchema).values(values);

    if (input.dedupeKey) {
      const [row] = await insertQuery
        .onConflictDoNothing({ target: WorkflowRunsSchema.dedupeKey })
        .returning();

      if (row) {
        return toDto(row);
      }

      const existing = await this.findByDedupeKey(input.dedupeKey);
      if (existing) {
        return existing;
      }
      throw new Error(`Failed to create or load workflow run for dedupeKey '${input.dedupeKey}'.`);
    }

    const [row] = await insertQuery.returning();
    return toDto(row);
  }

  override async getById(id: string): Promise<WorkflowRunDto | null> {
    const [row] = await this.db
      .select()
      .from(WorkflowRunsSchema)
      .where(eq(WorkflowRunsSchema.id, id))
      .limit(1);

    return row ? toDto(row) : null;
  }

  async findByDedupeKey(dedupeKey: string): Promise<WorkflowRunDto | null> {
    const [row] = await this.db
      .select()
      .from(WorkflowRunsSchema)
      .where(eq(WorkflowRunsSchema.dedupeKey, dedupeKey))
      .limit(1);

    return row ? toDto(row) : null;
  }

  async list(options: ListWorkflowRunsOptions = {}): Promise<ListWorkflowRunsResult> {
    const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
    const offset = Math.max(options.offset ?? 0, 0);
    const conditions = [];

    if (options.status !== undefined) {
      conditions.push(eq(WorkflowRunsSchema.status, options.status));
    }
    if (options.definitionId !== undefined) {
      conditions.push(eq(WorkflowRunsSchema.definitionId, options.definitionId));
    }
    if (options.assignedTo !== undefined) {
      conditions.push(eq(WorkflowRunsSchema.assignedTo, options.assignedTo));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const countQuery = this.db.select({ total: count() }).from(WorkflowRunsSchema);
    const [countRow] = whereClause ? await countQuery.where(whereClause) : await countQuery;

    const selectQuery = this.db.select().from(WorkflowRunsSchema);
    const rows = await (whereClause ? selectQuery.where(whereClause) : selectQuery)
      .orderBy(desc(WorkflowRunsSchema.updatedAt))
      .limit(limit)
      .offset(offset);

    return {
      items: rows.map(toDto),
      total: Number(countRow?.total ?? 0),
      limit,
      offset
    };
  }

  async claimNextPending(): Promise<WorkflowRunDto | null> {
    const now = new Date();
    const [row] = await this.db
      .update(WorkflowRunsSchema)
      .set({
        status: "running",
        updatedAt: now
      })
      .where(
        sql`${WorkflowRunsSchema.id} = (
          SELECT ${WorkflowRunsSchema.id}
          FROM ${WorkflowRunsSchema}
          WHERE ${WorkflowRunsSchema.status} = 'pending'
          ORDER BY ${WorkflowRunsSchema.createdAt} ASC
          LIMIT 1
          FOR UPDATE SKIP LOCKED
        )`
      )
      .returning();

    return row ? toDto(row) : null;
  }

  async updateState(
    id: string,
    input: UpdateWorkflowRunStateInput
  ): Promise<WorkflowRunDto | null> {
    const setValues: Record<string, unknown> = {
      updatedAt: new Date()
    };

    if (input.status !== undefined) setValues.status = input.status;
    if (input.currentNodeId !== undefined) setValues.currentNodeId = input.currentNodeId;
    if (input.context !== undefined) setValues.context = input.context;
    if (input.stepCount !== undefined) setValues.stepCount = input.stepCount;
    if (input.contentId !== undefined) setValues.contentId = input.contentId;
    if (input.assignedTo !== undefined) setValues.assignedTo = input.assignedTo;
    if (input.lastError !== undefined) setValues.lastError = input.lastError;
    if (input.completedAt !== undefined) setValues.completedAt = input.completedAt;

    const [row] = await this.db
      .update(WorkflowRunsSchema)
      .set(setValues)
      .where(eq(WorkflowRunsSchema.id, id))
      .returning();

    return row ? toDto(row) : null;
  }
}
