import type { CoreModuleContext } from "../../interfaces/index.js";
import { ModuleRouteError } from "../../interfaces/index.js";
import type { WorkflowSettingsStorage } from "./storage.js";
import { resolveWorkflowSmtpConfig, sendWorkflowTestEmail, type SmtpTransportFactory } from "./smtp-worker.js";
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
  storage: WorkflowSettingsStorage | null,
  options?: { createTransport?: SmtpTransportFactory }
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

  ctx.adminRoutes.post(
    "/settings/test-email",
    async (req) => {
      const settings = await getSettings();
      const smtpConfig = resolveWorkflowSmtpConfig(ctx, settings);
      if (!smtpConfig) {
        throw new ModuleRouteError(
          400,
          "SMTP is not configured. Set host and from email in workflow settings.",
          "SMTP_NOT_CONFIGURED"
        );
      }

      const recipientEmail = (req.user as { email?: string }).email?.trim();
      if (!recipientEmail) {
        throw new ModuleRouteError(
          400,
          "Requesting admin user does not have an email address configured.",
          "MISSING_RECIPIENT_EMAIL"
        );
      }

      try {
        const delivery = await sendWorkflowTestEmail({
          ctx,
          settings,
          toEmail: recipientEmail,
          createTransport: options?.createTransport
        });
        ctx.logger.info("workflow.smtp.sent", {
          eventType: "test_email",
          actorUserId: req.user.id
        });
        return {
          sent: true,
          to: delivery.to
        };
      } catch (error) {
        const pass = ctx.secrets.get("NEWSDIFY_SECRET_SMTP_PASS");
        let message = error instanceof Error ? error.message : String(error);
        if (pass) {
          message = message.replaceAll(pass, "[REDACTED]");
        }
        ctx.logger.error("workflow.smtp.failed", {
          eventType: "test_email",
          actorUserId: req.user.id,
          error: message.slice(0, 500)
        });
        throw new ModuleRouteError(502, `Failed to send test email: ${message.slice(0, 200)}`, "SMTP_DELIVERY_FAILED");
      }
    },
    { allowedRoles: ["admin"] }
  );
}
