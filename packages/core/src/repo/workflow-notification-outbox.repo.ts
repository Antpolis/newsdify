import { Inject, Service } from "@tsed/di";
import { and, asc, eq, inArray, lte } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { NEWSDIFY_DB, type NewsdifyDatabase } from "../db/client.ts";
import { WorkflowNotificationsSchema } from "../db/schema/workflow-notifications.schema.ts";
import type { WorkflowNotificationDto } from "../dto/workflow.dto.ts";
import { BaseRepository } from "./base.repo.ts";

export interface EnqueueWorkflowNotificationInput {
  contentId?: string | null;
  eventType: string;
  recipientEmail: string;
  subject: string;
  bodyText: string;
  maxAttempts?: number;
  nextAttemptAt?: Date;
}

function toDto(row: typeof WorkflowNotificationsSchema.$inferSelect): WorkflowNotificationDto {
  return {
    id: row.id,
    contentId: row.contentId,
    eventType: row.eventType,
    recipientEmail: row.recipientEmail,
    subject: row.subject,
    bodyText: row.bodyText,
    status: row.status as WorkflowNotificationDto["status"],
    attempts: row.attempts,
    maxAttempts: row.maxAttempts,
    nextAttemptAt: row.nextAttemptAt.toISOString(),
    lastError: row.lastError,
    sentAt: row.sentAt ? row.sentAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  };
}

@Service()
export class WorkflowNotificationOutboxRepository extends BaseRepository<WorkflowNotificationDto> {
  constructor(@Inject(NEWSDIFY_DB) private readonly db: NewsdifyDatabase) {
    super();
  }

  async enqueue(input: EnqueueWorkflowNotificationInput): Promise<WorkflowNotificationDto> {
    const id = uuidv7();
    const now = new Date();
    const [row] = await this.db
      .insert(WorkflowNotificationsSchema)
      .values({
        id,
        contentId: input.contentId ?? null,
        eventType: input.eventType,
        recipientEmail: input.recipientEmail,
        subject: input.subject,
        bodyText: input.bodyText,
        status: "pending",
        attempts: 0,
        maxAttempts: Math.max(1, input.maxAttempts ?? 5),
        nextAttemptAt: input.nextAttemptAt ?? now,
        lastError: null,
        sentAt: null,
        createdAt: now,
        updatedAt: now
      })
      .returning();

    return toDto(row);
  }

  override async getById(id: string): Promise<WorkflowNotificationDto | null> {
    const [row] = await this.db
      .select()
      .from(WorkflowNotificationsSchema)
      .where(eq(WorkflowNotificationsSchema.id, id))
      .limit(1);

    return row ? toDto(row) : null;
  }

  /**
   * Atomically claim a batch of due pending notifications by transitioning them to `sending`.
   */
  async claimDueBatch(limit = 20, now = new Date()): Promise<WorkflowNotificationDto[]> {
    const batchSize = Math.max(1, Math.min(limit, 100));

    return this.db.transaction(async (tx) => {
      const due = await tx
        .select({ id: WorkflowNotificationsSchema.id })
        .from(WorkflowNotificationsSchema)
        .where(
          and(
            eq(WorkflowNotificationsSchema.status, "pending"),
            lte(WorkflowNotificationsSchema.nextAttemptAt, now)
          )
        )
        .orderBy(asc(WorkflowNotificationsSchema.nextAttemptAt))
        .limit(batchSize)
        .for("update", { skipLocked: true });

      if (due.length === 0) {
        return [];
      }

      const ids = due.map((row) => row.id);
      const updated = await tx
        .update(WorkflowNotificationsSchema)
        .set({
          status: "sending",
          updatedAt: now
        })
        .where(inArray(WorkflowNotificationsSchema.id, ids))
        .returning();

      return updated.map(toDto);
    });
  }

  async markSent(id: string, now = new Date()): Promise<WorkflowNotificationDto | null> {
    const [row] = await this.db
      .update(WorkflowNotificationsSchema)
      .set({
        status: "sent",
        sentAt: now,
        lastError: null,
        updatedAt: now
      })
      .where(eq(WorkflowNotificationsSchema.id, id))
      .returning();

    return row ? toDto(row) : null;
  }

  async markRetryOrFailed(
    id: string,
    errorMessage: string,
    retryDelayMs = 60_000,
    now = new Date()
  ): Promise<WorkflowNotificationDto | null> {
    const current = await this.getById(id);
    if (!current) {
      return null;
    }

    const nextAttempts = current.attempts + 1;
    const exhausted = nextAttempts >= current.maxAttempts;
    const [row] = await this.db
      .update(WorkflowNotificationsSchema)
      .set({
        status: exhausted ? "failed" : "pending",
        attempts: nextAttempts,
        nextAttemptAt: exhausted ? new Date(current.nextAttemptAt) : new Date(now.getTime() + retryDelayMs),
        lastError: errorMessage,
        updatedAt: now
      })
      .where(eq(WorkflowNotificationsSchema.id, id))
      .returning();

    return row ? toDto(row) : null;
  }
}
