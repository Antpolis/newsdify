import { apiFetch } from "../../api";

export const WORKFLOW_ROLES = ["admin", "editor", "author"] as const;

export const WORKFLOW_STATUS_OPTIONS = [
  "draft",
  "in_review",
  "changes_requested",
  "approved",
  "scheduled",
  "published"
] as const;

export type WorkflowStatusOption = (typeof WORKFLOW_STATUS_OPTIONS)[number];

export interface WorkflowSmtpSettings {
  enabled: boolean;
  host: string;
  port: number;
  secure: boolean;
  username: string;
  fromEmail: string;
  fromName: string;
}

export interface WorkflowSettings {
  enabledContentTypes: string[];
  roleStatusPermissions: Record<string, string[]>;
  approverRoles: string[];
  requiredApprovals: number;
  smtp: WorkflowSmtpSettings;
}

export interface WorkflowSettingsResponse {
  settings: WorkflowSettings;
  smtpConfigured: boolean;
}

export interface WorkflowTestEmailResponse {
  ok: boolean;
  message?: string;
}

export interface WorkflowApprovalItem {
  id: string;
  contentId: string;
  cycleNumber: number;
  approverId: string;
  decision: "approved" | "changes_requested";
  note: string | null;
  createdAt: string;
}

export interface WorkflowReviewSummary {
  contentId: string;
  type: string;
  slug: string;
  title: string;
  status: string;
  authorId: string | null;
  publishedAt: string | null;
  updatedAt: string;
  cycleNumber: number;
  approvalCount: number;
  requiredApprovals: number;
  approvals: WorkflowApprovalItem[];
  allowedActions: string[];
}

export interface WorkflowCommentAuthor {
  id: string;
  name: string;
  email: string;
}

export interface WorkflowCommentItem {
  id: string;
  contentId: string;
  parentId: string | null;
  authorId: string | null;
  kind: string;
  body: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
  createdAt: string;
  author?: WorkflowCommentAuthor | null;
}

export interface WorkflowReferenceMedia {
  id: string;
  path?: string;
  url?: string;
  alt?: string;
  mimeType?: string;
}

export interface WorkflowReferenceItem {
  id: string;
  contentId: string;
  kind: "url" | "media";
  url: string | null;
  mediaId: string | null;
  title: string;
  note: string;
  createdBy: string | null;
  createdAt: string;
  media?: WorkflowReferenceMedia | null;
}

export interface WorkflowAuditActor {
  id: string | null;
  type: "user" | "system";
  name: string | null;
  email: string | null;
}

export interface WorkflowAuditEntry {
  id: string;
  contentId: string;
  actorId: string | null;
  actorType: "user" | "system";
  action: string;
  fromStatus: string | null;
  toStatus: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  actor: WorkflowAuditActor;
}

export const DEFAULT_WORKFLOW_SETTINGS: WorkflowSettings = {
  enabledContentTypes: ["article"],
  roleStatusPermissions: {
    admin: [...WORKFLOW_STATUS_OPTIONS, "archived"],
    editor: [...WORKFLOW_STATUS_OPTIONS],
    author: ["draft", "in_review"]
  },
  approverRoles: ["admin", "editor"],
  requiredApprovals: 1,
  smtp: {
    enabled: false,
    host: "",
    port: 587,
    secure: false,
    username: "",
    fromEmail: "",
    fromName: "Newsdify Editorial"
  }
};

export async function fetchWorkflowSettings(): Promise<WorkflowSettingsResponse> {
  return apiFetch<WorkflowSettingsResponse>("/api/admin/modules/workflow/settings");
}

export async function updateWorkflowSettings(
  settings: WorkflowSettings
): Promise<WorkflowSettingsResponse> {
  return apiFetch<WorkflowSettingsResponse>("/api/admin/modules/workflow/settings", {
    method: "PUT",
    body: JSON.stringify(settings)
  });
}

export async function sendWorkflowTestEmail(): Promise<WorkflowTestEmailResponse> {
  return apiFetch<WorkflowTestEmailResponse>(
    "/api/admin/modules/workflow/settings/test-email",
    {
      method: "POST"
    }
  );
}

export interface WorkflowQueueItem {
  id: string;
  type: string;
  title: string;
  slug: string;
  status: string;
  authorId: string | null;
  authorName?: string | null;
  publishedAt: string | null;
  updatedAt: string;
  cycleNumber: number;
  approvalCount: number;
  requiredApprovals: number;
}

export interface WorkflowQueueParams {
  status?: string;
  type?: string;
  authorId?: string;
  page?: number;
  pageSize?: number;
}

export interface WorkflowQueueResponse {
  items: WorkflowQueueItem[];
  total: number;
  page: number;
  pageSize: number;
}

