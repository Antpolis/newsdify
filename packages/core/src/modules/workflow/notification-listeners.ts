import { eq, inArray } from "drizzle-orm";
import type { NewsdifyDatabase } from "../../db/client.js";
import { contents } from "../../db/schema/contents.js";
import { users } from "../../db/schema/users.js";
import { WorkflowCommentRepository } from "../../repo/workflow-comment.repo.js";
import type { WorkflowNotificationOutboxRepository } from "../../repo/workflow-notification-outbox.repo.js";
import type { CoreModuleContext } from "../../interfaces/index.js";
import { resolveWorkflowSmtpConfig } from "./smtp-worker.js";
import type { WorkflowSettingsStorage } from "./storage.js";
import { DEFAULT_WORKFLOW_SETTINGS, type WorkflowSettings } from "./types.js";
import type { WorkflowTransitionEvent } from "./review-routes.js";

export const WORKFLOW_AUTHOR_NOTIFICATION_ACTIONS = new Set([
  "changes_requested",
  "approved",
  "scheduled",
  "published",
  "auto_published"
]);

const MAX_EXCERPT_LENGTH = 240;

export interface WorkflowNotificationUser {
  id: string;
  email: string;
  name?: string | null;
  role?: string | null;
}

export interface WorkflowNotificationContent {
  id: string;
  title: string;
  authorId: string | null;
}

export interface WorkflowCommentAddedEvent {
  contentId: string;
  commentId?: string;
  parentId?: string | null;
  authorId: string;
  body?: string;
}

export interface WorkflowNotificationRecipientStore {
  getContent(contentId: string): Promise<WorkflowNotificationContent | null>;
  getUsersByIds(ids: string[]): Promise<WorkflowNotificationUser[]>;
  getUsersByRoles(roles: string[]): Promise<WorkflowNotificationUser[]>;
  listCommentAuthorIds(contentId: string): Promise<string[]>;
}

export interface WorkflowNotificationListenerOptions {
  ctx: CoreModuleContext;
  storage: WorkflowSettingsStorage | null;
  outbox: Pick<WorkflowNotificationOutboxRepository, "enqueue"> | null;
  store?: WorkflowNotificationRecipientStore | null;
  siteBaseUrl?: string;
}

export interface WorkflowNotificationHandlers {
  handleTransition(event: WorkflowTransitionEvent & { note?: string; body?: string }): Promise<void>;
  handleCommentAdded(event: WorkflowCommentAddedEvent): Promise<void>;
}

export function createWorkflowNotificationRecipientStore(
  db: NewsdifyDatabase
): WorkflowNotificationRecipientStore {
  const comments = new WorkflowCommentRepository(db);

  return {
    async getContent(contentId: string): Promise<WorkflowNotificationContent | null> {
      const [row] = await db
        .select({
          id: contents.id,
          title: contents.title,
          authorId: contents.authorId
        })
        .from(contents)
        .where(eq(contents.id, contentId))
        .limit(1);
      return row ?? null;
    },

    async getUsersByIds(ids: string[]): Promise<WorkflowNotificationUser[]> {
      if (ids.length === 0) {
        return [];
      }
      return db
        .select({
          id: users.id,
          email: users.email,
          name: users.name,
          role: users.role
        })
        .from(users)
        .where(inArray(users.id, ids));
    },

    async getUsersByRoles(roles: string[]): Promise<WorkflowNotificationUser[]> {
      if (roles.length === 0) {
        return [];
      }
      return db
        .select({
          id: users.id,
          email: users.email,
          name: users.name,
          role: users.role
        })
        .from(users)
        .where(inArray(users.role, roles));
    },

    async listCommentAuthorIds(contentId: string): Promise<string[]> {
      const rows = await comments.listByContentId(contentId);
      return rows.map((row) => row.authorId);
    }
  };
}

