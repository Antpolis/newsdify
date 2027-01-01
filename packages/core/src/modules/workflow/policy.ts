import type {
  ContentStatusAuthorizationContext,
  ContentStatusAuthorizationGuard,
  CoreModuleContext
} from "../../interfaces/index.js";
import { ContentServiceError } from "../../repo/content.repo.js";
import type { WorkflowSettingsStorage } from "./storage.js";
import { DEFAULT_WORKFLOW_SETTINGS, type WorkflowSettings } from "./types.js";

export interface StatusTransitionEvaluation {
  allowed: boolean;
  reason?: string;
}

export function evaluateWorkflowStatusTransition(
  settings: WorkflowSettings,
  guardCtx: ContentStatusAuthorizationContext
): StatusTransitionEvaluation {
  if (!settings.enabledContentTypes.includes(guardCtx.contentType)) {
    return { allowed: true };
  }

  const allowedStatuses = settings.roleStatusPermissions[guardCtx.actor.role] ?? [];
  if (allowedStatuses.includes(guardCtx.nextStatus)) {
    return { allowed: true };
  }

  // Post-publish edit exception: if existing content is already published and the
  // role cannot set "published", allow saving while keeping "published" or demoting to "draft".
  if (
    !guardCtx.isCreate &&
    guardCtx.existingStatus === "published" &&
    !allowedStatuses.includes("published") &&
    (guardCtx.nextStatus === "published" || guardCtx.nextStatus === "draft")
  ) {
    return { allowed: true };
  }

  return {
    allowed: false,
    reason: `Role "${guardCtx.actor.role}" is not permitted to set status "${guardCtx.nextStatus}" on content type "${guardCtx.contentType}"`
  };
}

export function createWorkflowStatusGuard(
  ctx: CoreModuleContext,
  storage: WorkflowSettingsStorage | null
): ContentStatusAuthorizationGuard {
  return async (guardCtx: ContentStatusAuthorizationContext): Promise<void> => {
    if (!ctx.isEnabled()) {
      return;
    }

    const settings = storage ? await storage.getSettings() : DEFAULT_WORKFLOW_SETTINGS;
    const evaluation = evaluateWorkflowStatusTransition(settings, guardCtx);
    if (evaluation.allowed) {
      return;
    }

    const message =
      evaluation.reason ??
      `Role "${guardCtx.actor.role}" cannot transition content to "${guardCtx.nextStatus}"`;

    ctx.logger.warn("workflow.status_denied", {
      event: "workflow.status_denied",
      actorId: guardCtx.actor.id,
      actorRole: guardCtx.actor.role,
      contentType: guardCtx.contentType,
      existingStatus: guardCtx.existingStatus,
      nextStatus: guardCtx.nextStatus,
      isCreate: guardCtx.isCreate
    });

    throw new ContentServiceError(403, "STATUS_TRANSITION_FORBIDDEN", message);
  };
}
