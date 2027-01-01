import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WorkflowRunDto, WorkflowRunStepDto } from "../src/dto/workflow-engine.dto.ts";
import type { CoreModuleContext } from "../src/interfaces/index.ts";
import {
  executeWorkflowRun,
  MAX_STEPS_PER_RUN,
  retryFailedWorkflowRun,
  type WorkflowRunnerLogger
} from "../src/modules/workflow/engine/runner.ts";
import type { WorkflowGraph } from "../src/modules/workflow/engine/types.ts";
import {
  runWorkflowExecutionTick,
  startWorkflowRunWorker
} from "../src/modules/workflow/engine/worker.ts";

function createInMemoryRepos(initialRuns: WorkflowRunDto[] = []) {
  const runs = new Map<string, WorkflowRunDto>(
    initialRuns.map((run) => [run.id, structuredClone(run)])
  );
  const steps: WorkflowRunStepDto[] = [];
  let stepSeq = 0;

  const runRepo = {
    async getById(id: string): Promise<WorkflowRunDto | null> {
      const found = runs.get(id);
      return found ? structuredClone(found) : null;
    },
    async claimNextPending(): Promise<WorkflowRunDto | null> {
      for (const run of runs.values()) {
        if (run.status === "pending") {
          run.status = "running";
          run.updatedAt = new Date().toISOString();
          return structuredClone(run);
        }
      }
      return null;
    },
    async updateState(
      id: string,
      input: Partial<{
        status: WorkflowRunDto["status"];
        currentNodeId: string | null;
        context: Record<string, unknown>;
        stepCount: number;
        contentId: string | null;
        assignedTo: string | null;
        lastError: string | null;
        completedAt: Date | null;
      }>
    ): Promise<WorkflowRunDto | null> {
      const run = runs.get(id);
      if (!run) return null;
      if (input.status !== undefined) run.status = input.status;
      if (input.currentNodeId !== undefined) run.currentNodeId = input.currentNodeId;
      if (input.context !== undefined) run.context = structuredClone(input.context);
      if (input.stepCount !== undefined) run.stepCount = input.stepCount;
      if (input.contentId !== undefined) run.contentId = input.contentId;
      if (input.assignedTo !== undefined) run.assignedTo = input.assignedTo;
      if (input.lastError !== undefined) run.lastError = input.lastError;
      if (input.completedAt !== undefined) {
        run.completedAt = input.completedAt ? input.completedAt.toISOString() : null;
      }
      run.updatedAt = new Date().toISOString();
      return structuredClone(run);
    }
  };

  const stepRepo = {
    async create(input: {
      runId: string;
      nodeId: string;
      nodeType: WorkflowRunStepDto["nodeType"];
      status?: WorkflowRunStepDto["status"];
      input?: Record<string, unknown>;
      output?: Record<string, unknown>;
      error?: string | null;
      actorId?: string | null;
      startedAt?: Date;
    }): Promise<WorkflowRunStepDto> {
      stepSeq += 1;
      const step: WorkflowRunStepDto = {
        id: `step-${stepSeq}`,
        runId: input.runId,
        nodeId: input.nodeId,
        nodeType: input.nodeType,
        status: input.status ?? "running",
        input: structuredClone(input.input ?? {}),
        output: structuredClone(input.output ?? {}),
        error: input.error ?? null,
        actorId: input.actorId ?? null,
        startedAt: (input.startedAt ?? new Date()).toISOString(),
        completedAt: null
      };
      steps.push(step);
      return structuredClone(step);
    },
    async completeStep(
      id: string,
      output: Record<string, unknown>,
      completedAt: Date = new Date()
    ): Promise<WorkflowRunStepDto | null> {
      const step = steps.find((item) => item.id === id);
      if (!step) return null;
      step.status = "completed";
      step.output = structuredClone(output);
      step.error = null;
      step.completedAt = completedAt.toISOString();
      return structuredClone(step);
    },
    async failStep(
      id: string,
      error: string,
      output: Record<string, unknown> = {},
      completedAt: Date = new Date()
    ): Promise<WorkflowRunStepDto | null> {
      const step = steps.find((item) => item.id === id);
      if (!step) return null;
      step.status = "failed";
      step.error = error;
      step.output = structuredClone(output);
      step.completedAt = completedAt.toISOString();
      return structuredClone(step);
    }
  };

  return { runs, steps, runRepo, stepRepo };
}

