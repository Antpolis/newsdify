import { sql } from "drizzle-orm";
import type { WorkflowRunDto } from "../../../dto/workflow-engine.dto.ts";
import type { CoreModuleContext } from "../../../interfaces/index.ts";
import type {
  WorkflowRunRepository,
  WorkflowRunStepRepository
} from "../../../repo/index.ts";
import {
  executeWorkflowRun,
  type WorkflowNodeHandlerRegistry
} from "./runner.ts";

export const WORKFLOW_RUN_POLL_INTERVAL_MS = 10_000;
export const WORKFLOW_RUN_ADVISORY_LOCK_ID = 8_240_120_014;

export interface WorkflowRunAdvisoryLock {
  tryLock(): Promise<boolean>;
  unlock(): Promise<void>;
}

export interface RunWorkflowExecutionTickOptions {
  ctx: CoreModuleContext;
  runRepo: Pick<WorkflowRunRepository, "claimNextPending" | "getById" | "updateState"> | null;
  stepRepo: Pick<WorkflowRunStepRepository, "create" | "completeStep" | "failStep"> | null;
  handlers?: WorkflowNodeHandlerRegistry;
  advisoryLock?: WorkflowRunAdvisoryLock;
  maxSteps?: number;
}

export interface WorkflowExecutionTickResult {
  skipped: boolean;
  reason?: "disabled" | "no_db" | "locked";
  processed: boolean;
  runId?: string;
  status?: WorkflowRunDto["status"];
}

export interface StartWorkflowRunWorkerOptions {
  ctx: CoreModuleContext;
  runRepo: Pick<WorkflowRunRepository, "claimNextPending" | "getById" | "updateState"> | null;
  stepRepo: Pick<WorkflowRunStepRepository, "create" | "completeStep" | "failStep"> | null;
  handlers?: WorkflowNodeHandlerRegistry;
  advisoryLock?: WorkflowRunAdvisoryLock;
  intervalMs?: number;
  maxSteps?: number;
}

function createPgRunAdvisoryLock(ctx: CoreModuleContext): WorkflowRunAdvisoryLock {
  return {
    async tryLock(): Promise<boolean> {
      if (!ctx.db) {
        return false;
      }
      const result = await ctx.db.execute(
        sql`SELECT pg_try_advisory_lock(${WORKFLOW_RUN_ADVISORY_LOCK_ID}) AS locked`
      );
      const row = (result as { rows?: Array<{ locked?: boolean }> }).rows?.[0];
      return Boolean(row?.locked);
    },
    async unlock(): Promise<void> {
      if (!ctx.db) {
        return;
      }
      await ctx.db.execute(sql`SELECT pg_advisory_unlock(${WORKFLOW_RUN_ADVISORY_LOCK_ID})`);
    }
  };
}

function collectSecrets(ctx: CoreModuleContext): Record<string, string | undefined> {
  return {
    NEWSDIFY_SECRET_OPENAI_API_KEY: ctx.secrets.get("NEWSDIFY_SECRET_OPENAI_API_KEY"),
    NEWSDIFY_SECRET_OPENAI_BASE_URL: ctx.secrets.get("NEWSDIFY_SECRET_OPENAI_BASE_URL"),
    NEWSDIFY_SECRET_OPENAI_MODEL: ctx.secrets.get("NEWSDIFY_SECRET_OPENAI_MODEL")
  };
}

export async function runWorkflowExecutionTick(
  options: RunWorkflowExecutionTickOptions
): Promise<WorkflowExecutionTickResult> {
  const { ctx, runRepo, stepRepo, handlers, maxSteps } = options;

  if (!ctx.isEnabled()) {
    return { skipped: true, reason: "disabled", processed: false };
  }

  if (!runRepo || !stepRepo) {
    return { skipped: true, reason: "no_db", processed: false };
  }

  const lock = options.advisoryLock ?? createPgRunAdvisoryLock(ctx);
  const locked = await lock.tryLock();
  if (!locked) {
    return { skipped: true, reason: "locked", processed: false };
  }

  try {
    const claimed = await runRepo.claimNextPending();
    if (!claimed) {
      return { skipped: false, processed: false };
    }

    const updated = await executeWorkflowRun(claimed.id, {
      runRepo,
      stepRepo,
      handlers,
      secrets: collectSecrets(ctx),
      logger: ctx.logger,
      maxSteps
    });

    return {
      skipped: false,
      processed: true,
      runId: claimed.id,
      status: updated?.status
    };
  } finally {
    await lock.unlock();
  }
}

export function startWorkflowRunWorker(
  options: StartWorkflowRunWorkerOptions
): { stop(): void } {
  const intervalMs = options.intervalMs ?? WORKFLOW_RUN_POLL_INTERVAL_MS;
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
      await runWorkflowExecutionTick({
        ctx: options.ctx,
        runRepo: options.runRepo,
        stepRepo: options.stepRepo,
        handlers: options.handlers,
        advisoryLock: options.advisoryLock,
        maxSteps: options.maxSteps
      });
    } catch (err) {
      options.ctx.logger.error("workflow.run.step_failed", {
        stage: "worker_tick",
        error: err instanceof Error ? err.message : String(err)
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
