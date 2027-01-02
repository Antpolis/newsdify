import assert from "node:assert/strict";
import test from "node:test";
import type {
  WorkflowRunDto,
  WorkflowRunStepDto
} from "../src/dto/workflow-engine.dto.ts";
import {
  evaluateDecisionNode,
  executeDecisionNode,
  getSafeDotPath,
  isSafeFieldPath
} from "../src/modules/workflow/engine/nodes/decision.node.ts";
import {
  applyTriageAction,
  executeTriageNode,
  TriageActionError
} from "../src/modules/workflow/engine/nodes/triage.node.ts";
import type {
  DecisionWorkflowNode,
  TriageWorkflowNode,
  WorkflowGraph,
  WorkflowRunContext
} from "../src/modules/workflow/engine/types.ts";

function makeInMemoryStores(initialRun: WorkflowRunDto) {
  let run: WorkflowRunDto = structuredClone(initialRun);
  const steps: WorkflowRunStepDto[] = [];

  const runRepo = {
    async getById(id: string) {
      return id === run.id ? structuredClone(run) : null;
    },
    async updateState(id: string, input: Record<string, unknown>) {
      if (id !== run.id) return null;
      run = {
        ...run,
        ...input,
        completedAt:
          input.completedAt instanceof Date
            ? input.completedAt.toISOString()
            : (input.completedAt as string | null | undefined) ?? run.completedAt,
        updatedAt: new Date().toISOString()
      };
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
      actorId?: string | null;
      startedAt?: Date;
    }) {
      const step: WorkflowRunStepDto = {
        id: `step-${steps.length + 1}`,
        runId: input.runId,
        nodeId: input.nodeId,
        nodeType: input.nodeType,
        status: input.status ?? "running",
        input: input.input ?? {},
        output: {},
        error: null,
        actorId: input.actorId ?? null,
        startedAt: (input.startedAt ?? new Date()).toISOString(),
        completedAt: null
      };
      steps.push(step);
      return structuredClone(step);
    },
    async completeStep(id: string, output: Record<string, unknown>, completedAt: Date = new Date()) {
      const step = steps.find((s) => s.id === id);
      if (!step) return null;
      step.status = "completed";
      step.output = output;
      step.completedAt = completedAt.toISOString();
      return structuredClone(step);
    }
  };

  return {
    runRepo,
    stepRepo,
    getRun: () => run,
    getSteps: () => steps
  };
}

test("decision node evaluates all 6 operators and falls back to default", () => {
  const node: DecisionWorkflowNode = {
    id: "dec-1",
    type: "decision",
    position: { x: 0, y: 0 },
    config: {
      rules: [
        { field: "ai.confidence", operator: "gt", value: 0.9, branchKey: "high_confidence" },
        { field: "ai.confidence", operator: "lt", value: 0.2, branchKey: "low_confidence" },
        { field: "ai.category", operator: "equals", value: "breaking", branchKey: "breaking" },
        { field: "email.subject", operator: "contains", value: "URGENT", branchKey: "urgent" },
        { field: "ai.category", operator: "in", value: ["sports", "tech"], branchKey: "vertical" },
        { field: "triage.notes", operator: "exists", branchKey: "has_notes" }
      ]
    }
  };

  assert.equal(
    evaluateDecisionNode(node, { ai: { confidence: 0.95 } }).branchKey,
    "high_confidence"
  );
  assert.equal(
    evaluateDecisionNode(node, { ai: { confidence: 0.1 } }).branchKey,
    "low_confidence"
  );
  assert.equal(
    evaluateDecisionNode(node, { ai: { confidence: 0.5, category: "breaking" } }).branchKey,
    "breaking"
  );
  assert.equal(
    evaluateDecisionNode(node, { email: { subject: "URGENT press release" } }).branchKey,
    "urgent"
  );
  assert.equal(
    evaluateDecisionNode(node, { ai: { category: "tech" } }).branchKey,
    "vertical"
  );
  assert.equal(
    evaluateDecisionNode(node, { triage: { notes: "check source" } }).branchKey,
    "has_notes"
  );

  const fallback = evaluateDecisionNode(node, { ai: { confidence: 0.5, category: "culture" } });
  assert.equal(fallback.branchKey, "default");
  assert.equal(fallback.usedDefault, true);
  assert.equal(fallback.matchedRule, null);

  const outcome = executeDecisionNode({ node, context: { ai: { category: "sports" } } });
  assert.equal(outcome.kind, "continue");
  if (outcome.kind === "continue") {
    assert.equal(outcome.branchKey, "vertical");
  }
});