function truncateExcerpt(text: string | undefined | null): string {
  if (!text) {
    return "";
  }
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) {
    return "";
  }
  return normalized.length > MAX_EXCERPT_LENGTH
    ? `${normalized.slice(0, MAX_EXCERPT_LENGTH - 3)}...`
    : normalized;
}

function deduplicateRecipientEmails(
  usersList: WorkflowNotificationUser[],
  actorId: string
): string[] {
  const seen = new Set<string>();
  const emails: string[] = [];

  for (const user of usersList) {
    if (!user || user.id === actorId) {
      continue;
    }
    const email = user.email?.trim().toLowerCase();
    if (!email || seen.has(email)) {
      continue;
    }
    seen.add(email);
    emails.push(email);
  }

  return emails;
}

function getActionSummary(action: string): { label: string; summary: string } {
  switch (action) {
    case "submitted":
      return { label: "Submitted for review", summary: "has been submitted for editorial review." };
    case "changes_requested":
      return { label: "Changes requested", summary: "has changes requested by a reviewer." };
    case "approved":
      return { label: "Approved", summary: "has been approved." };
    case "scheduled":
      return { label: "Scheduled", summary: "has been scheduled for publishing." };
    case "published":
      return { label: "Published", summary: "has been published." };
    case "auto_published":
      return { label: "Auto-published", summary: "has been automatically published." };
    case "comment_added":
      return { label: "New comment", summary: "has a new editorial comment." };
    default:
      return { label: action, summary: `triggered workflow action "${action}".` };
  }
}

export function formatWorkflowNotificationEmail(params: {
  action: string;
  contentId: string;
  contentTitle: string;
  excerpt?: string;
  siteBaseUrl?: string;
}): { subject: string; bodyText: string } {
  const { label, summary } = getActionSummary(params.action);
  const title = params.contentTitle.trim() || params.contentId;
  const subject = `[Workflow] ${label}: ${title}`;

  const lines: string[] = [`"${title}" ${summary}`];

  const excerpt = truncateExcerpt(params.excerpt);
  if (excerpt) {
    lines.push("", `Note: ${excerpt}`);
  }

  const baseUrl = params.siteBaseUrl?.trim().replace(/\/+$/, "");
  if (baseUrl) {
    lines.push("", `Open in Editor: ${baseUrl}/admin/contents/${params.contentId}`);
  }

  return {
    subject,
    bodyText: lines.join("\n")
  };
}

function resolveSiteBaseUrl(
  settings: WorkflowSettings,
  optionBaseUrl?: string
): string | undefined {
  const fromOption = optionBaseUrl?.trim();
  if (fromOption) {
    return fromOption;
  }
  const fromSettings = (settings as { siteBaseUrl?: unknown }).siteBaseUrl;
  if (typeof fromSettings === "string" && fromSettings.trim().length > 0) {
    return fromSettings.trim();
  }
  return undefined;
}

