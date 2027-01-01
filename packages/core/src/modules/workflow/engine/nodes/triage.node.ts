import type { WorkflowRunDto } from "../../../../dto/workflow-engine.dto.ts";
import type {
  WorkflowRunRepository,
  WorkflowRunStepRepository
} from "../../../../repo/index.ts";
import { resolveNextEdge, type WorkflowNodeOutcome } from "../runner.ts";
import type {
  TriageWorkflowNode,
  WorkflowGraph,
  WorkflowRunContext,
  WorkflowTriageContext
} from "../types.ts";

export const DEFAULT_TRIAGE_ALLOWED_ROLES = ["admin", "editor"] as const;

export class TriageActionError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(code: string, message: string, statusCode: number) {
    super(message);
    this.name = "TriageActionError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

export interface TriageActor {
  id: string;
  role: string;
}

export type TriageAction =
  | { type: "claim" }
  | { type: "assign"; assignedTo: string }
  | { type: "approve"; contentType?: string; title?: string; notes?: string }
  | { type: "discard"; notes?: string };

export interface ApplyTriageActionOptions {
  runRepo: Pick<WorkflowRunRepository, "getById" | "updateState">;
  stepRepo: Pick<WorkflowRunStepRepository, "create" | "completeStep">;
  now?: () => Date;
}

export function getAllowedTriageRoles(node: TriageWorkflowNode | undefined): string[] {
  const configured = node?.config?.allowedRoles;
  if (Array.isArray(configured) && configured.length > 0) {
    return configured;
  }
  return [...DEFAULT_TRIAGE_ALLOWED_ROLES];
}

export function executeTriageNode(args: {
  node: TriageWorkflowNode;
}): WorkflowNodeOutcome {
  return {
    kind: "pause_triage",
    output: {
      allowedRoles: getAllowedTriageRoles(args.node),
      instructions: args.node.config?.instructions ?? null
    }
  };
}

export async function applyTriageAction(
  runId: string,
  actor: TriageActor,
  action: TriageAction,
  options: ApplyTriageActionOptions
): Promise<WorkflowRunDto> {
  const { runRepo, stepRepo, now = () => new Date() } = options;

  const run = await runRepo.getById(runId);
  if (!run) {
    throw new TriageActionError("RUN_NOT_FOUND", `Workflow run '${runId}' not found.`, 404);
  }

  if (run.status !== "waiting_triage") {
    throw new TriageActionError(
      "INVALID_RUN_STATUS",
      `Workflow run '${runId}' is in status '${run.status}', expected 'waiting_triage'.`,
      409
    );
  }

  const graph = run.graphSnapshot as unknown as WorkflowGraph;
  const currentNodeId = run.currentNodeId;
  const currentNode =
    graph && Array.isArray(graph.nodes)
      ? graph.nodes.find((candidate) => candidate.id === currentNodeId)
      : undefined;
  const triageNode = currentNode?.type === "triage" ? currentNode : undefined;

  const allowedRoles = getAllowedTriageRoles(triageNode);
  if (!allowedRoles.includes(actor.role)) {
    throw new TriageActionError(
      "FORBIDDEN_ROLE",
      `Role '${actor.role}' is not allowed to perform triage on node '${currentNodeId ?? "unknown"}'.`,
      403
    );
  }

  const context = structuredClone(run.context ?? {}) as WorkflowRunContext;
  const existingTriage: WorkflowTriageContext = context.triage ?? {};
  const timestamp = now();

  if (action.type === "claim") {
    context.triage = {
      ...existingTriage,
      decision: "claim",
      assignedTo: actor.id,
      actorId: actor.id
    };

    const updated = await runRepo.updateState(runId, {
      assignedTo: actor.id,
      context
    });
    if (!updated) {
      throw new TriageActionError("RUN_NOT_FOUND", `Workflow run '${runId}' not found.`, 404);
    }
    return updated;
  }

  if (action.type === "assign") {
    if (!action.assignedTo || action.assignedTo.trim().length === 0) {
      throw new TriageActionError("INVALID_ASSIGNEE", "assignedTo is required for assign action.", 400);
    }
    context.triage = {
      ...existingTriage,
      decision: "assign",
      assignedTo: action.assignedTo,
      actorId: actor.id
    };

    const updated = await runRepo.updateState(runId, {
      assignedTo: action.assignedTo,
      context
    });
    if (!updated) {
      throw new TriageActionError("RUN_NOT_FOUND", `Workflow run '${runId}' not found.`, 404);
    }
    return updated;
  }

  if (action.type === "approve") {
    const nextTriage: WorkflowTriageContext = {
      ...existingTriage,
      decision: "approve",
      actorId: actor.id
    };
    if (action.contentType !== undefined) nextTriage.contentType = action.contentType;
    if (action.title !== undefined) nextTriage.title = action.title;
    if (action.notes !== undefined) nextTriage.notes = action.notes;
    context.triage = nextTriage;

    const step = await stepRepo.create({
      runId,
      nodeId: currentNodeId ?? "triage",
      nodeType: "triage",
      status: "running",
      input: structuredClone(run.context ?? {}),
      actorId: actor.id,
      startedAt: timestamp
    });
    await stepRepo.completeStep(
      step.id,
      {
        action: "approve",
        actorId: actor.id,
        overrides: {
          contentType: action.contentType,
          title: action.title,
          notes: action.notes
        }
      },
      timestamp
    );

    const nextEdge = currentNodeId && graph ? resolveNextEdge(graph, currentNodeId) : null;
    const updated = await runRepo.updateState(
      runId,
      nextEdge
        ? {
            status: "pending",
            currentNodeId: nextEdge.target,
            context,
            lastError: null
          }
        : {
            status: "completed",
            context,
            lastError: null,
            completedAt: timestamp
          }
    );
    if (!updated) {
      throw new TriageActionError("RUN_NOT_FOUND", `Workflow run '${runId}' not found.`, 404);
    }
    return updated;
  }

  if (action.type === "discard") {
    const nextTriage: WorkflowTriageContext = {
      ...existingTriage,
      decision: "discard",
      actorId: actor.id
    };
    if (action.notes !== undefined) nextTriage.notes = action.notes;
    context.triage = nextTriage;

    const step = await stepRepo.create({
      runId,
      nodeId: currentNodeId ?? "triage",
      nodeType: "triage",
      status: "running",
      input: structuredClone(run.context ?? {}),
      actorId: actor.id,
      startedAt: timestamp
    });
    await stepRepo.completeStep(
      step.id,
      {
        action: "discard",
        actorId: actor.id,
        notes: action.notes
      },
      timestamp
    );

    const updated = await runRepo.updateState(runId, {
      status: "discarded",
      context,
      lastError: null,
      completedAt: timestamp
    });
    if (!updated) {
      throw new TriageActionError("RUN_NOT_FOUND", `Workflow run '${runId}' not found.`, 404);
    }
    return updated;
  }

  throw new TriageActionError("UNKNOWN_ACTION", "Unsupported triage action.", 400);
}