test("decision node blocks prototype pollution and disallowed roots", () => {
  const context: WorkflowRunContext = {
    email: { subject: "hello" }
  };

  assert.equal(isSafeFieldPath("__proto__.polluted"), false);
  assert.equal(isSafeFieldPath("email.__proto__.toString"), false);
  assert.equal(isSafeFieldPath("ai.constructor.prototype"), false);
  assert.equal(isSafeFieldPath("secrets.apiKey"), false);
  assert.equal(isSafeFieldPath("email.subject"), true);

  assert.equal(getSafeDotPath(context, "email.__proto__"), undefined);
  assert.equal(getSafeDotPath(context, "email.constructor"), undefined);
  assert.equal(getSafeDotPath(context, "email.toString"), undefined);
  assert.equal(getSafeDotPath(context, "secrets.OPENAI_API_KEY"), undefined);
  assert.equal(getSafeDotPath(context, "email.subject"), "hello");
});

test("triage node pauses run and applyTriageAction enforces RBAC and actions", async () => {
  const triageNode: TriageWorkflowNode = {
    id: "triage-1",
    type: "triage",
    position: { x: 0, y: 0 },
    config: {}
  };

  const pauseOutcome = executeTriageNode({ node: triageNode });
  assert.equal(pauseOutcome.kind, "pause_triage");

  const graph: WorkflowGraph = {
    entryNodeId: "triage-1",
    nodes: [
      triageNode,
      {
        id: "create-1",
        type: "create_article",
        position: { x: 100, y: 0 },
        config: {}
      }
    ],
    edges: [{ id: "e1", source: "triage-1", target: "create-1" }]
  };

  const baseRun: WorkflowRunDto = {
    id: "run-1",
    definitionId: "def-1",
    definitionVersion: 1,
    graphSnapshot: graph as unknown as Record<string, unknown>,
    triggerSource: "manual",
    dedupeKey: null,
    status: "waiting_triage",
    currentNodeId: "triage-1",
    context: { email: { subject: "Tip" } },
    contentId: null,
    assignedTo: null,
    stepCount: 1,
    lastError: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    completedAt: null
  };

  // Disallowed role (author when default allowedRoles is ["admin", "editor"])
  const store = makeInMemoryStores(baseRun);
  await assert.rejects(
    () =>
      applyTriageAction(
        "run-1",
        { id: "user-author", role: "author" },
        { type: "claim" },
        store
      ),
    (err: unknown) => err instanceof TriageActionError && err.statusCode === 403
  );

  // Claim
  const claimed = await applyTriageAction(
    "run-1",
    { id: "user-editor", role: "editor" },
    { type: "claim" },
    store
  );
  assert.equal(claimed.assignedTo, "user-editor");
  assert.equal(claimed.status, "waiting_triage");

  // Assign
  const assigned = await applyTriageAction(
    "run-1",
    { id: "user-admin", role: "admin" },
    { type: "assign", assignedTo: "user-editor-2" },
    store
  );
  assert.equal(assigned.assignedTo, "user-editor-2");

  // Approve with overrides
  const approved = await applyTriageAction(
    "run-1",
    { id: "user-editor-2", role: "editor" },
    { type: "approve", contentType: "news", title: "Edited Headline", notes: "Verified" },
    store
  );
  assert.equal(approved.status, "pending");
  assert.equal(approved.currentNodeId, "create-1");
  const triageCtx = (approved.context as WorkflowRunContext).triage;
  assert.equal(triageCtx?.contentType, "news");
  assert.equal(triageCtx?.title, "Edited Headline");
  assert.equal(triageCtx?.notes, "Verified");
  assert.equal(store.getSteps().length, 1);
  assert.equal(store.getSteps()[0].actorId, "user-editor-2");

  // Calling triage on non-waiting_triage run returns 409
  await assert.rejects(
    () =>
      applyTriageAction(
        "run-1",
        { id: "user-admin", role: "admin" },
        { type: "discard" },
        store
      ),
    (err: unknown) => err instanceof TriageActionError && err.statusCode === 409
  );
});

test("triage node allows author when configured in allowedRoles and supports discard", async () => {
  const graph: WorkflowGraph = {
    entryNodeId: "triage-1",
    nodes: [
      {
        id: "triage-1",
        type: "triage",
        position: { x: 0, y: 0 },
        config: { allowedRoles: ["admin", "editor", "author"] }
      }
    ],
    edges: []
  };

  const store = makeInMemoryStores({
    id: "run-2",
    definitionId: "def-1",
    definitionVersion: 1,
    graphSnapshot: graph as unknown as Record<string, unknown>,
    triggerSource: "imap",
    dedupeKey: null,
    status: "waiting_triage",
    currentNodeId: "triage-1",
    context: {},
    contentId: null,
    assignedTo: null,
    stepCount: 1,
    lastError: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    completedAt: null
  });

  const discarded = await applyTriageAction(
    "run-2",
    { id: "user-author", role: "author" },
    { type: "discard", notes: "spam" },
    store
  );
  assert.equal(discarded.status, "discarded");
  assert.equal((discarded.context as WorkflowRunContext).triage?.decision, "discard");
  assert.equal((discarded.context as WorkflowRunContext).triage?.notes, "spam");
});
