import type {
  WorkflowRunDto,
  WorkflowRunStepDto,
  WorkflowRunStatus
} from "../../../dto/workflow-engine.dto.js";
import type { CoreModuleContext } from "../../../interfaces/index.js";
import { ModuleRouteError } from "../../../interfaces/index.js";
import type {
  ListWorkflowRunsOptions,
  ListWorkflowRunsResult,
  UpdateWorkflowRunStateInput
} from "../../../repo/workflow-run.repo.js";
import type { CreateWorkflowRunStepInput } from "../../../repo/workflow-run-step.repo.js";
import {
  applyTriageAction,
  getAllowedTriageRoles,
  TriageActionError,
  type TriageAction
} from "./nodes/triage.node.js";
import {
  executeWorkflowRun,
  retryFailedWorkflowRun,
  type WorkflowRunnerLogger
} from "./runner.js";
import type { TriageWorkflowNode, WorkflowGraph } from "./types.js";

export interface WorkflowRunInspectionRepo {
  getById(id: string): Promise<WorkflowRunDto | null>;
  list(options?: ListWorkflowRunsOptions): Promise<ListWorkflowRunsResult>;
  updateState(id: string, input: UpdateWorkflowRunStateInput): Promise<WorkflowRunDto | null>;
}

export interface WorkflowRunStepInspectionRepo {
  create(input: CreateWorkflowRunStepInput): Promise<WorkflowRunStepDto>;
  completeStep(
    id: string,
    output: Record<string, unknown>,
    completedAt?: Date
  ): Promise<WorkflowRunStepDto | null>;
  failStep(
    id: string,
    error: string,
    output?: Record<string, unknown>,
    completedAt?: Date
  ): Promise<WorkflowRunStepDto | null>;
  listByRunId(runId: string): Promise<WorkflowRunStepDto[]>;
}

export interface WorkflowRunRouteDeps {
  runRepo: WorkflowRunInspectionRepo | null;
  stepRepo: WorkflowRunStepInspectionRepo | null;
  resumeRun?: (runId: string) => Promise<unknown>;
  logger?: WorkflowRunnerLogger;
}

const VALID_RUN_STATUSES = new Set<string>([
  "pending",
  "running",
  "waiting_triage",
  "completed",
  "discarded",
  "failed"
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireRepo<T>(repo: T | null): T {
  if (!repo) {
    throw new ModuleRouteError(503, "Database is unavailable for workflow module");
  }
  return repo;
}

function parsePagination(query: Record<string, unknown>): { limit: number; offset: number } {
  const rawLimit = Number(query.limit);
  const rawOffset = Number(query.offset);
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.trunc(rawLimit), 1), 200) : 50;
  const offset = Number.isFinite(rawOffset) ? Math.max(Math.trunc(rawOffset), 0) : 0;
  return { limit, offset };
}

function getQueryString(query: Record<string, unknown>, key: string): string | undefined {
  const value = query[key];
  if (typeof value === "string" && value.trim() !== "") {
    return value.trim();
  }
  return undefined;
}

function findCurrentTriageNode(run: WorkflowRunDto): TriageWorkflowNode | undefined {
  const graph = run.graphSnapshot as unknown as WorkflowGraph | undefined;
  if (!graph || !Array.isArray(graph.nodes) || !run.currentNodeId) {
    return undefined;
  }
  const node = graph.nodes.find((candidate) => candidate.id === run.currentNodeId);
  return node?.type === "triage" ? node : undefined;
}

export function canRoleTriageRun(run: WorkflowRunDto, role: string): boolean {
  const triageNode = findCurrentTriageNode(run);
  return getAllowedTriageRoles(triageNode).includes(role);
}

function canAuthorAccessRun(run: WorkflowRunDto, userId: string): boolean {
  if (run.assignedTo === userId) {
    return true;
  }
  return run.status === "waiting_triage" && canRoleTriageRun(run, "author");
}

