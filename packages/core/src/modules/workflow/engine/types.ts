export const WORKFLOW_NODE_TYPES = [
  "input",
  "ai",
  "triage",
  "decision",
  "create_article",
] as const;

export type WorkflowNodeType = (typeof WORKFLOW_NODE_TYPES)[number];

export const MAX_AI_NODES_PER_GRAPH = 3;

export const DECISION_OPERATORS = [
  "equals",
  "contains",
  "in",
  "gt",
  "lt",
  "exists",
] as const;

export type DecisionOperator = (typeof DECISION_OPERATORS)[number];

export interface WorkflowNodePosition {
  x: number;
  y: number;
}

export interface InputNodeConfig {
  recipientAddresses?: string[];
  contentType?: string;
  senderAllowlist?: string[];
  trustedFolder?: string;
  processedFolder?: string;
  markSeen?: boolean;
}

export interface AiNodeConfig {
  prompt?: string;
  generateDraft?: boolean;
  enableWebSearch?: boolean;
  maxUrls?: number;
  model?: string;
}

export interface TriageNodeConfig {
  allowedRoles?: string[];
  instructions?: string;
  defaultAssigneeId?: string;
}

export interface DecisionRule {
  field: string;
  operator: DecisionOperator;
  value?: unknown;
  branchKey: string;
}

export interface DecisionNodeConfig {
  rules: DecisionRule[];
}

export interface CreateArticleNodeConfig {
  contentType?: string;
  defaultAuthorId?: string;
  status?: "draft";
}

interface WorkflowNodeBase<TType extends WorkflowNodeType, TConfig> {
  id: string;
  type: TType;
  label?: string;
  position: WorkflowNodePosition;
  config: TConfig;
}

export type InputWorkflowNode = WorkflowNodeBase<"input", InputNodeConfig>;
export type AiWorkflowNode = WorkflowNodeBase<"ai", AiNodeConfig>;
export type TriageWorkflowNode = WorkflowNodeBase<"triage", TriageNodeConfig>;
export type DecisionWorkflowNode = WorkflowNodeBase<
  "decision",
  DecisionNodeConfig
>;
export type CreateArticleWorkflowNode = WorkflowNodeBase<
  "create_article",
  CreateArticleNodeConfig
>;

export type WorkflowNode =
  | InputWorkflowNode
  | AiWorkflowNode
  | TriageWorkflowNode
  | DecisionWorkflowNode
  | CreateArticleWorkflowNode;

export interface WorkflowEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
  branchKey?: string;
  isDefault?: boolean;
}

export interface WorkflowGraph {
  entryNodeId: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
}

export interface WorkflowEmailContext {
  messageId?: string;
  from?: string;
  to?: string[];
  subject?: string;
  bodyText?: string;
  urls?: string[];
  folder?: string;
}

export interface WorkflowAiContext {
  summary?: string;
  references?: string[];
  suggestedTitle?: string;
  draftBody?: string;
  tags?: string[];
  category?: string;
  confidence?: number;
}

export interface WorkflowTriageContext {
  decision?: "approve" | "discard" | "claim" | "assign";
  assignedTo?: string;
  contentType?: string;
  title?: string;
  notes?: string;
  actorId?: string;
}

export interface WorkflowRunContext {
  email?: WorkflowEmailContext;
  ai?: WorkflowAiContext;
  triage?: WorkflowTriageContext;
  mediaIds?: string[];
  references?: string[];
  contentId?: string;
  [key: string]: unknown;
}

export interface WorkflowTemplate {
  id: string;
  slug: string;
  name: string;
  description: string;
  isDefault?: boolean;
  graph: WorkflowGraph;
}

export interface WorkflowValidationError {
  code: string;
  message: string;
  nodeId?: string;
  edgeId?: string;
  path?: string;
}

export interface WorkflowValidationResult {
  valid: boolean;
  errors: WorkflowValidationError[];
}
