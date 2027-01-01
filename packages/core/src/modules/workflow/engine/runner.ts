import type { WorkflowRunDto } from "../../../dto/workflow-engine.dto.ts";
import type {
  WorkflowRunRepository,
  WorkflowRunStepRepository
} from "../../../repo/index.ts";
import { executeAiNode } from "./nodes/ai.node.ts";
import type {
  AiWorkflowNode,
  WorkflowEdge,
  WorkflowGraph,
  WorkflowNode,
  WorkflowNodeType,
  WorkflowRunContext
} from "./types.ts";

export const MAX_STEPS_PER_RUN = 20;

export interface WorkflowRunnerLogger {
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

export type WorkflowNodeOutcome =
  | {
      kind: "continue";
      branchKey?: string;
      output?: Record<string, unknown>;
      contextPatch?: Partial<WorkflowRunContext>;
    }
  | {
      kind: "pause_triage";
      output?: Record<string, unknown>;
      contextPatch?: Partial<WorkflowRunContext>;
    }
  | {
      kind: "complete";
      output?: Record<string, unknown>;
      contextPatch?: Partial<WorkflowRunContext>;
    };

export interface WorkflowNodeExecutionArgs<TNode extends WorkflowNode = WorkflowNode> {
  run: WorkflowRunDto;
  node: TNode;
  graph: WorkflowGraph;
  context: WorkflowRunContext;
  secrets: Record<string, string | undefined>;
  logger?: WorkflowRunnerLogger;
}

export type WorkflowNodeHandler<TNode extends WorkflowNode = WorkflowNode> = (
  args: WorkflowNodeExecutionArgs<TNode>
) => Promise<WorkflowNodeOutcome> | WorkflowNodeOutcome;

export type WorkflowNodeHandlerRegistry = {
  [K in WorkflowNodeType]?: WorkflowNodeHandler<Extract<WorkflowNode, { type: K }>>;
};

export interface ExecuteWorkflowRunOptions {
  runRepo: Pick<WorkflowRunRepository, "getById" | "updateState">;
  stepRepo: Pick<WorkflowRunStepRepository, "create" | "completeStep" | "failStep">;
  handlers?: WorkflowNodeHandlerRegistry;
  secrets?: Record<string, string | undefined>;
  logger?: WorkflowRunnerLogger;
  maxSteps?: number;
  now?: () => Date;
}

export function createDefaultNodeHandlers(): WorkflowNodeHandlerRegistry {
  return {
    input: ({ context }) => ({
      kind: "continue",
      output: {
        email: context.email ?? null
      }
    }),
    ai: async ({ node, context, secrets, logger }) => {
      const result = await executeAiNode(node as AiWorkflowNode, {
        secrets,
        runContext: context,
        logger
      });
      return {
        kind: "continue",
        output: {
          ai: result.ai,
          fetchedUrls: result.fetchedUrls,
          urlErrors: result.urlErrors,
          usedWebSearch: result.usedWebSearch,
          fellBackFromWebSearch: result.fellBackFromWebSearch
        },
        contextPatch: {
          ai: result.ai
        }
      };
    }
  };
}

export function resolveNextEdge(
  graph: WorkflowGraph,
  nodeId: string,
  branchKey?: string
): WorkflowEdge | null {
  const outgoing = graph.edges.filter((edge) => edge.source === nodeId);
  if (outgoing.length === 0) {
    return null;
  }

  if (branchKey !== undefined) {
    const matched = outgoing.find((edge) => edge.branchKey === branchKey);
    if (matched) {
      return matched;
    }
  }

  const defaultEdge = outgoing.find((edge) => edge.isDefault);
  if (defaultEdge) {
    return defaultEdge;
  }

  const unconditional = outgoing.find((edge) => !edge.branchKey);
  if (unconditional) {
    return unconditional;
  }

  return outgoing[0] ?? null;
}

function isValidGraphSnapshot(value: unknown): value is WorkflowGraph {
  if (!value || typeof value !== "object") {
    return false;
  }
  const graph = value as Partial<WorkflowGraph>;
  return (
    typeof graph.entryNodeId === "string" &&
    Array.isArray(graph.nodes) &&
    Array.isArray(graph.edges)
  );
}

function formatErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function executeWorkflowRun(
  runId: string,
  options: ExecuteWorkflowRunOptions
): Promise<WorkflowRunDto | null> {
  const {
    runRepo,
    stepRepo,
    secrets = {},
    logger,
    maxSteps = MAX_STEPS_PER_RUN,
    now = () => new Date()
  } = options;

  const handlers: WorkflowNodeHandlerRegistry = {
    ...createDefaultNodeHandlers(),
    ...options.handlers
  };

  const initialRun = await runRepo.getById(runId);
  if (!initialRun) {
    return null;
  }

  if (!isValidGraphSnapshot(initialRun.graphSnapshot)) {
    const failed = await runRepo.updateState(runId, {
      status: "failed",
      lastError: "INVALID_GRAPH_SNAPSHOT"
    });
    logger?.error("workflow.run.step_failed", {
      runId,
      nodeId: initialRun.currentNodeId,
      error: "INVALID_GRAPH_SNAPSHOT",
      stepCount: initialRun.stepCount
    });
    return failed;
  }

  const graph = initialRun.graphSnapshot;
  let currentNodeId: string | null = initialRun.currentNodeId ?? graph.entryNodeId;
  const context = structuredClone(initialRun.context ?? {}) as WorkflowRunContext;
  let stepCount = initialRun.stepCount ?? 0;

  let activeRun =
    (await runRepo.updateState(runId, {
      status: "running",
      currentNodeId,
      lastError: null
    })) ?? initialRun;

  while (currentNodeId) {
    if (stepCount >= maxSteps) {
      const error = "MAX_STEPS_EXCEEDED";
      const failed = await runRepo.updateState(runId, {
        status: "failed",
        currentNodeId,
        context,
        stepCount,
        lastError: error
      });
      logger?.error("workflow.run.step_failed", {
        runId,
        nodeId: currentNodeId,
        error,
        stepCount
      });
      return failed;
    }

    const node = graph.nodes.find((candidate) => candidate.id === currentNodeId);
    if (!node) {
      const error = `NODE_NOT_FOUND:${currentNodeId}`;
      const failed = await runRepo.updateState(runId, {
        status: "failed",
        currentNodeId,
        context,
        stepCount,
        lastError: error
      });
      logger?.error("workflow.run.step_failed", {
        runId,
        nodeId: currentNodeId,
        error,
        stepCount
      });
      return failed;
    }

    const handler = handlers[node.type] as WorkflowNodeHandler | undefined;
    if (!handler) {
      const error = `NO_HANDLER_FOR_NODE_TYPE:${node.type}`;
      const failed = await runRepo.updateState(runId, {
        status: "failed",
        currentNodeId: node.id,
        context,
        stepCount,
        lastError: error
      });
      logger?.error("workflow.run.step_failed", {
        runId,
        nodeId: node.id,
        nodeType: node.type,
        error,
        stepCount
      });
      return failed;
    }

    const step = await stepRepo.create({
      runId,
      nodeId: node.id,
      nodeType: node.type,
      status: "running",
      input: structuredClone(context),
      startedAt: now()
    });

    let outcome: WorkflowNodeOutcome;
    try {
      outcome = await handler({
        run: activeRun,
        node,
        graph,
        context,
        secrets,
        logger
      });
    } catch (err) {
      const error = formatErrorMessage(err);
      stepCount += 1;
      await stepRepo.failStep(step.id, error, {}, now());
      const failed = await runRepo.updateState(runId, {
        status: "failed",
        currentNodeId: node.id,
        context,
        stepCount,
        lastError: error
      });
      logger?.error("workflow.run.step_failed", {
        runId,
        nodeId: node.id,
        nodeType: node.type,
        error,
        stepCount
      });
      return failed;
    }

    stepCount += 1;
    if (outcome.contextPatch) {
      Object.assign(context, outcome.contextPatch);
    }

    await stepRepo.completeStep(step.id, outcome.output ?? {}, now());
    logger?.info("workflow.run.step_completed", {
      runId,
      nodeId: node.id,
      nodeType: node.type,
      outcome: outcome.kind,
      branchKey: outcome.kind === "continue" ? outcome.branchKey : undefined,
      stepCount
    });

    if (outcome.kind === "pause_triage") {
      const paused = await runRepo.updateState(runId, {
        status: "waiting_triage",
        currentNodeId: node.id,
        context,
        stepCount,
        lastError: null
      });
      logger?.info("workflow.run.paused_triage", {
        runId,
        nodeId: node.id,
        stepCount
      });
      return paused;
    }

    if (outcome.kind === "complete") {
      const completed = await runRepo.updateState(runId, {
        status: "completed",
        currentNodeId: node.id,
        context,
        stepCount,
        lastError: null,
        completedAt: now()
      });
      logger?.info("workflow.run.completed", {
        runId,
        nodeId: node.id,
        stepCount
      });
      return completed;
    }

    const nextEdge = resolveNextEdge(graph, node.id, outcome.branchKey);
    if (!nextEdge) {
      const completed = await runRepo.updateState(runId, {
        status: "completed",
        currentNodeId: node.id,
        context,
        stepCount,
        lastError: null,
        completedAt: now()
      });
      logger?.info("workflow.run.completed", {
        runId,
        nodeId: node.id,
        stepCount
      });
      return completed;
    }

    currentNodeId = nextEdge.target;
    activeRun =
      (await runRepo.updateState(runId, {
        status: "running",
        currentNodeId,
        context,
        stepCount,
        lastError: null
      })) ?? activeRun;
  }

  return activeRun;
}

export async function retryFailedWorkflowRun(
  runId: string,
  runRepo: Pick<WorkflowRunRepository, "getById" | "updateState">
): Promise<WorkflowRunDto | null> {
  const existing = await runRepo.getById(runId);
  if (!existing) {
    return null;
  }

  if (existing.status !== "failed") {
    throw new Error(
      `Cannot retry workflow run '${runId}' with status '${existing.status}'; only 'failed' runs can be retried.`
    );
  }

  return runRepo.updateState(runId, {
    status: "pending",
    currentNodeId: existing.currentNodeId,
    lastError: null
  });
}
