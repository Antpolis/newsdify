export interface WorkflowDefinitionDto {
  id: string;
  slug: string;
  name: string;
  description: string;
  isTemplate: boolean;
  enabled: boolean;
  version: number;
  graph: Record<string, unknown>;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowRunDto {
  id: string;
  definitionId: string | null;
  definitionVersion: number;
  graphSnapshot: Record<string, unknown>;
  triggerSource: "imap" | "manual";
  dedupeKey: string | null;
  status: "pending" | "running" | "waiting_triage" | "completed" | "discarded" | "failed";
  currentNodeId: string | null;
  context: Record<string, unknown>;
  contentId: string | null;
  assignedTo: string | null;
  stepCount: number;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface WorkflowRunStepDto {
  id: string;
  runId: string;
  nodeId: string;
  nodeType: "input" | "ai" | "triage" | "decision" | "create_article";
  status: "running" | "waiting" | "completed" | "failed" | "skipped";
  input: Record<string, unknown>;
  output: Record<string, unknown>;
  error: string | null;
  actorId: string | null;
  startedAt: string;
  completedAt: string | null;
}
