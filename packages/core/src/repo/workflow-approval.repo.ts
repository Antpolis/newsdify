import { Inject, Service } from "@tsed/di";
import { and, count, eq, max } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { NEWSDIFY_DB, type NewsdifyDatabase } from "../db/client.ts";
import { WorkflowApprovalsSchema } from "../db/schema/workflow-approvals.schema.ts";
import type { WorkflowApprovalDto } from "../dto/workflow.dto.ts";
import { BaseRepository } from "./base.repo.ts";

export interface RecordWorkflowApprovalInput {
  contentId: string;
  cycleNumber: number;
  approverId: string;
  decision: "approved" | "changes_requested";
  note?: string | null;
}

function toDto(row: typeof WorkflowApprovalsSchema.$inferSelect): WorkflowApprovalDto {
  return {
    id: row.id,
    contentId: row.contentId,
    cycleNumber: row.cycleNumber,
    approverId: row.approverId,
    decision: row.decision as WorkflowApprovalDto["decision"],
    note: row.note,
    createdAt: row.createdAt.toISOString()
  };
}

@Service()
export class WorkflowApprovalRepository extends BaseRepository<WorkflowApprovalDto> {
  constructor(@Inject(NEWSDIFY_DB) private readonly db: NewsdifyDatabase) {
    super();
  }

  async recordVote(input: RecordWorkflowApprovalInput): Promise<WorkflowApprovalDto> {
    const id = uuidv7();
    const createdAt = new Date();
    const [row] = await this.db
      .insert(WorkflowApprovalsSchema)
      .values({
        id,
        contentId: input.contentId,
        cycleNumber: input.cycleNumber,
        approverId: input.approverId,
        decision: input.decision,
        note: input.note ?? null,
        createdAt
      })
      .onConflictDoUpdate({
        target: [
          WorkflowApprovalsSchema.contentId,
          WorkflowApprovalsSchema.cycleNumber,
          WorkflowApprovalsSchema.approverId
        ],
        set: {
          decision: input.decision,
          note: input.note ?? null,
          createdAt
        }
      })
      .returning();

    return toDto(row);
  }

  async listByCycle(contentId: string, cycleNumber: number): Promise<WorkflowApprovalDto[]> {
    const rows = await this.db
      .select()
      .from(WorkflowApprovalsSchema)
      .where(
        and(
          eq(WorkflowApprovalsSchema.contentId, contentId),
          eq(WorkflowApprovalsSchema.cycleNumber, cycleNumber)
        )
      );

    return rows.map(toDto);
  }

  async getLatestCycleNumber(contentId: string): Promise<number> {
    const [row] = await this.db
      .select({ latestCycle: max(WorkflowApprovalsSchema.cycleNumber) })
      .from(WorkflowApprovalsSchema)
      .where(eq(WorkflowApprovalsSchema.contentId, contentId));

    return row?.latestCycle ?? 0;
  }

  async countApprovedInCycle(contentId: string, cycleNumber: number): Promise<number> {
    const [row] = await this.db
      .select({ total: count() })
      .from(WorkflowApprovalsSchema)
      .where(
        and(
          eq(WorkflowApprovalsSchema.contentId, contentId),
          eq(WorkflowApprovalsSchema.cycleNumber, cycleNumber),
          eq(WorkflowApprovalsSchema.decision, "approved")
        )
      );

    return Number(row?.total ?? 0);
  }
}
