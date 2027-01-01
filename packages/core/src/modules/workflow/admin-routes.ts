import type { CoreModuleContext } from "../../interfaces/index.js";
import { ModuleRouteError } from "../../interfaces/index.js";
import type { WorkflowSettingsStorage } from "./storage.js";
import { DEFAULT_WORKFLOW_SETTINGS, type WorkflowSettings } from "./types.js";
import { WorkflowSettingsValidationError, validateWorkflowSettings } from "./validation.js";

export function isWorkflowSmtpConfigured(
  ctx: CoreModuleContext,
  settings: WorkflowSettings
): boolean {
  const host = settings.smtp.host.trim() || ctx.secrets.get("NEWSDIFY_SECRET_SMTP_HOST")?.trim() || "";
  const fromEmail = settings.smtp.fromEmail.trim();
  const hasPass = ctx.secrets.has("NEWSDIFY_SECRET_SMTP_PASS");
  const hasUser = Boolean(
    settings.smtp.username.trim() || ctx.secrets.get("NEWSDIFY_SECRET_SMTP_USER")?.trim()
  );
  return Boolean(host && fromEmail && (hasPass || hasUser));
}

export function registerWorkflowAdminRoutes(
  ctx: CoreModuleContext,
  storage: WorkflowSettingsStorage | null
): void {
  const getSettings = async (): Promise<WorkflowSettings> => {
    return storage ? storage.getSettings() : structuredClone(DEFAULT_WORKFLOW_SETTINGS);
  };

  ctx.adminRoutes.get(
    "/settings",
    async () => {
      const settings = await getSettings();
      return {
        settings,
        smtpConfigured: isWorkflowSmtpConfigured(ctx, settings)
      };
    },
    { allowedRoles: ["admin", "editor", "author"] }
  );

  ctx.adminRoutes.put(
    "/settings",
    async (req) => {
      if (!storage) {
        throw new ModuleRouteError(503, "Database is unavailable for workflow module");
      }

      let validated: WorkflowSettings;
      try {
        validated = validateWorkflowSettings(req.body);
      } catch (error) {
        if (error instanceof WorkflowSettingsValidationError) {
          throw new ModuleRouteError(400, error.message, "INVALID_WORKFLOW_SETTINGS");
        }
        throw error;
      }

      const saved = await storage.saveSettings(validated);
      ctx.logger.info("Workflow settings updated", {
        actorUserId: req.user.id
      });
      return {
        settings: saved,
        smtpConfigured: isWorkflowSmtpConfigured(ctx, saved)
      };
    },
    { allowedRoles: ["admin"] }
  );
}