function parseTriageAction(body: unknown): TriageAction {
  if (!isPlainObject(body)) {
    throw new ModuleRouteError(400, "Request body must be a JSON object", "INVALID_BODY");
  }

  const action = typeof body.action === "string" ? body.action.trim() : "";

  if (action === "claim") {
    return { type: "claim" };
  }

  if (action === "assign") {
    const assignedTo = typeof body.assignedTo === "string" ? body.assignedTo.trim() : "";
    if (!assignedTo) {
      throw new ModuleRouteError(400, "assignedTo is required for assign action", "INVALID_ASSIGNEE");
    }
    return { type: "assign", assignedTo };
  }

  if (action === "approve") {
    const result: TriageAction = { type: "approve" };
    if (typeof body.contentType === "string" && body.contentType.trim() !== "") {
      result.contentType = body.contentType.trim();
    }
    if (typeof body.title === "string" && body.title.trim() !== "") {
      result.title = body.title.trim();
    }
    if (typeof body.notes === "string") {
      result.notes = body.notes;
    }
    return result;
  }

  if (action === "discard") {
    const result: TriageAction = { type: "discard" };
    if (typeof body.notes === "string") {
      result.notes = body.notes;
    }
    return result;
  }

  throw new ModuleRouteError(
    400,
    "Invalid triage action; expected claim, assign, approve, or discard",
    "INVALID_TRIAGE_ACTION"
  );
}

async function listAllMatchingRuns(
  runRepo: WorkflowRunInspectionRepo,
  filters: Omit<ListWorkflowRunsOptions, "limit" | "offset">
): Promise<WorkflowRunDto[]> {
  const pageSize = 200;
  const results: WorkflowRunDto[] = [];
  let offset = 0;

  while (true) {
    const page = await runRepo.list({ ...filters, limit: pageSize, offset });
    results.push(...page.items);
    if (page.items.length < pageSize || results.length >= page.total) {
      break;
    }
    offset += pageSize;
  }

  return results;
}

function triggerAsyncResume(
  runId: string,
  resumeFn: (id: string) => Promise<unknown>,
  logger?: WorkflowRunnerLogger
): void {
  void Promise.resolve()
    .then(() => resumeFn(runId))
    .catch((error: unknown) => {
      logger?.error("workflow.run.resume_failed", {
        runId,
        error: error instanceof Error ? error.message : String(error)
      });
    });
}