export function createWorkflowNotificationHandlers(
  options: WorkflowNotificationListenerOptions
): WorkflowNotificationHandlers {
  const { ctx, storage, outbox } = options;
  const store =
    options.store ?? (ctx.db ? createWorkflowNotificationRecipientStore(ctx.db) : null);

  const loadEnabledSettings = async (): Promise<WorkflowSettings | null> => {
    if (!ctx.isEnabled() || !outbox || !store) {
      return null;
    }
    const settings = storage
      ? await storage.getSettings()
      : structuredClone(DEFAULT_WORKFLOW_SETTINGS);
    if (!settings.smtp.enabled) {
      return null;
    }
    if (!resolveWorkflowSmtpConfig(ctx, settings)) {
      return null;
    }
    return settings;
  };

  const enqueueForRecipients = async (params: {
    contentId: string;
    eventType: string;
    recipients: string[];
    subject: string;
    bodyText: string;
  }): Promise<void> => {
    if (!outbox || params.recipients.length === 0) {
      return;
    }
    for (const recipientEmail of params.recipients) {
      await outbox.enqueue({
        contentId: params.contentId,
        eventType: params.eventType,
        recipientEmail,
        subject: params.subject,
        bodyText: params.bodyText
      });
    }
  };

  const handleTransition: WorkflowNotificationHandlers["handleTransition"] = async (event) => {
    try {
      const settings = await loadEnabledSettings();
      if (!settings || !store) {
        return;
      }

      const isSubmitted = event.action === "submitted";
      const isAuthorEvent = WORKFLOW_AUTHOR_NOTIFICATION_ACTIONS.has(event.action);
      if (!isSubmitted && !isAuthorEvent) {
        return;
      }

      const content = await store.getContent(event.contentId);
      let candidateUsers: WorkflowNotificationUser[] = [];

      if (isSubmitted) {
        const approverRoles = Array.isArray(settings.approverRoles) ? settings.approverRoles : [];
        candidateUsers = await store.getUsersByRoles(approverRoles);
      } else if (content?.authorId) {
        candidateUsers = await store.getUsersByIds([content.authorId]);
      }

      const recipients = deduplicateRecipientEmails(candidateUsers, event.actorId);
      if (recipients.length === 0) {
        return;
      }

      const { subject, bodyText } = formatWorkflowNotificationEmail({
        action: event.action,
        contentId: event.contentId,
        contentTitle: content?.title ?? event.contentId,
        excerpt: event.note ?? event.body,
        siteBaseUrl: resolveSiteBaseUrl(settings, options.siteBaseUrl)
      });

      await enqueueForRecipients({
        contentId: event.contentId,
        eventType: `workflow.${event.action}`,
        recipients,
        subject,
        bodyText
      });
    } catch (error) {
      ctx.logger.error("workflow.notification.enqueue_failed", {
        event: "workflow.transition",
        action: event.action,
        contentId: event.contentId,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  };

  const handleCommentAdded: WorkflowNotificationHandlers["handleCommentAdded"] = async (event) => {
    try {
      const settings = await loadEnabledSettings();
      if (!settings || !store) {
        return;
      }

      const content = await store.getContent(event.contentId);
      const participantIds = await store.listCommentAuthorIds(event.contentId);
      const userIdSet = new Set<string>(participantIds);
      if (content?.authorId) {
        userIdSet.add(content.authorId);
      }
      userIdSet.delete(event.authorId);

      const candidateUsers = await store.getUsersByIds(Array.from(userIdSet));
      const recipients = deduplicateRecipientEmails(candidateUsers, event.authorId);
      if (recipients.length === 0) {
        return;
      }

      const { subject, bodyText } = formatWorkflowNotificationEmail({
        action: "comment_added",
        contentId: event.contentId,
        contentTitle: content?.title ?? event.contentId,
        excerpt: event.body,
        siteBaseUrl: resolveSiteBaseUrl(settings, options.siteBaseUrl)
      });

      await enqueueForRecipients({
        contentId: event.contentId,
        eventType: "workflow.comment_added",
        recipients,
        subject,
        bodyText
      });
    } catch (error) {
      ctx.logger.error("workflow.notification.enqueue_failed", {
        event: "workflow.comment_added",
        contentId: event.contentId,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  };

  return {
    handleTransition,
    handleCommentAdded
  };
}

export function registerWorkflowNotificationListeners(
  options: WorkflowNotificationListenerOptions
): WorkflowNotificationHandlers {
  const handlers = createWorkflowNotificationHandlers(options);

  options.ctx.events.on("workflow.transition", async (payload) => {
    if (!payload || typeof payload !== "object") {
      return;
    }
    await handlers.handleTransition(payload as WorkflowTransitionEvent & { note?: string; body?: string });
  });

  options.ctx.events.on("workflow.comment_added", async (payload) => {
    if (!payload || typeof payload !== "object") {
      return;
    }
    await handlers.handleCommentAdded(payload as WorkflowCommentAddedEvent);
  });

  return handlers;
}