function createRun(
  id: string,
  graph: WorkflowGraph,
  overrides: Partial<WorkflowRunDto> = {}
): WorkflowRunDto {
  const now = new Date().toISOString();
  return {
    id,
    definitionId: "def-1",
    definitionVersion: 1,
    graphSnapshot: structuredClone(graph) as unknown as Record<string, unknown>,
    triggerSource: "manual",
    dedupeKey: null,
    status: "pending",
    currentNodeId: null,
    context: {},
    contentId: null,
    assignedTo: null,
    stepCount: 0,
    lastError: null,
    createdAt: now,
    updatedAt: now,
    completedAt: null,
    ...overrides
  };
}

function createMockLogger() {
  const logs: Array<{ level: string; message: string; meta?: Record<string, unknown> }> = [];
  const logger: WorkflowRunnerLogger = {
    info: (message, meta) => logs.push({ level: "info", message, meta }),
    warn: (message, meta) => logs.push({ level: "warn", message, meta }),
    error: (message, meta) => logs.push({ level: "error", message, meta })
  };
  return { logs, logger };
}

function createMockCtx(options: { enabled?: boolean } = {}) {
  const closeHooks: Array<() => void> = [];
  const { logs, logger } = createMockLogger();
  const ctx = {
    db: null,
    secrets: new Map<string, string>(),
    logger,
    isEnabled: () => options.enabled ?? true,
    onClose: (fn: () => void) => {
      closeHooks.push(fn);
    }
  } as unknown as CoreModuleContext;
  return {
    ctx,
    logs,
    triggerClose: () => {
      for (const fn of closeHooks) fn();
    }
  };
}

