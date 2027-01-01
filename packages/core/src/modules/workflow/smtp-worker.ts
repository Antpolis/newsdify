import { sql } from "drizzle-orm";
import nodemailer, { type Transporter } from "nodemailer";
import type { CoreModuleContext } from "../../interfaces/index.js";
import { WorkflowNotificationOutboxRepository } from "../../repo/workflow-notification-outbox.repo.js";
import type { WorkflowSettingsStorage } from "./storage.js";
import { DEFAULT_WORKFLOW_SETTINGS, type WorkflowSettings } from "./types.js";

export const WORKFLOW_SMTP_POLL_INTERVAL_MS = 15_000;
export const WORKFLOW_SMTP_ADVISORY_LOCK_ID = 8_240_120_012;
export const WORKFLOW_SMTP_MAX_ATTEMPTS = 3;
export const WORKFLOW_SMTP_RETRY_DELAYS_MS = [
  60_000, // 1m
  300_000, // 5m
  900_000 // 15m
] as const;

export interface ResolvedWorkflowSmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  fromEmail: string;
  fromName: string;
  user?: string;
  pass?: string;
}

export interface SmtpMailTransport {
  sendMail(message: {
    from: string;
    to: string;
    subject: string;
    text: string;
  }): Promise<unknown>;
  close?(): void;
}

export type SmtpTransportFactory = (config: ResolvedWorkflowSmtpConfig) => SmtpMailTransport;

export interface SmtpAdvisoryLock {
  tryLock(): Promise<boolean>;
  unlock(): Promise<void>;
}

export interface RunNotificationOutboxTickOptions {
  ctx: CoreModuleContext;
  storage: WorkflowSettingsStorage | null;
  outbox: WorkflowNotificationOutboxRepository | null;
  createTransport?: SmtpTransportFactory;
  advisoryLock?: SmtpAdvisoryLock;
  batchSize?: number;
  now?: Date;
}

export interface OutboxTickResult {
  skipped: boolean;
  reason?: "disabled" | "smtp_disabled" | "unconfigured" | "no_db" | "locked";
  claimed: number;
  sent: number;
  retried: number;
  failed: number;
}

export interface StartWorkflowSmtpWorkerOptions {
  ctx: CoreModuleContext;
  storage: WorkflowSettingsStorage | null;
  outbox: WorkflowNotificationOutboxRepository | null;
  intervalMs?: number;
  createTransport?: SmtpTransportFactory;
  advisoryLock?: SmtpAdvisoryLock;
}

export function resolveWorkflowSmtpConfig(
  ctx: CoreModuleContext,
  settings: WorkflowSettings
): ResolvedWorkflowSmtpConfig | null {
  const host =
    settings.smtp.host.trim() || ctx.secrets.get("NEWSDIFY_SECRET_SMTP_HOST")?.trim() || "";
  const fromEmail = settings.smtp.fromEmail.trim();
  if (!host || !fromEmail) {
    return null;
  }

  const secretPortRaw = ctx.secrets.get("NEWSDIFY_SECRET_SMTP_PORT")?.trim();
  const secretPort = secretPortRaw ? Number.parseInt(secretPortRaw, 10) : NaN;
  const port =
    Number.isFinite(settings.smtp.port) && settings.smtp.port > 0
      ? settings.smtp.port
      : Number.isFinite(secretPort) && secretPort > 0
        ? secretPort
        : 587;

  const user =
    ctx.secrets.get("NEWSDIFY_SECRET_SMTP_USER")?.trim() ||
    settings.smtp.username.trim() ||
    undefined;
  const pass = ctx.secrets.get("NEWSDIFY_SECRET_SMTP_PASS") || undefined;

  return {
    host,
    port,
    secure: Boolean(settings.smtp.secure),
    fromEmail,
    fromName: settings.smtp.fromName.trim() || "Newsdify Editorial",
    user,
    pass
  };
}

export function createNodemailerTransport(config: ResolvedWorkflowSmtpConfig): Transporter {
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    ...(config.user || config.pass
      ? {
          auth: {
            ...(config.user ? { user: config.user } : {}),
            ...(config.pass ? { pass: config.pass } : {})
          }
        }
      : {})
  });
}

function formatFromHeader(config: ResolvedWorkflowSmtpConfig): string {
  return config.fromName ? `"${config.fromName.replaceAll('"', "")}" <${config.fromEmail}>` : config.fromEmail;
}

function createPgAdvisoryLock(ctx: CoreModuleContext): SmtpAdvisoryLock {
  return {
    async tryLock(): Promise<boolean> {
      if (!ctx.db) {
        return false;
      }
      const result = await ctx.db.execute(
        sql`SELECT pg_try_advisory_lock(${WORKFLOW_SMTP_ADVISORY_LOCK_ID}) AS locked`
      );
      const row = (result as { rows?: Array<{ locked?: boolean }> }).rows?.[0];
      return Boolean(row?.locked);
    },
    async unlock(): Promise<void> {
      if (!ctx.db) {
        return;
      }
      await ctx.db.execute(sql`SELECT pg_advisory_unlock(${WORKFLOW_SMTP_ADVISORY_LOCK_ID})`);
    }
  };
}

function sanitizeErrorMessage(error: unknown, secrets: CoreModuleContext["secrets"]): string {
  let message = error instanceof Error ? error.message : String(error);
  const pass = secrets.get("NEWSDIFY_SECRET_SMTP_PASS");
  if (pass) {
    message = message.replaceAll(pass, "[REDACTED]");
  }
  const user = secrets.get("NEWSDIFY_SECRET_SMTP_USER");
  if (user) {
    message = message.replaceAll(user, "[REDACTED]");
  }
  return message.slice(0, 500);
}

