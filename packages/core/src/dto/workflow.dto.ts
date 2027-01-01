export interface WorkflowAuditLogDto {
  id: string;
  contentId: string;
  actorId: string | null;
  actorType: "user" | "system";
  action: string;
  fromStatus: string | null;
  toStatus: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface WorkflowCommentDto {
  id: string;
  contentId: string;
  parentId: string | null;
  authorId: string | null;
  kind: "comment" | "changes_requested" | "approved";
  body: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowApprovalDto {
  id: string;
  contentId: string;
  cycleNumber: number;
  approverId: string;
  decision: "approved" | "changes_requested";
  note: string | null;
  createdAt: string;
}

export interface WorkflowReferenceDto {
  id: string;
  contentId: string;
  kind: "url" | "media";
  url: string | null;
  mediaId: string | null;
  title: string;
  note: string;
  source: "manual";
  createdBy: string | null;
  createdAt: string;
}

export interface WorkflowNotificationDto {
  id: string;
  contentId: string | null;
  eventType: string;
  recipientEmail: string;
  subject: string;
  bodyText: string;
  status: "pending" | "sending" | "sent" | "failed";
  attempts: number;
  maxAttempts: number;
  nextAttemptAt: string;
  lastError: string | null;
  sentAt: string | null;
  createdAt: string;
  updatedAt: string;
}
