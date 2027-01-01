import {
  MAX_AI_NODES_PER_GRAPH,
  WORKFLOW_NODE_TYPES,
  type WorkflowEdge,
  type WorkflowNode,
  type WorkflowNodeType,
  type WorkflowValidationError,
  type WorkflowValidationResult,
} from "./types.ts";

const NODE_TYPE_SET = new Set<string>(WORKFLOW_NODE_TYPES);
const SECRET_KEY_PATTERN = /(apikey|api_key|password|imappass|imap_pass|secret|token)/i;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function findSecretKeys(
  value: unknown,
  path: string,
  nodeId: string,
  errors: WorkflowValidationError[]
): void {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      findSecretKeys(value[i], `${path}[${i}]`, nodeId, errors);
    }
    return;
  }

  if (!isPlainObject(value)) {
    return;
  }

  for (const [key, entry] of Object.entries(value)) {
    const nextPath = path ? `${path}.${key}` : key;
    if (SECRET_KEY_PATTERN.test(key)) {
      errors.push({
        code: "FORBIDDEN_SECRET_KEY",
        message: `Node "${nodeId}" config must not contain secret-like key "${key}"`,
        nodeId,
        path: nextPath,
      });
    }
    findSecretKeys(entry, nextPath, nodeId, errors);
  }
}

function hasCycles(nodeIds: string[], edges: WorkflowEdge[]): boolean {
  const inDegree = new Map<string, number>();
  const adjacency = new Map<string, string[]>();

  for (const id of nodeIds) {
    inDegree.set(id, 0);
    adjacency.set(id, []);
  }

  for (const edge of edges) {
    if (edge.source === edge.target) {
      return true;
    }
    if (!inDegree.has(edge.source) || !inDegree.has(edge.target)) {
      continue;
    }
    adjacency.get(edge.source)!.push(edge.target);
    inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1);
  }

  const queue: string[] = [];
  for (const [id, degree] of inDegree.entries()) {
    if (degree === 0) {
      queue.push(id);
    }
  }

  let visited = 0;
  while (queue.length > 0) {
    const current = queue.shift()!;
    visited += 1;
    for (const next of adjacency.get(current) ?? []) {
      const nextDegree = (inDegree.get(next) ?? 0) - 1;
      inDegree.set(next, nextDegree);
      if (nextDegree === 0) {
        queue.push(next);
      }
    }
  }

  return visited !== nodeIds.length;
}