export async function fetchWorkflowQueue(
  params: WorkflowQueueParams = {}
): Promise<WorkflowQueueResponse> {
  const query = new URLSearchParams();
  if (params.status) query.set("status", params.status);
  if (params.type) query.set("type", params.type);
  if (params.authorId) query.set("authorId", params.authorId);
  if (params.page) query.set("page", String(params.page));
  if (params.pageSize) query.set("pageSize", String(params.pageSize));
  const qs = query.toString();
  return apiFetch<WorkflowQueueResponse>(
    `/api/admin/modules/workflow/queue${qs ? `?${qs}` : ""}`
  );
}

export async function fetchWorkflowReviewSummary(
  contentId: string
): Promise<WorkflowReviewSummary> {
  return apiFetch<WorkflowReviewSummary>(
    `/api/admin/modules/workflow/content/${encodeURIComponent(contentId)}`
  );
}

export async function submitWorkflowReview(contentId: string): Promise<WorkflowReviewSummary> {
  return apiFetch<WorkflowReviewSummary>(
    `/api/admin/modules/workflow/content/${encodeURIComponent(contentId)}/submit`,
    { method: "POST" }
  );
}

export async function approveWorkflowReview(
  contentId: string,
  note?: string
): Promise<WorkflowReviewSummary> {
  return apiFetch<WorkflowReviewSummary>(
    `/api/admin/modules/workflow/content/${encodeURIComponent(contentId)}/approve`,
    {
      method: "POST",
      body: JSON.stringify(note ? { note } : {})
    }
  );
}

export async function requestWorkflowChanges(
  contentId: string,
  comment: string
): Promise<WorkflowReviewSummary & { comment: WorkflowCommentItem }> {
  return apiFetch<WorkflowReviewSummary & { comment: WorkflowCommentItem }>(
    `/api/admin/modules/workflow/content/${encodeURIComponent(contentId)}/request-changes`,
    {
      method: "POST",
      body: JSON.stringify({ comment })
    }
  );
}

export async function scheduleWorkflowContent(
  contentId: string,
  publishedAt: string
): Promise<WorkflowReviewSummary> {
  return apiFetch<WorkflowReviewSummary>(
    `/api/admin/modules/workflow/content/${encodeURIComponent(contentId)}/schedule`,
    {
      method: "POST",
      body: JSON.stringify({ publishedAt })
    }
  );
}

export async function publishWorkflowContent(contentId: string): Promise<WorkflowReviewSummary> {
  return apiFetch<WorkflowReviewSummary>(
    `/api/admin/modules/workflow/content/${encodeURIComponent(contentId)}/publish`,
    { method: "POST" }
  );
}

export async function fetchWorkflowComments(
  contentId: string
): Promise<{ comments: WorkflowCommentItem[] }> {
  return apiFetch<{ comments: WorkflowCommentItem[] }>(
    `/api/admin/modules/workflow/content/${encodeURIComponent(contentId)}/comments`
  );
}

export async function addWorkflowComment(
  contentId: string,
  body: string,
  parentId?: string | null
): Promise<{ comment: WorkflowCommentItem }> {
  return apiFetch<{ comment: WorkflowCommentItem }>(
    `/api/admin/modules/workflow/content/${encodeURIComponent(contentId)}/comments`,
    {
      method: "POST",
      body: JSON.stringify({ body, parentId: parentId ?? null })
    }
  );
}

export async function resolveWorkflowComment(
  contentId: string,
  commentId: string,
  resolved: boolean
): Promise<{ comment: WorkflowCommentItem }> {
  return apiFetch<{ comment: WorkflowCommentItem }>(
    `/api/admin/modules/workflow/content/${encodeURIComponent(contentId)}/comments/${encodeURIComponent(commentId)}/resolve`,
    {
      method: "PATCH",
      body: JSON.stringify({ resolved })
    }
  );
}

export async function fetchWorkflowReferences(
  contentId: string
): Promise<{ references: WorkflowReferenceItem[] }> {
  return apiFetch<{ references: WorkflowReferenceItem[] }>(
    `/api/admin/modules/workflow/content/${encodeURIComponent(contentId)}/references`
  );
}

export async function addWorkflowUrlReference(
  contentId: string,
  input: { url: string; title?: string; note?: string }
): Promise<{ reference: WorkflowReferenceItem }> {
  return apiFetch<{ reference: WorkflowReferenceItem }>(
    `/api/admin/modules/workflow/content/${encodeURIComponent(contentId)}/references`,
    {
      method: "POST",
      body: JSON.stringify({
        kind: "url",
        url: input.url,
        title: input.title,
        note: input.note
      })
    }
  );
}

export async function addWorkflowMediaReference(
  contentId: string,
  input: { mediaId: string; title?: string; note?: string }
): Promise<{ reference: WorkflowReferenceItem }> {
  return apiFetch<{ reference: WorkflowReferenceItem }>(
    `/api/admin/modules/workflow/content/${encodeURIComponent(contentId)}/references`,
    {
      method: "POST",
      body: JSON.stringify({
        kind: "media",
        mediaId: input.mediaId,
        title: input.title,
        note: input.note
      })
    }
  );
}

