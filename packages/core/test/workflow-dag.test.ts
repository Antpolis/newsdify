import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { validateWorkflowGraph } from "../src/modules/workflow/engine/validator.ts";
import {
  WORKFLOW_TEMPLATES,
  cloneWorkflowTemplate,
} from "../src/modules/workflow/engine/templates.ts";
import type { WorkflowGraph } from "../src/modules/workflow/engine/types.ts";

function makeBaseGraph(): WorkflowGraph {
  return {
    entryNodeId: "node-input",
    nodes: [
      {
        id: "node-input",
        type: "input",
        label: "Email Input",
        position: { x: 0, y: 120 },
        config: { contentType: "article", markSeen: true },
      },
      {
        id: "node-triage",
        type: "triage",
        label: "Triage",
        position: { x: 300, y: 120 },
        config: { allowedRoles: ["admin", "editor"] },
      },
      {
        id: "node-create",
        type: "create_article",
        label: "Create Article",
        position: { x: 600, y: 120 },
        config: { contentType: "article", status: "draft" },
      },
    ],
    edges: [
      { id: "e1", source: "node-input", target: "node-triage" },
      { id: "e2", source: "node-triage", target: "node-create" },
    ],
  };
}

describe("SPEC-014 workflow DAG templates", () => {
  it("ships 3 built-in cloneable templates that all pass validation", () => {
    assert.equal(WORKFLOW_TEMPLATES.length, 3);

    for (const template of WORKFLOW_TEMPLATES) {
      const result = validateWorkflowGraph(template.graph);
      assert.equal(
        result.valid,
        true,
        `Template "${template.slug}" should be valid, got errors: ${JSON.stringify(result.errors)}`
      );
      assert.equal(result.errors.length, 0);

      for (const node of template.graph.nodes) {
        assert.equal(typeof node.position.x, "number");
        assert.equal(typeof node.position.y, "number");
      }
    }
  });

  it("deep-clones a template by slug without mutating the source", () => {
    const cloned = cloneWorkflowTemplate("fast-intake");
    assert.ok(cloned);
    cloned.nodes[0].position.x = 9999;

    const original = WORKFLOW_TEMPLATES.find((t) => t.slug === "fast-intake");
    assert.ok(original);
    assert.notEqual(original.graph.nodes[0].position.x, 9999);
    assert.equal(cloneWorkflowTemplate("does-not-exist"), null);
  });
});

