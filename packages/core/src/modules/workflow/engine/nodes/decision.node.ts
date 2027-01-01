import type { WorkflowNodeOutcome } from "../runner.ts";
import type {
  DecisionOperator,
  DecisionRule,
  DecisionWorkflowNode,
  WorkflowRunContext
} from "../types.ts";

const BLOCKED_PATH_SEGMENTS = new Set(["__proto__", "constructor", "prototype"]);
const ALLOWED_PATH_ROOTS = new Set(["email", "ai", "triage"]);

export interface DecisionEvaluationResult {
  branchKey: string;
  matchedRule: DecisionRule | null;
  usedDefault: boolean;
}

export function isSafeFieldPath(field: string): boolean {
  if (typeof field !== "string" || field.trim().length === 0) {
    return false;
  }
  const segments = field.split(".");
  if (segments.length < 2) {
    return false;
  }
  if (!ALLOWED_PATH_ROOTS.has(segments[0])) {
    return false;
  }
  return segments.every(
    (segment) => segment.length > 0 && !BLOCKED_PATH_SEGMENTS.has(segment)
  );
}

export function getSafeDotPath(context: WorkflowRunContext, field: string): unknown {
  if (!isSafeFieldPath(field)) {
    return undefined;
  }

  const segments = field.split(".");
  let current: unknown = context;

  for (const segment of segments) {
    if (current === null || current === undefined || typeof current !== "object") {
      return undefined;
    }
    if (!Object.prototype.hasOwnProperty.call(current, segment)) {
      return undefined;
    }
    current = (current as Record<string, unknown>)[segment];
  }

  return current;
}

export function evaluateDecisionOperator(
  operator: DecisionOperator,
  actual: unknown,
  expected: unknown
): boolean {
  switch (operator) {
    case "equals":
      return actual === expected;
    case "contains":
      if (typeof actual === "string" && typeof expected === "string") {
        return actual.includes(expected);
      }
      if (Array.isArray(actual)) {
        return actual.includes(expected);
      }
      return false;
    case "in":
      return Array.isArray(expected) && expected.includes(actual);
    case "gt":
      return typeof actual === "number" && typeof expected === "number" && actual > expected;
    case "lt":
      return typeof actual === "number" && typeof expected === "number" && actual < expected;
    case "exists":
      return actual !== undefined && actual !== null;
    default:
      return false;
  }
}

export function evaluateDecisionNode(
  node: DecisionWorkflowNode,
  context: WorkflowRunContext
): DecisionEvaluationResult {
  const rules = Array.isArray(node.config?.rules) ? node.config.rules : [];

  for (const rule of rules) {
    const actual = getSafeDotPath(context, rule.field);
    if (evaluateDecisionOperator(rule.operator, actual, rule.value)) {
      return {
        branchKey: rule.branchKey,
        matchedRule: rule,
        usedDefault: false
      };
    }
  }

  return {
    branchKey: "default",
    matchedRule: null,
    usedDefault: true
  };
}

export function executeDecisionNode(args: {
  node: DecisionWorkflowNode;
  context: WorkflowRunContext;
}): WorkflowNodeOutcome {
  const result = evaluateDecisionNode(args.node, args.context);
  return {
    kind: "continue",
    branchKey: result.branchKey,
    output: {
      branchKey: result.branchKey,
      usedDefault: result.usedDefault,
      matchedRule: result.matchedRule
    }
  };
}