export async function runNotificationOutboxTick(
  options: RunNotificationOutboxTickOptions
): Promise<OutboxTickResult> {
  const { ctx, storage, outbox, batchSize = 20, now = new Date() } = options;
  const result: OutboxTickResult = {
    skipped: false,
    claimed: 0,
    sent: 0,
    retried: 0,
    failed: 0
  };

  if (!ctx.isEnabled()) {
    return { ...result, skipped: true, reason: "disabled" };
  }

  if (!outbox) {
    return { ...result, skipped: true, reason: "no_db" };
  }

  const settings = storage ? await storage.getSettings() : structuredClone(DEFAULT_WORKFLOW_SETTINGS);
  if (!settings.smtp.enabled) {
    return { ...result, skipped: true, reason: "smtp_disabled" };
  }

  const smtpConfig = resolveWorkflowSmtpConfig(ctx, settings);
  if (!smtpConfig) {
    return { ...result, skipped: true, reason: "unconfigured" };
  }

  const lock = options.advisoryLock ?? createPgAdvisoryLock(ctx);
  const locked = await lock.tryLock();
  if (!locked) {
    return { ...result, skipped: true, reason: "locked" };
  }

  let transport: SmtpMailTransport | null = null;
  try {
    const due = await outbox.claimDueBatch(batchSize, now);
    result.claimed = due.length;
    if (due.length === 0) {
      return result;
    }

    const factory = options.createTransport ?? createNodemailerTransport;
    transport = factory(smtpConfig);
    const from = formatFromHeader(smtpConfig);

    for (const row of due) {
      try {
        await transport.sendMail({
          from,
          to: row.recipientEmail,
          subject: row.subject,
          text: row.bodyText
        });
        await outbox.markSent(row.id, now);
        result.sent += 1;
        ctx.logger.info("workflow.smtp.sent", {
          notificationId: row.id,
          eventType: row.eventType,
          attempts: row.attempts + 1
        });
      } catch (error) {
        const errorMessage = sanitizeErrorMessage(error, ctx.secrets);
        const delayIndex = Math.min(row.attempts, WORKFLOW_SMTP_RETRY_DELAYS_MS.length - 1);
        const retryDelayMs = WORKFLOW_SMTP_RETRY_DELAYS_MS[delayIndex];
        const updated = await outbox.markRetryOrFailed(row.id, errorMessage, retryDelayMs, now);
        const nextStatus = updated?.status ?? (row.attempts + 1 >= Math.min(row.maxAttempts, WORKFLOW_SMTP_MAX_ATTEMPTS) ? "failed" : "pending");

        if (nextStatus === "failed") {
          result.failed += 1;
          ctx.logger.error("workflow.smtp.failed", {
            notificationId: row.id,
            eventType: row.eventType,
            attempts: updated?.attempts ?? row.attempts + 1,
            error: errorMessage
          });
        } else {
          result.retried += 1;
          ctx.logger.warn("workflow.smtp.retry", {
            notificationId: row.id,
            eventType: row.eventType,
            attempts: updated?.attempts ?? row.attempts + 1,
            retryDelayMs,
            error: errorMessage
          });
        }
      }
    }

    return result;
  } finally {
    transport?.close?.();
    await lock.unlock();
  }
}

export async function sendWorkflowTestEmail(options: {
  ctx: CoreModuleContext;
  settings: WorkflowSettings;
  toEmail: string;
  createTransport?: SmtpTransportFactory;
}): Promise<{ host: string; port: number; to: string }> {
  const smtpConfig = resolveWorkflowSmtpConfig(options.ctx, options.settings);
  if (!smtpConfig) {
    throw new Error("SMTP host or from email is not configured");
  }

  const factory = options.createTransport ?? createNodemailerTransport;
  const transport = factory(smtpConfig);
  try {
    await transport.sendMail({
      from: formatFromHeader(smtpConfig),
      to: options.toEmail,
      subject: "Newsdify Editorial Workflow — Test Email",
      text: "This is a diagnostic test email from the Newsdify Editorial Workflow module."
    });
    return {
      host: smtpConfig.host,
      port: smtpConfig.port,
      to: options.toEmail
    };
  } finally {
    transport.close?.();
  }
}

export function startWorkflowSmtpWorker(options: StartWorkflowSmtpWorkerOptions): { stop(): void } {
  const intervalMs = options.intervalMs ?? WORKFLOW_SMTP_POLL_INTERVAL_MS;
  let stopped = false;
  let inFlight = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const scheduleNext = () => {
    if (stopped) {
      return;
    }
    timer = setTimeout(() => {
      void runTick();
    }, intervalMs);
    timer.unref?.();
  };

  const runTick = async () => {
    if (stopped || inFlight) {
      return;
    }
    inFlight = true;
    try {
      await runNotificationOutboxTick({
        ctx: options.ctx,
        storage: options.storage,
        outbox: options.outbox,
        createTransport: options.createTransport,
        advisoryLock: options.advisoryLock
      });
    } catch (error) {
      const errorMessage = sanitizeErrorMessage(error, options.ctx.secrets);
      options.ctx.logger.error("workflow.smtp.failed", {
        stage: "tick",
        error: errorMessage
      });
    } finally {
      inFlight = false;
      scheduleNext();
    }
  };

  const stop = () => {
    stopped = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };

  options.ctx.onClose(stop);
  scheduleNext();
  return { stop };
}
