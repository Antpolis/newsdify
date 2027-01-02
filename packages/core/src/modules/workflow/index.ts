import type { CoreModuleContext, CoreModuleDefinition } from "../../interfaces/index.js";
import { WorkflowDefinitionRepository } from "../../repo/workflow-definition.repo.js";
import { WorkflowNotificationOutboxRepository } from "../../repo/workflow-notification-outbox.repo.js";
import { WorkflowRunRepository } from "../../repo/workflow-run.repo.js";
import { WorkflowRunStepRepository } from "../../repo/workflow-run-step.repo.js";
import { registerWorkflowAdminRoutes } from "./admin-routes.js";
import { registerWorkflowDefinitionRoutes } from "./engine/definition-routes.js";
import { registerWorkflowRunRoutes } from "./engine/run-routes.js";
import { createWorkflowAuditStore, registerWorkflowAuditRoutes } from "./audit.js";
import {
  createWorkflowCollaborationDeps,
  registerWorkflowCollaborationRoutes
} from "./collaboration-routes.js";
import {
  createWorkflowNotificationRecipientStore,
  registerWorkflowNotificationListeners,
  type WorkflowCommentAddedEvent
} from "./notification-listeners.js";
import { createWorkflowStatusGuard } from "./policy.js";
import {
  createWorkflowReviewDepsFromDb,
  registerWorkflowReviewRoutes
} from "./review-routes.js";
import { startWorkflowScheduler } from "./scheduler.js";
import { startWorkflowSmtpWorker } from "./smtp-worker.js";
import { WorkflowSettingsStorage } from "./storage.js";

export const WORKFLOW_EXTRA_CONTENT_STATUSES = [
  "in_review",
  "changes_requested",
  "approved",
  "scheduled"
] as const;

export const workflowModule: CoreModuleDefinition = {
  id: "workflow",
  name: "Editorial Workflow",
  description:
    "Built-in PR-style editorial review workflow, role-based status transition policies, scheduled publishing, and audit trail.",
  version: "1.0.0",
  setup(ctx: CoreModuleContext): void {
    const storage = ctx.db ? new WorkflowSettingsStorage(ctx.db) : null;
    const outbox = ctx.db ? new WorkflowNotificationOutboxRepository(ctx.db) : null;
    if (storage) {
      ctx.services.register("workflow.storage", storage);
    }
    if (outbox) {
      ctx.services.register("workflow.outbox", outbox);
    }

    const auditStore = ctx.db ? createWorkflowAuditStore(ctx.db) : null;
    if (auditStore) {
      ctx.services.register("workflow.audit", auditStore);
    }

    ctx.filters.add<string[]>("content.statuses", (statuses) => {
      if (!ctx.isEnabled()) {
        return statuses;
      }
      const next = Array.isArray(statuses) ? [...statuses] : [];
      for (const status of WORKFLOW_EXTRA_CONTENT_STATUSES) {
        if (!next.includes(status)) {
          next.push(status);
        }
      }
      return next;
    });

    ctx.authorizeContentStatusChange(createWorkflowStatusGuard(ctx, storage));
    registerWorkflowAdminRoutes(ctx, storage);
    startWorkflowSmtpWorker({ ctx, storage, outbox });
    startWorkflowScheduler({ ctx, auditStore });
    const notificationHandlers = registerWorkflowNotificationListeners({
      ctx,
      storage,
      outbox,
      store: ctx.db ? createWorkflowNotificationRecipientStore(ctx.db) : null
    });
    registerWorkflowAuditRoutes(ctx, auditStore);
    const collaborationDeps = ctx.db ? createWorkflowCollaborationDeps(ctx.db) : null;
    if (collaborationDeps) {
      collaborationDeps.emitEvent = async (name, payload) => {
        if (name === "workflow.comment_added") {
          await notificationHandlers.handleCommentAdded(payload as unknown as WorkflowCommentAddedEvent);
        }
      };
    }
    registerWorkflowCollaborationRoutes(ctx, collaborationDeps);
    const reviewDeps =
      ctx.db && storage ? createWorkflowReviewDepsFromDb(ctx.db, storage) : null;
    if (reviewDeps) {
      reviewDeps.emitTransition = async (event) => {
        await notificationHandlers.handleTransition(event);
      };
    }
    registerWorkflowReviewRoutes(ctx, reviewDeps);
    const definitionRepo = ctx.db ? new WorkflowDefinitionRepository(ctx.db) : null;
    const runRepo = ctx.db ? new WorkflowRunRepository(ctx.db) : null;
    const stepRepo = ctx.db ? new WorkflowRunStepRepository(ctx.db) : null;
    registerWorkflowDefinitionRoutes(ctx, { definitionRepo, runRepo });
    registerWorkflowRunRoutes(ctx, { runRepo, stepRepo });
  }
};