describe("SPEC-014 workflow DAG validator", () => {
  it("accepts a valid linear graph", () => {
    const result = validateWorkflowGraph(makeBaseGraph());
    assert.equal(result.valid, true);
    assert.deepEqual(result.errors, []);
  });

  it("rejects non-object graph payloads", () => {
    const result = validateWorkflowGraph(null);
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((e) => e.code === "INVALID_GRAPH"));
  });

  it("rejects graphs with zero input nodes", () => {
    const graph = makeBaseGraph();
    graph.nodes = graph.nodes.filter((n) => n.type !== "input");
    const result = validateWorkflowGraph(graph);
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((e) => e.code === "INVALID_INPUT_COUNT"));
  });

  it("rejects graphs with multiple input nodes", () => {
    const graph = makeBaseGraph();
    graph.nodes.push({
      id: "node-input-2",
      type: "input",
      label: "Second Input",
      position: { x: 0, y: 260 },
      config: {},
    });
    const result = validateWorkflowGraph(graph);
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((e) => e.code === "INVALID_INPUT_COUNT"));
  });

  it("rejects entryNodeId that does not point to the input node", () => {
    const graph = makeBaseGraph();
    graph.entryNodeId = "node-triage";
    const result = validateWorkflowGraph(graph);
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((e) => e.code === "INVALID_ENTRY_NODE"));
  });

  it("rejects invalid node types", () => {
    const graph = makeBaseGraph() as unknown as {
      entryNodeId: string;
      nodes: Array<Record<string, unknown>>;
      edges: Array<Record<string, unknown>>;
    };
    graph.nodes.push({
      id: "node-bad",
      type: "shell_exec",
      position: { x: 100, y: 100 },
      config: {},
    });
    const result = validateWorkflowGraph(graph);
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((e) => e.code === "INVALID_NODE_TYPE"));
  });

  it("rejects duplicate node IDs", () => {
    const graph = makeBaseGraph();
    graph.nodes.push({ ...graph.nodes[1] });
    const result = validateWorkflowGraph(graph);
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((e) => e.code === "DUPLICATE_NODE_ID"));
  });

  it("rejects dangling edge endpoints", () => {
    const graph = makeBaseGraph();
    graph.edges.push({
      id: "e-dangling",
      source: "node-triage",
      target: "node-missing",
    });
    const result = validateWorkflowGraph(graph);
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((e) => e.code === "DANGLING_EDGE"));
  });

  it("rejects duplicate edge IDs", () => {
    const graph = makeBaseGraph();
    graph.edges.push({ ...graph.edges[0] });
    const result = validateWorkflowGraph(graph);
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((e) => e.code === "DUPLICATE_EDGE_ID"));
  });

  it("rejects self-loops and multi-node cycles", () => {
    const selfLoop = makeBaseGraph();
    selfLoop.edges.push({
      id: "e-self",
      source: "node-triage",
      target: "node-triage",
    });
    const selfResult = validateWorkflowGraph(selfLoop);
    assert.equal(selfResult.valid, false);
    assert.ok(selfResult.errors.some((e) => e.code === "CYCLE_DETECTED"));

    const cycle = makeBaseGraph();
    cycle.edges.push({
      id: "e-back",
      source: "node-create",
      target: "node-triage",
    });
    const cycleResult = validateWorkflowGraph(cycle);
    assert.equal(cycleResult.valid, false);
    assert.ok(cycleResult.errors.some((e) => e.code === "CYCLE_DETECTED"));
  });

  it("rejects decision nodes missing a default fallback edge", () => {
    const graph: WorkflowGraph = {
      entryNodeId: "n-in",
      nodes: [
        { id: "n-in", type: "input", position: { x: 0, y: 0 }, config: {} },
        {
          id: "n-dec",
          type: "decision",
          position: { x: 200, y: 0 },
          config: {
            rules: [
              {
                field: "ai.confidence",
                operator: "gt",
                value: 0.8,
                branchKey: "high_confidence",
              },
            ],
          },
        },
        {
          id: "n-out",
          type: "create_article",
          position: { x: 400, y: 0 },
          config: { status: "draft" },
        },
      ],
      edges: [
        { id: "e1", source: "n-in", target: "n-dec" },
        {
          id: "e2",
          source: "n-dec",
          target: "n-out",
          branchKey: "high_confidence",
        },
      ],
    };
    const result = validateWorkflowGraph(graph);
    assert.equal(result.valid, false);
    assert.ok(
      result.errors.some((e) => e.code === "DECISION_MISSING_DEFAULT")
    );
  });

  it("rejects graphs with more than 3 ai nodes", () => {
    const graph: WorkflowGraph = {
      entryNodeId: "n-in",
      nodes: [
        { id: "n-in", type: "input", position: { x: 0, y: 0 }, config: {} },
        { id: "n-ai-1", type: "ai", position: { x: 200, y: 0 }, config: {} },
        { id: "n-ai-2", type: "ai", position: { x: 400, y: 0 }, config: {} },
        { id: "n-ai-3", type: "ai", position: { x: 600, y: 0 }, config: {} },
        { id: "n-ai-4", type: "ai", position: { x: 800, y: 0 }, config: {} },
      ],
      edges: [
        { id: "e1", source: "n-in", target: "n-ai-1" },
        { id: "e2", source: "n-ai-1", target: "n-ai-2" },
        { id: "e3", source: "n-ai-2", target: "n-ai-3" },
        { id: "e4", source: "n-ai-3", target: "n-ai-4" },
      ],
    };
    const result = validateWorkflowGraph(graph);
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((e) => e.code === "TOO_MANY_AI_NODES"));
  });

  it("rejects secret-like keys nested in node configs", () => {
    const secretKeys = ["apiKey", "password", "secret", "token", "imapPass"];
    for (const key of secretKeys) {
      const graph = makeBaseGraph();
      (graph.nodes[0].config as Record<string, unknown>).nested = {
        [key]: "plain-value",
      };
      const result = validateWorkflowGraph(graph);
      assert.equal(result.valid, false, `Expected "${key}" to be rejected`);
      assert.ok(
        result.errors.some((e) => e.code === "FORBIDDEN_SECRET_KEY"),
        `Expected FORBIDDEN_SECRET_KEY for "${key}"`
      );
    }
  });
});