describe("workflow execution engine runner", () => {
  it("executes nodes sequentially from graphSnapshot, records steps, and emits structured logs", async () => {
    const graph: WorkflowGraph = {
      entryNodeId: "n-input",
      nodes: [
        { id: "n-input", type: "input", position: { x: 0, y: 0 }, config: {} },
        { id: "n-ai", type: "ai", position: { x: 100, y: 0 }, config: {} },
        { id: "n-create", type: "create_article", position: { x: 200, y: 0 }, config: {} }
      ],
      edges: [
        { id: "e-1", source: "n-input", target: "n-ai" },
        { id: "e-2", source: "n-ai", target: "n-create" }
      ]
    };

    const run = createRun("run-1", graph, {
      context: { email: { subject: "Breaking News" } }
    });
    const { steps, runRepo, stepRepo } = createInMemoryRepos([run]);
    const { logs, logger } = createMockLogger();

    const result = await executeWorkflowRun(run.id, {
      runRepo,
      stepRepo,
      logger,
      handlers: {
        ai: async () => ({
          kind: "continue",
          output: { summary: "Summary text" },
          contextPatch: { ai: { summary: "Summary text" } }
        }),
        create_article: async ({ context }) => {
          assert.equal(context.ai?.summary, "Summary text");
          return {
            kind: "complete",
            output: { contentId: "content-1" },
            contextPatch: { contentId: "content-1" }
          };
        }
      }
    });

    assert.equal(result?.status, "completed");
    assert.equal(result?.stepCount, 3);
    assert.equal(result?.context.contentId, "content-1");
    assert.ok(result?.completedAt);
    assert.deepEqual(
      steps.map((s) => ({ nodeId: s.nodeId, status: s.status })),
      [
        { nodeId: "n-input", status: "completed" },
        { nodeId: "n-ai", status: "completed" },
        { nodeId: "n-create", status: "completed" }
      ]
    );
    assert.equal(logs.filter((l) => l.message === "workflow.run.step_completed").length, 3);
    assert.equal(logs.filter((l) => l.message === "workflow.run.completed").length, 1);
  });

  it("pauses cleanly on pause_triage and supports branchKey routing", async () => {
    const graph: WorkflowGraph = {
      entryNodeId: "n-input",
      nodes: [
        { id: "n-input", type: "input", position: { x: 0, y: 0 }, config: {} },
        {
          id: "n-decision",
          type: "decision",
          position: { x: 100, y: 0 },
          config: { rules: [] }
        },
        { id: "n-triage", type: "triage", position: { x: 200, y: 0 }, config: {} },
        { id: "n-create", type: "create_article", position: { x: 200, y: 100 }, config: {} }
      ],
      edges: [
        { id: "e-1", source: "n-input", target: "n-decision" },
        { id: "e-2", source: "n-decision", target: "n-triage", branchKey: "review" },
        { id: "e-3", source: "n-decision", target: "n-create", isDefault: true }
      ]
    };

    const run = createRun("run-pause", graph);
    const { steps, runRepo, stepRepo } = createInMemoryRepos([run]);
    const { logs, logger } = createMockLogger();

    const result = await executeWorkflowRun(run.id, {
      runRepo,
      stepRepo,
      logger,
      handlers: {
        decision: async () => ({ kind: "continue", branchKey: "review" }),
        triage: async () => ({ kind: "pause_triage", output: { waiting: true } })
      }
    });

    assert.equal(result?.status, "waiting_triage");
    assert.equal(result?.currentNodeId, "n-triage");
    assert.equal(steps.length, 3);
    assert.equal(logs.filter((l) => l.message === "workflow.run.paused_triage").length, 1);
  });

  it("enforces MAX_STEPS_PER_RUN and marks run failed with MAX_STEPS_EXCEEDED", async () => {
    const graph: WorkflowGraph = {
      entryNodeId: "n-a",
      nodes: [
        { id: "n-a", type: "input", position: { x: 0, y: 0 }, config: {} },
        { id: "n-b", type: "decision", position: { x: 100, y: 0 }, config: { rules: [] } }
      ],
      edges: [
        { id: "e-1", source: "n-a", target: "n-b" },
        { id: "e-2", source: "n-b", target: "n-a" }
      ]
    };

    const run = createRun("run-loop", graph);
    const { steps, runRepo, stepRepo } = createInMemoryRepos([run]);
    const { logs, logger } = createMockLogger();

    const result = await executeWorkflowRun(run.id, {
      runRepo,
      stepRepo,
      logger,
      handlers: {
        decision: async () => ({ kind: "continue" })
      }
    });

    assert.equal(result?.status, "failed");
    assert.equal(result?.lastError, "MAX_STEPS_EXCEEDED");
    assert.equal(result?.stepCount, MAX_STEPS_PER_RUN);
    assert.equal(steps.length, MAX_STEPS_PER_RUN);
    assert.ok(
      logs.some(
        (l) => l.message === "workflow.run.step_failed" && l.meta?.error === "MAX_STEPS_EXCEEDED"
      )
    );
  });

  it("records failed node and resumes from currentNodeId via retryFailedWorkflowRun", async () => {
    const graph: WorkflowGraph = {
      entryNodeId: "n-input",
      nodes: [
        { id: "n-input", type: "input", position: { x: 0, y: 0 }, config: {} },
        { id: "n-ai", type: "ai", position: { x: 100, y: 0 }, config: {} },
        { id: "n-create", type: "create_article", position: { x: 200, y: 0 }, config: {} }
      ],
      edges: [
        { id: "e-1", source: "n-input", target: "n-ai" },
        { id: "e-2", source: "n-ai", target: "n-create" }
      ]
    };

    const run = createRun("run-retry", graph);
    const { steps, runRepo, stepRepo } = createInMemoryRepos([run]);
    let inputRuns = 0;
    let aiAttempts = 0;

    const failed = await executeWorkflowRun(run.id, {
      runRepo,
      stepRepo,
      handlers: {
        input: async () => {
          inputRuns += 1;
          return { kind: "continue" };
        },
        ai: async () => {
          aiAttempts += 1;
          if (aiAttempts === 1) throw new Error("OPENAI_TIMEOUT");
          return { kind: "continue", contextPatch: { ai: { summary: "Recovered" } } };
        },
        create_article: async () => ({ kind: "complete" })
      }
    });

    assert.equal(failed?.status, "failed");
    assert.equal(failed?.currentNodeId, "n-ai");
    assert.equal(failed?.lastError, "OPENAI_TIMEOUT");
    assert.equal(inputRuns, 1);

    const retried = await retryFailedWorkflowRun(run.id, runRepo);
    assert.equal(retried?.status, "pending");
    assert.equal(retried?.currentNodeId, "n-ai");
    assert.equal(retried?.lastError, null);

    const resumed = await executeWorkflowRun(run.id, {
      runRepo,
      stepRepo,
      handlers: {
        input: async () => {
          inputRuns += 1;
          return { kind: "continue" };
        },
        ai: async () => {
          aiAttempts += 1;
          return { kind: "continue", contextPatch: { ai: { summary: "Recovered" } } };
        },
        create_article: async () => ({ kind: "complete" })
      }
    });

    assert.equal(resumed?.status, "completed");
    assert.equal(inputRuns, 1); // Did NOT re-run input
    assert.equal(aiAttempts, 2);
    assert.equal(steps.filter((s) => s.nodeId === "n-input").length, 1);
  });
});

