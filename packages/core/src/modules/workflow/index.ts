import type { CoreModuleContext, CoreModuleDefinition } from "../../interfaces/index.js";
import { registerWorkflowAdminRoutes } from "./admin-routes.js";
import { createWorkflowStatusGuard } from "./policy.js";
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
    if (storage) {
      ctx.services.register("workflow.storage", storage);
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
  }
};

export * from "./types.js";
export * from "./validation.js";
export { WorkflowSettingsStorage } from "./storage.js";
export {
  createWorkflowStatusGuard,
  evaluateWorkflowStatusTransition,
  type StatusTransitionEvaluation
} from "./policy.js";
export { isWorkflowSmtpConfigured } from "./admin-routes.js";
