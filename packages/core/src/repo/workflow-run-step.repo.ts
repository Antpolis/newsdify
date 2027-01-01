import { Inject, Service } from "@tsed/di";
import { asc, eq } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { NEWSDIFY_DB, type NewsdifyDatabase } from "../db/client.ts";
import { WorkflowRunStepsSchema } from "../db/schema/workflow-run-steps.schema.ts";
import type { WorkflowRunStepDto } from "../dto/workflow-engine.dto.ts";
import { BaseRepository } from "./base.repo.ts";

export interface CreateWorkflowRunStepInput {
  runId: string;
  nodeId: string;
  nodeType: WorkflowRunStepDto["nodeType"];
  status?: WorkflowRunStepDto["status"];
  input?: Record<string, unknown>;
  output?: Record<string, unknown>;
  error?: string | null;
  actorId?: string | null;
  startedAt?: Date;
}

function toDto(row: typeof WorkflowRunStepsSchema.$inferSelect): WorkflowRunStepDto {
  return {
    id: row.id,
    runId: row.runId,
    nodeId: row.nodeId,
    nodeType: row.nodeType as WorkflowRunStepDto["nodeType"],
    status: row.status as WorkflowRunStepDto["status"],
    input: (row.input ?? {}) as Record<string, unknown>,
    output: (row.output ?? {}) as Record<string, unknown>,
    error: row.error,
    actorId: row.actorId,
    startedAt: row.startedAt.toISOString(),
    completedAt: row.completedAt ? row.completedAt.toISOString() : null
  };
}

@Service()
export class WorkflowRunStepRepository extends BaseRepository<WorkflowRunStepDto> {
  constructor(@Inject(NEWSDIFY_DB) private readonly db: NewsdifyDatabase) {
    super();
  }

  override async create(input: CreateWorkflowRunStepInput): Promise<WorkflowRunStepDto> {
    const id = uuidv7();
    const [row] = await this.db
      .insert(WorkflowRunStepsSchema)
      .values({
        id,
        runId: input.runId,
        nodeId: input.nodeId,
        nodeType: input.nodeType,
        status: input.status ?? "running",
        input: input.input ?? {},
        output: input.output ?? {},
        error: input.error ?? null,
        actorId: input.actorId ?? null,
        startedAt: input.startedAt ?? new Date(),
        completedAt: null
      })
      .returning();

    return toDto(row);
  }

  async completeStep(
    id: string,
    output: Record<string, unknown>,
    completedAt: Date = new Date()
  ): Promise<WorkflowRunStepDto | null> {
    const [row] = await this.db
      .update(WorkflowRunStepsSchema)
      .set({
        status: "completed",
        output,
        error: null,
        completedAt
      })
      .where(eq(WorkflowRunStepsSchema.id, id))
      .returning();

    return row ? toDto(row) : null;
  }

  async failStep(
    id: string,
    error: string,
    output: Record<string, unknown> = {},
    completedAt: Date = new Date()
  ): Promise<WorkflowRunStepDto | null> {
    const [row] = await this.db
      .update(WorkflowRunStepsSchema)
      .set({
        status: "failed",
        error,
        output,
        completedAt
      })
      .where(eq(WorkflowRunStepsSchema.id, id))
      .returning();

    return row ? toDto(row) : null;
  }

  async listByRunId(runId: string): Promise<WorkflowRunStepDto[]> {
    const rows = await this.db
      .select()
      .from(WorkflowRunStepsSchema)
      .where(eq(WorkflowRunStepsSchema.runId, runId))
      .orderBy(asc(WorkflowRunStepsSchema.startedAt));

    return rows.map(toDto);
  }
}