export async function deleteWorkflowReference(
  contentId: string,
  referenceId: string
): Promise<{ deleted: boolean; id: string }> {
  return apiFetch<{ deleted: boolean; id: string }>(
    `/api/admin/modules/workflow/content/${encodeURIComponent(contentId)}/references/${encodeURIComponent(referenceId)}`,
    { method: "DELETE" }
  );
}

export async function fetchWorkflowAuditTrail(
  contentId: string
): Promise<{ items: WorkflowAuditEntry[]; limit: number; offset: number }> {
  return apiFetch<{ items: WorkflowAuditEntry[]; limit: number; offset: number }>(
    `/api/admin/modules/workflow/content/${encodeURIComponent(contentId)}/audit`
  );
}

// ---------------------------------------------------------------------------
// Configurable Workflow Engine (SPEC-014) — Definitions, Templates & Test Run
// ---------------------------------------------------------------------------

export const WORKFLOW_NODE_TYPES = [
  "input",
  "ai",
  "triage",
  "decision",
  "create_article"
] as const;

export type WorkflowNodeType = (typeof WORKFLOW_NODE_TYPES)[number];

export const DECISION_OPERATORS = [
  "equals",
  "contains",
  "in",
  "gt",
  "lt",
  "exists"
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

export interface WorkflowNode {
  id: string;
  type: WorkflowNodeType;
  label?: string;
  position: WorkflowNodePosition;
  config:
    | InputNodeConfig
    | AiNodeConfig
    | TriageNodeConfig
    | DecisionNodeConfig
    | CreateArticleNodeConfig
    | Record<string, unknown>;
}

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

export interface WorkflowTemplateItem {
  id: string;
  slug: string;
  name: string;
  description: string;
  isDefault?: boolean;
  graph: WorkflowGraph;
}

export interface WorkflowDefinitionItem {
  id: string;
  slug: string;
  name: string;
  description: string;
  enabled: boolean;
  isTemplate: boolean;
  version: number;
  graph: WorkflowGraph;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowDefinitionsResponse {
  items: WorkflowDefinitionItem[];
  imapConfigured: boolean;
  openaiConfigured: boolean;
}

export interface CreateWorkflowDefinitionPayload {
  slug: string;
  name: string;
  description?: string;
  enabled?: boolean;
  templateId?: string;
  graph?: WorkflowGraph;
}

export interface UpdateWorkflowDefinitionPayload {
  slug?: string;
  name?: string;
  description?: string;
  enabled?: boolean;
  graph?: WorkflowGraph;
}

export interface ManualWorkflowRunPayload {
  from?: string;
  subject?: string;
  bodyText?: string;
  urls?: string[];
  instructions?: string;
}

export interface WorkflowRunItem {
  id: string;
  definitionId: string;
  definitionVersion: number;
  triggerSource: string;
  status: string;
  currentNodeId: string | null;
  createdAt: string;
}

export async function fetchWorkflowTemplates(): Promise<{
  items: WorkflowTemplateItem[];
}> {
  return apiFetch<{ items: WorkflowTemplateItem[] }>(
    "/api/admin/modules/workflow/templates"
  );
}

export async function fetchWorkflowDefinitions(): Promise<WorkflowDefinitionsResponse> {
  return apiFetch<WorkflowDefinitionsResponse>(
    "/api/admin/modules/workflow/definitions"
  );
}

export async function fetchWorkflowDefinition(
  id: string
): Promise<WorkflowDefinitionItem> {
  return apiFetch<WorkflowDefinitionItem>(
    `/api/admin/modules/workflow/definitions/${encodeURIComponent(id)}`
  );
}

export async function createWorkflowDefinition(
  payload: CreateWorkflowDefinitionPayload
): Promise<WorkflowDefinitionItem> {
  return apiFetch<WorkflowDefinitionItem>(
    "/api/admin/modules/workflow/definitions",
    {
      method: "POST",
      body: JSON.stringify(payload)
    }
  );
}

export async function updateWorkflowDefinition(
  id: string,
  payload: UpdateWorkflowDefinitionPayload
): Promise<WorkflowDefinitionItem> {
  return apiFetch<WorkflowDefinitionItem>(
    `/api/admin/modules/workflow/definitions/${encodeURIComponent(id)}`,
    {
      method: "PUT",
      body: JSON.stringify(payload)
    }
  );
}

export async function deleteWorkflowDefinition(
  id: string
): Promise<{ deleted: boolean; id: string }> {
  return apiFetch<{ deleted: boolean; id: string }>(
    `/api/admin/modules/workflow/definitions/${encodeURIComponent(id)}`,
    { method: "DELETE" }
  );
}

export async function runWorkflowDefinition(
  id: string,
  payload: ManualWorkflowRunPayload
): Promise<WorkflowRunItem> {
  return apiFetch<WorkflowRunItem>(
    `/api/admin/modules/workflow/definitions/${encodeURIComponent(id)}/run`,
    {
      method: "POST",
      body: JSON.stringify(payload)
    }
  );
}

// ---------------------------------------------------------------------------
// Editorial Triage Queue (SPEC-014)
// ---------------------------------------------------------------------------

export interface TriageQueueItem {
  id: string;
  definitionId: string;
  definitionVersion: number;
  triggerSource: string;
  triggerRef: string | null;
  status: string;
  currentNodeId: string | null;
  assignedTo: string | null;
  claimedBy: string | null;
  contentId: string | null;
  context: Record<string, unknown>;
  error: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface TriageQueueParams {
  limit?: number;
  offset?: number;
}

export interface TriageQueueResponse {
  items: TriageQueueItem[];
  total: number;
  limit: number;
  offset: number;
}

export type TriageActionPayload =
  | { action: "claim" }
  | { action: "assign"; assignedTo: string }
  | { action: "approve"; contentType?: string; title?: string; notes?: string }
  | { action: "discard"; notes?: string };

export async function fetchTriageQueue(
  params: TriageQueueParams = {}
): Promise<TriageQueueResponse> {
  const query = new URLSearchParams();
  if (params.limit !== undefined) query.set("limit", String(params.limit));
  if (params.offset !== undefined) query.set("offset", String(params.offset));
  const qs = query.toString();
  return apiFetch<TriageQueueResponse>(
    `/api/admin/modules/workflow/triage${qs ? `?${qs}` : ""}`
  );
}

export async function submitTriageAction(
  runId: string,
  payload: TriageActionPayload
): Promise<TriageQueueItem> {
  return apiFetch<TriageQueueItem>(
    `/api/admin/modules/workflow/runs/${encodeURIComponent(runId)}/triage`,
    {
      method: "POST",
      body: JSON.stringify(payload)
    }
  );
}

// ---------------------------------------------------------------------------
// Configurable Workflow Engine (SPEC-014) — Runs & Step Inspector
// ---------------------------------------------------------------------------

export const WORKFLOW_RUN_STATUSES = [
  "pending",
  "running",
  "waiting_triage",
  "completed",
  "discarded",
  "failed"
] as const;

export type WorkflowRunStatus = (typeof WORKFLOW_RUN_STATUSES)[number];

export interface WorkflowRunSummary {
  id: string;
  definitionId: string | null;
  definitionVersion: number;
  triggerSource: "imap" | "manual";
  dedupeKey: string | null;
  status: WorkflowRunStatus;
  currentNodeId: string | null;
  contentId: string | null;
  assignedTo: string | null;
  stepCount: number;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface WorkflowRunStepItem {
  id: string;
  runId: string;
  nodeId: string;
  nodeType: WorkflowNodeType;
  status: "running" | "waiting" | "completed" | "failed" | "skipped";
  input: Record<string, unknown>;
  output: Record<string, unknown>;
  error: string | null;
  actorId: string | null;
  startedAt: string;
  completedAt: string | null;
}

export interface WorkflowRunDetail extends WorkflowRunSummary {
  steps: WorkflowRunStepItem[];
}

export interface WorkflowRunsParams {
  status?: WorkflowRunStatus | "";
  definitionId?: string;
  limit?: number;
  offset?: number;
}

export interface WorkflowRunsResponse {
  items: WorkflowRunSummary[];
  total: number;
  limit: number;
  offset: number;
}

export async function fetchWorkflowRuns(
  params: WorkflowRunsParams = {}
): Promise<WorkflowRunsResponse> {
  const query = new URLSearchParams();
  if (params.status) query.set("status", params.status);
  if (params.definitionId) query.set("definitionId", params.definitionId);
  if (params.limit !== undefined) query.set("limit", String(params.limit));
  if (params.offset !== undefined) query.set("offset", String(params.offset));
  const qs = query.toString();
  return apiFetch<WorkflowRunsResponse>(
    `/api/admin/modules/workflow/runs${qs ? `?${qs}` : ""}`
  );
}

export async function fetchWorkflowRunDetail(id: string): Promise<WorkflowRunDetail> {
  return apiFetch<WorkflowRunDetail>(
    `/api/admin/modules/workflow/runs/${encodeURIComponent(id)}`
  );
}

export async function retryWorkflowRun(id: string): Promise<WorkflowRunSummary> {
  return apiFetch<WorkflowRunSummary>(
    `/api/admin/modules/workflow/runs/${encodeURIComponent(id)}/retry`,
    { method: "POST" }
  );
}
