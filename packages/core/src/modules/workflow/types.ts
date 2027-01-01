export const WORKFLOW_SETTINGS_NAMESPACE = "workflow" as const;

export const WORKFLOW_STATUS_VALUES = [
  "draft",
  "in_review",
  "changes_requested",
  "approved",
  "scheduled",
  "published",
  "archived"
] as const;

export type WorkflowStatus = (typeof WORKFLOW_STATUS_VALUES)[number];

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

export const DEFAULT_WORKFLOW_SETTINGS: WorkflowSettings = {
  enabledContentTypes: ["article", "page"],
  roleStatusPermissions: {
    admin: [...WORKFLOW_STATUS_VALUES],
    editor: ["draft", "in_review", "changes_requested", "approved", "scheduled", "published"],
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