export * from "./types.js";
export * from "./validation.js";
export {
  createWorkflowAuditStore,
  hydrateWorkflowAuditEntries,
  recordWorkflowAuditEvent,
  registerWorkflowAuditRoutes,
  type HydratedWorkflowAuditEntry,
  type WorkflowAuditActor,
  type WorkflowAuditStore,
  type WorkflowAuditUserSummary
} from "./audit.js";
export { WorkflowSettingsStorage } from "./storage.js";
export {
  createWorkflowStatusGuard,
  evaluateWorkflowStatusTransition,
  type StatusTransitionEvaluation
} from "./policy.js";
export { isWorkflowSmtpConfigured } from "./admin-routes.js";
export {
  isWorkflowImapConfigured,
  isWorkflowOpenAiConfigured,
  registerWorkflowDefinitionRoutes,
  type WorkflowDefinitionRouteDeps,
  type WorkflowDefinitionRouteRepo,
  type WorkflowRunRouteRepo
} from "./engine/definition-routes.js";
export {
  canRoleTriageRun,
  registerWorkflowRunRoutes,
  type WorkflowRunInspectionRepo,
  type WorkflowRunRouteDeps,
  type WorkflowRunStepInspectionRepo
} from "./engine/run-routes.js";
export {
  WORKFLOW_AUTHOR_NOTIFICATION_ACTIONS,
  createWorkflowNotificationHandlers,
  createWorkflowNotificationRecipientStore,
  formatWorkflowNotificationEmail,
  registerWorkflowNotificationListeners,
  type WorkflowCommentAddedEvent,
  type WorkflowNotificationContent,
  type WorkflowNotificationHandlers,
  type WorkflowNotificationListenerOptions,
  type WorkflowNotificationRecipientStore,
  type WorkflowNotificationUser
} from "./notification-listeners.js";
export {
  createWorkflowCollaborationDeps,
  registerWorkflowCollaborationRoutes,
  validateReferenceUrl,
  type WorkflowCollaborationDeps
} from "./collaboration-routes.js";
export {
  createWorkflowReviewDepsFromDb,
  registerWorkflowReviewRoutes,
  type WorkflowQueueFilter,
  type WorkflowReviewContentRecord,
  type WorkflowReviewContentStore,
  type WorkflowReviewDeps,
  type WorkflowReviewSummary,
  type WorkflowTransitionEvent
} from "./review-routes.js";
export {
  WORKFLOW_SCHEDULER_ADVISORY_LOCK_ID,
  WORKFLOW_SCHEDULER_POLL_INTERVAL_MS,
  runScheduledPublishTick,
  startWorkflowScheduler,
  type RunScheduledPublishTickOptions,
  type ScheduledPublishContentRow,
  type ScheduledPublishTickResult,
  type SchedulerAdvisoryLock,
  type StartWorkflowSchedulerOptions
} from "./scheduler.js";
export {
  WORKFLOW_SMTP_ADVISORY_LOCK_ID,
  WORKFLOW_SMTP_MAX_ATTEMPTS,
  WORKFLOW_SMTP_POLL_INTERVAL_MS,
  WORKFLOW_SMTP_RETRY_DELAYS_MS,
  resolveWorkflowSmtpConfig,
  runNotificationOutboxTick,
  sendWorkflowTestEmail,
  startWorkflowSmtpWorker,
  type OutboxTickResult,
  type ResolvedWorkflowSmtpConfig,
  type RunNotificationOutboxTickOptions,
  type SmtpAdvisoryLock,
  type SmtpMailTransport,
  type SmtpTransportFactory,
  type StartWorkflowSmtpWorkerOptions
} from "./smtp-worker.js";
