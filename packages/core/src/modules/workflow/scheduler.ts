import { sql } from "drizzle-orm";
import type { CoreModuleContext } from "../../interfaces/index.js";
import { recordWorkflowAuditEvent, type WorkflowAuditStore } from "./audit.js";

export const WORKFLOW_SCHEDULER_POLL_INTERVAL_MS = 30_000;
export const WORKFLOW_SCHEDULER_ADVISORY_LOCK_ID = 8_240_120_013;

export interface SchedulerAdvisoryLock {
  tryLock(): Promise<boolean>;
  unlock(): Promise<void>;
}

export interface ScheduledPublishContentRow {
  id: string;
  status: string;
  publishedAt: Date | null;
  updatedAt: Date | null;
  type?: string | null;
  slug?: string | null;
  title?: string | null;
  authorId?: string | null;
}

export interface RunScheduledPublishTickOptions {
  ctx: CoreModuleContext;
  auditStore: Pick<WorkflowAuditStore, "append"> | null;
  advisoryLock?: SchedulerAdvisoryLock;
  publishDueContents?: (now: Date) => Promise<ScheduledPublishContentRow[]>;
  now?: Date;
}

export interface ScheduledPublishTickResult {
  skipped: boolean;
  reason?: "disabled" | "no_db" | "locked";
  published: number;
  contentIds: string[];
}

export interface StartWorkflowSchedulerOptions {
  ctx: CoreModuleContext;
  auditStore: Pick<WorkflowAuditStore, "append"> | null;
  intervalMs?: number;
  advisoryLock?: SchedulerAdvisoryLock;
  publishDueContents?: (now: Date) => Promise<ScheduledPublishContentRow[]>;
}

function createPgAdvisoryLock(ctx: CoreModuleContext): SchedulerAdvisoryLock {
  return {
    async tryLock(): Promise<boolean> {
      if (!ctx.db) {
        return false;
      }
      const result = await ctx.db.execute(
        sql`SELECT pg_try_advisory_lock(${WORKFLOW_SCHEDULER_ADVISORY_LOCK_ID}) AS locked`
      );
      const row = (result as { rows?: Array<{ locked?: boolean }> }).rows?.[0];
      return Boolean(row?.locked);
    },
    async unlock(): Promise<void> {
      if (!ctx.db) {
        return;
      }
      await ctx.db.execute(sql`SELECT pg_advisory_unlock(${WORKFLOW_SCHEDULER_ADVISORY_LOCK_ID})`);
    }
  };
}

function normalizeDate(value: unknown): Date | null {
  if (value instanceof Date) {
    return value;
  }
  if (typeof value === "string" || typeof value === "number") {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

async function publishDueContentsFromDb(ctx: CoreModuleContext): Promise<ScheduledPublishContentRow[]> {
  if (!ctx.db) {
    return [];
  }
  const result = await ctx.db.execute(sql`
    UPDATE contents
    SET status = 'published', updated_at = NOW()
    WHERE status = 'scheduled'
      AND published_at IS NOT NULL
      AND published_at <= NOW()
    RETURNING
      id,
      status,
      published_at AS "publishedAt",
      updated_at AS "updatedAt",
      type,
      slug,
      title,
      author_id AS "authorId"
  `);

  const rows = (result as { rows?: Array<Record<string, unknown>> }).rows ?? [];
  return rows.map((row) => ({
    id: String(row.id),
    status: String(row.status),
    publishedAt: normalizeDate(row.publishedAt),
    updatedAt: normalizeDate(row.updatedAt),
    type: typeof row.type === "string" ? row.type : null,
    slug: typeof row.slug === "string" ? row.slug : null,
    title: typeof row.title === "string" ? row.title : null,
    authorId: typeof row.authorId === "string" ? row.authorId : null
  }));
}

export async function runScheduledPublishTick(
  options: RunScheduledPublishTickOptions
): Promise<ScheduledPublishTickResult> {
  const { ctx, auditStore, now = new Date() } = options;
  const empty: ScheduledPublishTickResult = {
    skipped: false,
    published: 0,
    contentIds: []
  };

  if (!ctx.isEnabled()) {
    return { ...empty, skipped: true, reason: "disabled" };
  }

  if (!options.publishDueContents && !ctx.db) {
    return { ...empty, skipped: true, reason: "no_db" };
  }

  const lock = options.advisoryLock ?? createPgAdvisoryLock(ctx);
  const locked = await lock.tryLock();
  if (!locked) {
    return { ...empty, skipped: true, reason: "locked" };
  }

  try {
    const publishedRows = options.publishDueContents
      ? await options.publishDueContents(now)
      : await publishDueContentsFromDb(ctx);

    const contentIds: string[] = [];
    for (const row of publishedRows) {
      contentIds.push(row.id);

      if (auditStore) {
        await recordWorkflowAuditEvent(auditStore, {
          contentId: row.id,
          actorType: "system",
          actorId: null,
          action: "auto_published",
          fromStatus: "scheduled",
          toStatus: "published",
          metadata: {
            publishedAt: row.publishedAt?.toISOString() ?? null
          }
        });
      }

      await ctx.events.emit("content.updated", {
        contentId: row.id,
        status: "published",
        previousStatus: "scheduled",
        publishedAt: row.publishedAt
      });

      await ctx.events.emit("workflow.transition", {
        contentId: row.id,
        action: "auto_published",
        actorType: "system",
        actorId: null,
        fromStatus: "scheduled",
        toStatus: "published",
        publishedAt: row.publishedAt
      });

      ctx.logger.info("workflow.scheduler.published", {
        contentId: row.id,
        publishedAt: row.publishedAt?.toISOString() ?? null
      });
    }

    return {
      skipped: false,
      published: contentIds.length,
      contentIds
    };
  } finally {
    await lock.unlock();
  }
}

export function startWorkflowScheduler(options: StartWorkflowSchedulerOptions): { stop(): void } {
  const intervalMs = options.intervalMs ?? WORKFLOW_SCHEDULER_POLL_INTERVAL_MS;
  let stopped = false;
  let inFlight = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const scheduleNext = () => {
    if (stopped) {
      return;
    }
    timer = setTimeout(() => {
      void runTick();
    }, intervalMs);
    timer.unref?.();
  };

  const runTick = async () => {
    if (stopped || inFlight) {
      return;
    }
    inFlight = true;
    try {
      await runScheduledPublishTick({
        ctx: options.ctx,
        auditStore: options.auditStore,
        advisoryLock: options.advisoryLock,
        publishDueContents: options.publishDueContents
      });
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      options.ctx.logger.error("workflow.scheduler.error", {
        stage: "tick",
        error: errorMessage.slice(0, 500)
      });
    } finally {
      inFlight = false;
      scheduleNext();
    }
  };

  const stop = () => {
    stopped = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };

  options.ctx.onClose(stop);
  scheduleNext();
  return { stop };
}
