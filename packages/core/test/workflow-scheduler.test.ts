import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WorkflowAuditLogDto } from "../src/dto/workflow.dto.js";
import type { CoreModuleContext } from "../src/interfaces/index.js";
import {
  WORKFLOW_SCHEDULER_ADVISORY_LOCK_ID,
  WORKFLOW_SCHEDULER_POLL_INTERVAL_MS,
  runScheduledPublishTick,
  startWorkflowScheduler,
  type ScheduledPublishContentRow,
  type SchedulerAdvisoryLock
} from "../src/modules/workflow/scheduler.js";

function createMockContext(options: { enabled?: boolean; hasDb?: boolean } = {}) {
  const { enabled = true, hasDb = true } = options;
  const emitted: Array<{ event: string; payload: unknown }> = [];
  const logs: Array<{ level: string; message: string; meta?: Record<string, unknown> }> = [];
  const closeHooks: Array<() => void | Promise<void>> = [];

  const ctx = {
    id: "workflow",
    db: hasDb ? ({} as CoreModuleContext["db"]) : null,
    isEnabled: () => enabled,
    events: {
      emit: async (event: string, payload: unknown) => {
        emitted.push({ event, payload });
      },
      on: () => () => undefined
    },
    logger: {
      info: (message: string, meta?: Record<string, unknown>) => {
        logs.push({ level: "info", message, meta });
      },
      warn: (message: string, meta?: Record<string, unknown>) => {
        logs.push({ level: "warn", message, meta });
      },
      error: (message: string, meta?: Record<string, unknown>) => {
        logs.push({ level: "error", message, meta });
      }
    },
    onClose: (fn: () => void | Promise<void>) => {
      closeHooks.push(fn);
    }
  } as unknown as CoreModuleContext;

  return { ctx, emitted, logs, closeHooks };
}

function createMockAuditStore() {
  const entries: Array<Record<string, unknown>> = [];
  return {
    entries,
    async append(input: Record<string, unknown>): Promise<WorkflowAuditLogDto> {
      entries.push(input);
      return {
        id: `audit-${entries.length}`,
        contentId: String(input.contentId),
        actorType: input.actorType as "user" | "system",
        actorId: (input.actorId as string | null) ?? null,
        action: String(input.action),
        fromStatus: (input.fromStatus as string | null) ?? null,
        toStatus: (input.toStatus as string | null) ?? null,
        metadata: (input.metadata as Record<string, unknown>) ?? {},
        createdAt: new Date("2027-01-01T12:00:00Z")
      };
    }
  };
}

function createLock(locked: boolean): SchedulerAdvisoryLock & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async tryLock() {
      calls.push("tryLock");
      return locked;
    },
    async unlock() {
      calls.push("unlock");
    }
  };
}

describe("workflow scheduler", () => {
  it("exports expected default poll interval and advisory lock ID", () => {
    assert.equal(WORKFLOW_SCHEDULER_POLL_INTERVAL_MS, 30_000);
    assert.equal(typeof WORKFLOW_SCHEDULER_ADVISORY_LOCK_ID, "number");
    assert.ok(WORKFLOW_SCHEDULER_ADVISORY_LOCK_ID > 0);
  });

  it("skips when workflow module is disabled", async () => {
    const { ctx, emitted } = createMockContext({ enabled: false });
    const auditStore = createMockAuditStore();
    const lock = createLock(true);
    let queried = false;

    const result = await runScheduledPublishTick({
      ctx,
      auditStore,
      advisoryLock: lock,
      publishDueContents: async () => {
        queried = true;
        return [];
      }
    });

    assert.equal(result.skipped, true);
    assert.equal(result.reason, "disabled");
    assert.equal(result.published, 0);
    assert.equal(queried, false);
    assert.deepEqual(lock.calls, []);
    assert.equal(auditStore.entries.length, 0);
    assert.equal(emitted.length, 0);
  });

  it("skips when advisory lock cannot be acquired", async () => {
    const { ctx, emitted } = createMockContext({ enabled: true });
    const auditStore = createMockAuditStore();
    const lock = createLock(false);
    let queried = false;

    const result = await runScheduledPublishTick({
      ctx,
      auditStore,
      advisoryLock: lock,
      publishDueContents: async () => {
        queried = true;
        return [];
      }
    });

    assert.equal(result.skipped, true);
    assert.equal(result.reason, "locked");
    assert.equal(result.published, 0);
    assert.equal(queried, false);
    assert.deepEqual(lock.calls, ["tryLock"]);
    assert.equal(auditStore.entries.length, 0);
    assert.equal(emitted.length, 0);
  });

  it("publishes due content, records system audit log, emits events, and releases lock", async () => {
    const { ctx, emitted, logs } = createMockContext({ enabled: true });
    const auditStore = createMockAuditStore();
    const lock = createLock(true);
    const publishedAt = new Date("2027-01-01T11:55:00Z");
    const rows: ScheduledPublishContentRow[] = [
      {
        id: "content-1",
        status: "published",
        publishedAt,
        updatedAt: new Date("2027-01-01T12:00:00Z")
      }
    ];

    const result = await runScheduledPublishTick({
      ctx,
      auditStore,
      advisoryLock: lock,
      publishDueContents: async () => rows
    });

    assert.equal(result.skipped, false);
    assert.equal(result.published, 1);
    assert.deepEqual(result.contentIds, ["content-1"]);
    assert.deepEqual(lock.calls, ["tryLock", "unlock"]);

    assert.equal(auditStore.entries.length, 1);
    assert.equal(auditStore.entries[0].contentId, "content-1");
    assert.equal(auditStore.entries[0].actorType, "system");
    assert.equal(auditStore.entries[0].actorId, null);
    assert.equal(auditStore.entries[0].action, "auto_published");
    assert.equal(auditStore.entries[0].fromStatus, "scheduled");
    assert.equal(auditStore.entries[0].toStatus, "published");

    assert.equal(emitted.length, 2);
    assert.equal(emitted[0].event, "content.updated");
    assert.equal(emitted[1].event, "workflow.transition");

    assert.ok(logs.some((entry) => entry.level === "info" && entry.message === "workflow.scheduler.published"));
  });

  it("releases advisory lock even when publishDueContents throws", async () => {
    const { ctx } = createMockContext({ enabled: true });
    const auditStore = createMockAuditStore();
    const lock = createLock(true);

    await assert.rejects(
      () =>
        runScheduledPublishTick({
          ctx,
          auditStore,
          advisoryLock: lock,
          publishDueContents: async () => {
            throw new Error("db boom");
          }
        }),
      /db boom/
    );

    assert.deepEqual(lock.calls, ["tryLock", "unlock"]);
  });

  it("registers cleanup via ctx.onClose() and stops polling", async () => {
    const { ctx, closeHooks } = createMockContext({ enabled: true });
    const auditStore = createMockAuditStore();
    const lock = createLock(true);
    let ticks = 0;

    startWorkflowScheduler({
      ctx,
      auditStore,
      intervalMs: 15,
      advisoryLock: lock,
      publishDueContents: async () => {
        ticks += 1;
        return [];
      }
    });

    assert.equal(closeHooks.length, 1);
    await new Promise((resolve) => setTimeout(resolve, 45));
    const ticksBeforeClose = ticks;
    assert.ok(ticksBeforeClose >= 1);

    await closeHooks[0]();
    await new Promise((resolve) => setTimeout(resolve, 45));
    assert.equal(ticks, ticksBeforeClose);
  });
});
