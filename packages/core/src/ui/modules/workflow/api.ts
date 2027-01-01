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