export function validateWorkflowGraph(graph: unknown): WorkflowValidationResult {
  const errors: WorkflowValidationError[] = [];

  if (!isPlainObject(graph)) {
    return {
      valid: false,
      errors: [
        {
          code: "INVALID_GRAPH",
          message: "Workflow graph must be a JSON object",
        },
      ],
    };
  }

  const { entryNodeId, nodes, edges } = graph;

  if (typeof entryNodeId !== "string" || entryNodeId.trim() === "") {
    errors.push({
      code: "INVALID_ENTRY_NODE",
      message: "Workflow graph must define a non-empty entryNodeId",
    });
  }

  if (!Array.isArray(nodes)) {
    errors.push({
      code: "INVALID_NODES",
      message: "Workflow graph nodes must be an array",
    });
    return { valid: false, errors };
  }

  if (!Array.isArray(edges)) {
    errors.push({
      code: "INVALID_EDGES",
      message: "Workflow graph edges must be an array",
    });
    return { valid: false, errors };
  }

  const validNodes: WorkflowNode[] = [];
  const nodeById = new Map<string, WorkflowNode>();
  const inputNodes: WorkflowNode[] = [];
  let aiNodeCount = 0;

  for (let i = 0; i < nodes.length; i += 1) {
    const rawNode = nodes[i];
    if (!isPlainObject(rawNode)) {
      errors.push({
        code: "INVALID_NODE",
        message: `Node at index ${i} must be an object`,
        path: `nodes[${i}]`,
      });
      continue;
    }

    const id = rawNode.id;
    const type = rawNode.type;
    const position = rawNode.position;
    const config = rawNode.config;

    if (typeof id !== "string" || id.trim() === "") {
      errors.push({
        code: "INVALID_NODE_ID",
        message: `Node at index ${i} must have a non-empty string id`,
        path: `nodes[${i}].id`,
      });
      continue;
    }

    if (nodeById.has(id)) {
      errors.push({
        code: "DUPLICATE_NODE_ID",
        message: `Duplicate node id "${id}"`,
        nodeId: id,
      });
      continue;
    }

    if (typeof type !== "string" || !NODE_TYPE_SET.has(type)) {
      errors.push({
        code: "INVALID_NODE_TYPE",
        message: `Node "${id}" has unsupported type "${String(type)}"`,
        nodeId: id,
      });
      continue;
    }

    if (
      !isPlainObject(position) ||
      typeof position.x !== "number" ||
      !Number.isFinite(position.x) ||
      typeof position.y !== "number" ||
      !Number.isFinite(position.y)
    ) {
      errors.push({
        code: "INVALID_NODE_POSITION",
        message: `Node "${id}" must have finite numeric position { x, y }`,
        nodeId: id,
      });
    }

    if (!isPlainObject(config)) {
      errors.push({
        code: "INVALID_NODE_CONFIG",
        message: `Node "${id}" config must be an object`,
        nodeId: id,
      });
    } else {
      findSecretKeys(config, `nodes[${i}].config`, id, errors);
    }

    const typedNode = rawNode as unknown as WorkflowNode;
    validNodes.push(typedNode);
    nodeById.set(id, typedNode);

    if ((type as WorkflowNodeType) === "input") {
      inputNodes.push(typedNode);
    } else if ((type as WorkflowNodeType) === "ai") {
      aiNodeCount += 1;
    }
  }

  if (inputNodes.length !== 1) {
    errors.push({
      code: "INVALID_INPUT_COUNT",
      message: `Workflow graph must contain exactly 1 "input" node (found ${inputNodes.length})`,
    });
  } else if (typeof entryNodeId === "string" && entryNodeId !== inputNodes[0].id) {
    errors.push({
      code: "INVALID_ENTRY_NODE",
      message: `entryNodeId "${entryNodeId}" must match the "input" node "${inputNodes[0].id}"`,
      nodeId: inputNodes[0].id,
    });
  }

  if (aiNodeCount > MAX_AI_NODES_PER_GRAPH) {
    errors.push({
      code: "TOO_MANY_AI_NODES",
      message: `Workflow graph may contain at most ${MAX_AI_NODES_PER_GRAPH} "ai" nodes (found ${aiNodeCount})`,
    });
  }

  const validEdges: WorkflowEdge[] = [];
  const edgeIds = new Set<string>();
  const outgoingBySource = new Map<string, WorkflowEdge[]>();

  for (let i = 0; i < edges.length; i += 1) {
    const rawEdge = edges[i];
    if (!isPlainObject(rawEdge)) {
      errors.push({
        code: "INVALID_EDGE",
        message: `Edge at index ${i} must be an object`,
        path: `edges[${i}]`,
      });
      continue;
    }

    const { id, source, target } = rawEdge;

    if (typeof id !== "string" || id.trim() === "") {
      errors.push({
        code: "INVALID_EDGE_ID",
        message: `Edge at index ${i} must have a non-empty string id`,
        path: `edges[${i}].id`,
      });
      continue;
    }

    if (edgeIds.has(id)) {
      errors.push({
        code: "DUPLICATE_EDGE_ID",
        message: `Duplicate edge id "${id}"`,
        edgeId: id,
      });
      continue;
    }
    edgeIds.add(id);

    if (typeof source !== "string" || !nodeById.has(source)) {
      errors.push({
        code: "DANGLING_EDGE",
        message: `Edge "${id}" source "${String(source)}" does not reference an existing node`,
        edgeId: id,
      });
      continue;
    }

    if (typeof target !== "string" || !nodeById.has(target)) {
      errors.push({
        code: "DANGLING_EDGE",
        message: `Edge "${id}" target "${String(target)}" does not reference an existing node`,
        edgeId: id,
      });
      continue;
    }

    const typedEdge = rawEdge as unknown as WorkflowEdge;
    validEdges.push(typedEdge);

    const list = outgoingBySource.get(source) ?? [];
    list.push(typedEdge);
    outgoingBySource.set(source, list);
  }

  if (
    hasCycles(
      validNodes.map((n) => n.id),
      validEdges
    )
  ) {
    errors.push({
      code: "CYCLE_DETECTED",
      message: "Workflow graph must be acyclic (cycles are not allowed)",
    });
  }

  for (const node of validNodes) {
    if (node.type !== "decision") {
      continue;
    }
    const outgoing = outgoingBySource.get(node.id) ?? [];
    const hasDefault = outgoing.some(
      (edge) => edge.isDefault === true || edge.branchKey === "default"
    );
    if (!hasDefault) {
      errors.push({
        code: "DECISION_MISSING_DEFAULT",
        message: `Decision node "${node.id}" must have at least one outgoing default fallback edge`,
        nodeId: node.id,
      });
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}