describe("workflow execution worker", () => {
  it("skips tick when module is disabled", async () => {
    const { ctx } = createMockCtx({ enabled: false });
    const { runRepo, stepRepo } = createInMemoryRepos();

    const res = await runWorkflowExecutionTick({ ctx, runRepo, stepRepo });
    assert.deepEqual(res, { skipped: true, reason: "disabled", processed: false });
  });

  it("skips tick when advisory lock is held and unlocks in finally when acquired", async () => {
    const { ctx } = createMockCtx({ enabled: true });
    const graph: WorkflowGraph = {
      entryNodeId: "n-input",
      nodes: [{ id: "n-input", type: "input", position: { x: 0, y: 0 }, config: {} }],
      edges: []
    };
    const { runRepo, stepRepo } = createInMemoryRepos([createRun("run-w1", graph)]);

    let unlockCalls = 0;
    const heldLock = {
      tryLock: async () => false,
      unlock: async () => {
        unlockCalls += 1;
      }
    };
    const skipped = await runWorkflowExecutionTick({
      ctx,
      runRepo,
      stepRepo,
      advisoryLock: heldLock
    });
    assert.deepEqual(skipped, { skipped: true, reason: "locked", processed: false });
    assert.equal(unlockCalls, 0);

    const freeLock = {
      tryLock: async () => true,
      unlock: async () => {
        unlockCalls += 1;
      }
    };
    const executed = await runWorkflowExecutionTick({
      ctx,
      runRepo,
      stepRepo,
      advisoryLock: freeLock
    });
    assert.equal(executed.skipped, false);
    assert.equal(executed.processed, true);
    assert.equal(executed.runId, "run-w1");
    assert.equal(executed.status, "completed");
    assert.equal(unlockCalls, 1);
  });

  it("stops cleanly when ctx.onClose() fires", () => {
    const { ctx, triggerClose } = createMockCtx({ enabled: true });
    const { runRepo, stepRepo } = createInMemoryRepos();

    const worker = startWorkflowRunWorker({
      ctx,
      runRepo,
      stepRepo,
      intervalMs: 60_000
    });

    assert.equal(typeof worker.stop, "function");
    assert.doesNotThrow(() => triggerClose());
  });
});