export function registerWorkflowRunRoutes(
  ctx: CoreModuleContext,
  deps: WorkflowRunRouteDeps
): void {
  const defaultResume = (runId: string) => {
    const runRepo = requireRepo(deps.runRepo);
    const stepRepo = requireRepo(deps.stepRepo);
    return executeWorkflowRun(runId, {
      runRepo,
      stepRepo,
      logger: deps.logger
    });
  };
  const resumeRun = deps.resumeRun ?? defaultResume;

  ctx.adminRoutes.get(
    "/triage",
    async (req) => {
      const runRepo = requireRepo(deps.runRepo);
      const { limit, offset } = parsePagination(req.query);
      const allWaiting = await listAllMatchingRuns(runRepo, { status: "waiting_triage" });
      const filtered = allWaiting.filter((run) => canRoleTriageRun(run, req.user.role));
      return {
        items: filtered.slice(offset, offset + limit),
        total: filtered.length,
        limit,
        offset
      };
    },
    { allowedRoles: ["admin", "editor", "author"] }
  );

  ctx.adminRoutes.post(
    "/runs/:id/triage",
    async (req) => {
      const runRepo = requireRepo(deps.runRepo);
      const stepRepo = requireRepo(deps.stepRepo);
      const id = req.params.id?.trim();
      if (!id) {
        throw new ModuleRouteError(400, "Run ID is required", "INVALID_ID");
      }

      const action = parseTriageAction(req.body);
      let updated: WorkflowRunDto;
      try {
        updated = await applyTriageAction(
          id,
          { id: req.user.id, role: req.user.role },
          action,
          { runRepo, stepRepo }
        );
      } catch (error) {
        if (error instanceof TriageActionError) {
          throw new ModuleRouteError(error.statusCode, error.message, error.code);
        }
        throw error;
      }

      if (action.type === "approve" && updated.status === "pending") {
        triggerAsyncResume(updated.id, resumeRun, deps.logger);
      }

      return updated;
    },
    { allowedRoles: ["admin", "editor", "author"] }
  );

  ctx.adminRoutes.get(
    "/runs",
    async (req) => {
      const runRepo = requireRepo(deps.runRepo);
      const { limit, offset } = parsePagination(req.query);
      const rawStatus = getQueryString(req.query, "status");
      if (rawStatus !== undefined && !VALID_RUN_STATUSES.has(rawStatus)) {
        throw new ModuleRouteError(400, `Invalid status filter '${rawStatus}'`, "INVALID_STATUS");
      }
      const status = rawStatus as WorkflowRunStatus | undefined;
      const definitionId = getQueryString(req.query, "definitionId");
      const assignedTo = getQueryString(req.query, "assignedTo");

      const filters: Omit<ListWorkflowRunsOptions, "limit" | "offset"> = {
        ...(status !== undefined ? { status } : {}),
        ...(definitionId !== undefined ? { definitionId } : {}),
        ...(assignedTo !== undefined ? { assignedTo } : {})
      };

      if (req.user.role === "author") {
        const allRuns = await listAllMatchingRuns(runRepo, filters);
        const scoped = allRuns.filter((run) => canAuthorAccessRun(run, req.user.id));
        return {
          items: scoped.slice(offset, offset + limit),
          total: scoped.length,
          limit,
          offset
        };
      }

      return runRepo.list({ ...filters, limit, offset });
    },
    { allowedRoles: ["admin", "editor", "author"] }
  );

  ctx.adminRoutes.get(
    "/runs/:id",
    async (req) => {
      const runRepo = requireRepo(deps.runRepo);
      const stepRepo = requireRepo(deps.stepRepo);
      const id = req.params.id?.trim();
      if (!id) {
        throw new ModuleRouteError(400, "Run ID is required", "INVALID_ID");
      }

      const run = await runRepo.getById(id);
      if (!run) {
        throw new ModuleRouteError(404, "Workflow run not found", "NOT_FOUND");
      }

      if (req.user.role === "author" && !canAuthorAccessRun(run, req.user.id)) {
        throw new ModuleRouteError(403, "You do not have access to this workflow run", "FORBIDDEN");
      }

      const steps = await stepRepo.listByRunId(run.id);
      return {
        ...run,
        steps
      };
    },
    { allowedRoles: ["admin", "editor", "author"] }
  );

  ctx.adminRoutes.post(
    "/runs/:id/retry",
    async (req) => {
      const runRepo = requireRepo(deps.runRepo);
      const id = req.params.id?.trim();
      if (!id) {
        throw new ModuleRouteError(400, "Run ID is required", "INVALID_ID");
      }

      const existing = await runRepo.getById(id);
      if (!existing) {
        throw new ModuleRouteError(404, "Workflow run not found", "NOT_FOUND");
      }

      if (existing.status !== "failed") {
        throw new ModuleRouteError(
          409,
          `Cannot retry workflow run '${id}' with status '${existing.status}'; only 'failed' runs can be retried.`,
          "INVALID_RUN_STATUS"
        );
      }

      const updated = await retryFailedWorkflowRun(id, runRepo);
      if (!updated) {
        throw new ModuleRouteError(404, "Workflow run not found", "NOT_FOUND");
      }

      triggerAsyncResume(updated.id, resumeRun, deps.logger);
      return updated;
    },
    { allowedRoles: ["admin", "editor"] }
  );
}
