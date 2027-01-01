import assert from "node:assert/strict";
import test from "node:test";
import type {
  CoreModuleContext,
  ModuleAdminRouteHandler,
  ModuleAdminRouteOptions
} from "../src/interfaces/module.js";
import { ModuleRouteError } from "../src/interfaces/module.js";
import type { WorkflowNotificationDto } from "../src/dto/workflow.dto.js";
import { registerWorkflowAdminRoutes } from "../src/modules/workflow/admin-routes.js";
import {
  WORKFLOW_SMTP_RETRY_DELAYS_MS,
  resolveWorkflowSmtpConfig,
  runNotificationOutboxTick,
  startWorkflowSmtpWorker,
  type SmtpAdvisoryLock
} from "../src/modules/workflow/smtp-worker.js";
import type { WorkflowSettingsStorage } from "../src/modules/workflow/storage.js";
import { DEFAULT_WORKFLOW_SETTINGS, type WorkflowSettings } from "../src/modules/workflow/types.js";
import type { WorkflowNotificationOutboxRepository } from "../src/repo/workflow-notification-outbox.repo.js";

function createMockContext(options: {
  enabled: boolean;
  secrets?: Record<string, string>;
}) {
  const adminRoutes = new Map<
    string,
    { handler: ModuleAdminRouteHandler; options?: ModuleAdminRouteOptions }
  >();
  const logs: Array<{ level: string; message: string; meta?: Record<string, unknown> }> = [];
  const closeHandlers: Array<() => void> = [];

  const ctx: CoreModuleContext = {
    moduleId: "workflow",
    siteConfig: {
      name: "Test",
      url: "https://example.com",
      port: 3000
    } as CoreModuleContext["siteConfig"],
    moduleConfig: {},
    isEnabled: () => options.enabled,
    secrets: {
      get: (key) => options.secrets?.[key],
      has: (key) => Boolean(options.secrets?.[key])
    },
    onClose: (fn) => {
      closeHandlers.push(fn);
    },
    authorizeContentStatusChange: () => {},
    events: { on: () => {} },
    filters: { add: () => {} },
    publicRoutes: { get: () => {}, post: () => {}, use: () => {} },
    adminRoutes: {
      get: (path, handler, opts) => {
        adminRoutes.set(`GET ${path}`, { handler, options: opts });
      },
      post: (path, handler, opts) => {
        adminRoutes.set(`POST ${path}`, { handler, options: opts });
      },
      put: (path, handler, opts) => {
        adminRoutes.set(`PUT ${path}`, { handler, options: opts });
      },
      patch: (path, handler, opts) => {
        adminRoutes.set(`PATCH ${path}`, { handler, options: opts });
      },
      delete: (path, handler, opts) => {
        adminRoutes.set(`DELETE ${path}`, { handler, options: opts });
      }
    },
    publicMiddlewares: { use: () => {} },
    services: {
      register: () => {},
      get: () => undefined as never
    },
    logger: {
      info: (message, meta) => logs.push({ level: "info", message, meta }),
      warn: (message, meta) => logs.push({ level: "warn", message, meta }),
      error: (message, meta) => logs.push({ level: "error", message, meta })
    }
  };

  return { ctx, adminRoutes, logs, closeHandlers };
}

function createFakeStorage(settings: WorkflowSettings): WorkflowSettingsStorage {
  return {
    getSettings: async () => structuredClone(settings),
    saveSettings: async (next: WorkflowSettings) => structuredClone(next)
  } as unknown as WorkflowSettingsStorage;
}

function createFakeOutbox(initialRows: WorkflowNotificationDto[]) {
  const rows = initialRows.map((r) => structuredClone(r));
  const retryCalls: Array<{ id: string; errorMessage: string; retryDelayMs: number }> = [];
  const sentIds: string[] = [];

  const repo = {
    claimDueBatch: async () => rows.filter((r) => r.status === "pending"),
    markSent: async (id: string, now: Date) => {
      const row = rows.find((r) => r.id === id);
      if (!row) return null;
      row.status = "sent";
      row.sentAt = now.toISOString();
      row.lastError = null;
      sentIds.push(id);
      return structuredClone(row);
    },
    markRetryOrFailed: async (id: string, errorMessage: string, retryDelayMs: number) => {
      retryCalls.push({ id, errorMessage, retryDelayMs });
      const row = rows.find((r) => r.id === id);
      if (!row) return null;
      row.attempts += 1;
      row.lastError = errorMessage;
      row.status = row.attempts >= row.maxAttempts ? "failed" : "pending";
      return structuredClone(row);
    }
  } as unknown as WorkflowNotificationOutboxRepository;

  return { repo, rows, retryCalls, sentIds };
}

function makeNotification(overrides: Partial<WorkflowNotificationDto> = {}): WorkflowNotificationDto {
  const now = "2027-01-01T00:00:00.000Z";
  return {
    id: "notif-1",
    contentId: "content-1",
    eventType: "review_requested",
    recipientEmail: "editor@example.com",
    subject: "Review requested",
    bodyText: "Confidential article body text",
    status: "pending",
    attempts: 0,
    maxAttempts: 3,
    nextAttemptAt: now,
    lastError: null,
    sentAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides
  };
}

function makeLock(acquired = true): SmtpAdvisoryLock & { unlocked: number; attempts: number } {
  const state = {
    unlocked: 0,
    attempts: 0,
    async tryLock() {
      state.attempts += 1;
      return acquired;
    },
    async unlock() {
      state.unlocked += 1;
    }
  };
  return state;
}

const enabledSettings: WorkflowSettings = {
  ...structuredClone(DEFAULT_WORKFLOW_SETTINGS),
  smtp: {
    enabled: true,
    host: "smtp.example.com",
    port: 587,
    secure: false,
    username: "",
    fromEmail: "editorial@example.com",
    fromName: "Newsdify Editorial"
  }
};

test("resolveWorkflowSmtpConfig reads credentials from ctx.secrets and supports host/port fallback", () => {
  const mock = createMockContext({
    enabled: true,
    secrets: {
      NEWSDIFY_SECRET_SMTP_HOST: "fallback.smtp.local",
      NEWSDIFY_SECRET_SMTP_PORT: "2525",
      NEWSDIFY_SECRET_SMTP_USER: "smtp-user",
      NEWSDIFY_SECRET_SMTP_PASS: "smtp-pass"
    }
  });
  const settings = structuredClone(DEFAULT_WORKFLOW_SETTINGS);
  settings.smtp.enabled = true;
  settings.smtp.host = "";
  settings.smtp.port = 0;
  settings.smtp.fromEmail = "no-reply@example.com";

  const config = resolveWorkflowSmtpConfig(mock.ctx, settings);
  assert.ok(config);
  assert.equal(config.host, "fallback.smtp.local");
  assert.equal(config.port, 2525);
  assert.equal(config.user, "smtp-user");
  assert.equal(config.pass, "smtp-pass");
});

test("runNotificationOutboxTick is a zero-error no-op when module disabled, SMTP disabled, or unconfigured", async () => {
  const outbox = createFakeOutbox([makeNotification()]);
  const lock = makeLock(true);

  const disabledMod = createMockContext({ enabled: false });
  const r1 = await runNotificationOutboxTick({
    ctx: disabledMod.ctx,
    storage: createFakeStorage(enabledSettings),
    outbox: outbox.repo,
    advisoryLock: lock
  });
  assert.equal(r1.skipped, true);
  assert.equal(r1.reason, "disabled");

  const enabledMod = createMockContext({ enabled: true });
  const smtpOff = structuredClone(enabledSettings);
  smtpOff.smtp.enabled = false;
  const r2 = await runNotificationOutboxTick({
    ctx: enabledMod.ctx,
    storage: createFakeStorage(smtpOff),
    outbox: outbox.repo,
    advisoryLock: lock
  });
  assert.equal(r2.skipped, true);
  assert.equal(r2.reason, "smtp_disabled");

  const unconfigured = structuredClone(enabledSettings);
  unconfigured.smtp.host = "";
  unconfigured.smtp.fromEmail = "";
  const r3 = await runNotificationOutboxTick({
    ctx: enabledMod.ctx,
    storage: createFakeStorage(unconfigured),
    outbox: outbox.repo,
    advisoryLock: lock
  });
  assert.equal(r3.skipped, true);
  assert.equal(r3.reason, "unconfigured");
  assert.equal(lock.attempts, 0);
});

test("runNotificationOutboxTick skips when advisory lock is unavailable", async () => {
  const mock = createMockContext({ enabled: true });
  const outbox = createFakeOutbox([makeNotification()]);
  const lock = makeLock(false);

  const res = await runNotificationOutboxTick({
    ctx: mock.ctx,
    storage: createFakeStorage(enabledSettings),
    outbox: outbox.repo,
    advisoryLock: lock
  });

  assert.equal(res.skipped, true);
  assert.equal(res.reason, "locked");
  assert.equal(lock.attempts, 1);
  assert.equal(lock.unlocked, 0);
});

test("runNotificationOutboxTick delivers mail, releases lock, and never logs credentials or body", async () => {
  const mock = createMockContext({
    enabled: true,
    secrets: {
      NEWSDIFY_SECRET_SMTP_USER: "secret-user",
      NEWSDIFY_SECRET_SMTP_PASS: "super-secret-pass"
    }
  });
  const outbox = createFakeOutbox([makeNotification()]);
  const lock = makeLock(true);
  const sentMessages: Array<{ from: string; to: string; subject: string; text: string }> = [];

  const res = await runNotificationOutboxTick({
    ctx: mock.ctx,
    storage: createFakeStorage(enabledSettings),
    outbox: outbox.repo,
    advisoryLock: lock,
    createTransport: () => ({
      sendMail: async (msg) => {
        sentMessages.push(msg);
      },
      close: () => {}
    })
  });

  assert.equal(res.skipped, false);
  assert.equal(res.claimed, 1);
  assert.equal(res.sent, 1);
  assert.equal(lock.unlocked, 1);
  assert.deepEqual(outbox.sentIds, ["notif-1"]);
  assert.equal(sentMessages.length, 1);
  assert.equal(sentMessages[0]?.to, "editor@example.com");

  const serializedLogs = JSON.stringify(mock.logs);
  assert.ok(serializedLogs.includes("workflow.smtp.sent"));
  assert.ok(!serializedLogs.includes("super-secret-pass"));
  assert.ok(!serializedLogs.includes("secret-user"));
  assert.ok(!serializedLogs.includes("Confidential article body text"));
});

test("runNotificationOutboxTick retries with exponential backoff and marks terminal failure", async () => {
  const mock = createMockContext({
    enabled: true,
    secrets: {
      NEWSDIFY_SECRET_SMTP_PASS: "my-smtp-secret"
    }
  });
  const outbox = createFakeOutbox([makeNotification({ attempts: 0, maxAttempts: 3 })]);
  const lock = makeLock(true);
  const failingTransport = () => ({
    sendMail: async () => {
      throw new Error("SMTP auth failed for my-smtp-secret");
    }
  });

  // Attempt 1 -> retry in 1m
  const r1 = await runNotificationOutboxTick({
    ctx: mock.ctx,
    storage: createFakeStorage(enabledSettings),
    outbox: outbox.repo,
    advisoryLock: lock,
    createTransport: failingTransport
  });
  assert.equal(r1.retried, 1);
  assert.equal(r1.failed, 0);
  assert.equal(outbox.retryCalls[0]?.retryDelayMs, WORKFLOW_SMTP_RETRY_DELAYS_MS[0]);
  assert.ok(!outbox.retryCalls[0]?.errorMessage.includes("my-smtp-secret"));

  // Attempt 2 -> retry in 5m
  const r2 = await runNotificationOutboxTick({
    ctx: mock.ctx,
    storage: createFakeStorage(enabledSettings),
    outbox: outbox.repo,
    advisoryLock: lock,
    createTransport: failingTransport
  });
  assert.equal(r2.retried, 1);
  assert.equal(outbox.retryCalls[1]?.retryDelayMs, WORKFLOW_SMTP_RETRY_DELAYS_MS[1]);

  // Attempt 3 -> terminal failed
  const r3 = await runNotificationOutboxTick({
    ctx: mock.ctx,
    storage: createFakeStorage(enabledSettings),
    outbox: outbox.repo,
    advisoryLock: lock,
    createTransport: failingTransport
  });
  assert.equal(r3.retried, 0);
  assert.equal(r3.failed, 1);
  assert.equal(outbox.rows[0]?.status, "failed");
  assert.equal(lock.unlocked, 3);
  assert.ok(mock.logs.some((l) => l.message === "workflow.smtp.retry"));
  assert.ok(mock.logs.some((l) => l.message === "workflow.smtp.failed"));
  assert.ok(!JSON.stringify(mock.logs).includes("my-smtp-secret"));
});

test("startWorkflowSmtpWorker registers cleanup via ctx.onClose()", () => {
  const mock = createMockContext({ enabled: true });
  const worker = startWorkflowSmtpWorker({
    ctx: mock.ctx,
    storage: createFakeStorage(DEFAULT_WORKFLOW_SETTINGS),
    outbox: null,
    intervalMs: 60_000
  });
  assert.equal(mock.closeHandlers.length, 1);
  mock.closeHandlers[0]?.();
  worker.stop();
});

test("POST /settings/test-email is admin-only and handles 400, 502, and success", async () => {
  const mock = createMockContext({
    enabled: true,
    secrets: { NEWSDIFY_SECRET_SMTP_PASS: "secret-pw" }
  });
  registerWorkflowAdminRoutes(mock.ctx, createFakeStorage(enabledSettings), {
    createTransport: () => ({
      sendMail: async () => ({})
    })
  });

  const route = mock.adminRoutes.get("POST /settings/test-email");
  assert.ok(route);
  assert.deepEqual(route.options?.allowedRoles, ["admin"]);

  const ok = await route.handler({
    user: { id: "admin-1", role: "admin", email: "admin@example.com" },
    body: {}
  } as never);
  assert.deepEqual(ok, { sent: true, to: "admin@example.com" });

  // Unconfigured SMTP -> 400
  const unconfMock = createMockContext({ enabled: true });
  registerWorkflowAdminRoutes(unconfMock.ctx, createFakeStorage(DEFAULT_WORKFLOW_SETTINGS));
  const unconfRoute = unconfMock.adminRoutes.get("POST /settings/test-email");
  assert.ok(unconfRoute);
  await assert.rejects(
    () =>
      unconfRoute.handler({
        user: { id: "admin-1", role: "admin", email: "admin@example.com" },
        body: {}
      } as never),
    (err: unknown) => err instanceof ModuleRouteError && err.status === 400
  );

  // Transport failure -> 502 without leaking secret
  const failMock = createMockContext({
    enabled: true,
    secrets: { NEWSDIFY_SECRET_SMTP_PASS: "secret-pw" }
  });
  registerWorkflowAdminRoutes(failMock.ctx, createFakeStorage(enabledSettings), {
    createTransport: () => ({
      sendMail: async () => {
        throw new Error("Connection refused secret-pw");
      }
    })
  });
  const failRoute = failMock.adminRoutes.get("POST /settings/test-email");
  assert.ok(failRoute);
  await assert.rejects(
    () =>
      failRoute.handler({
        user: { id: "admin-1", role: "admin", email: "admin@example.com" },
        body: {}
      } as never),
    (err: unknown) =>
      err instanceof ModuleRouteError && err.status === 502 && !err.message.includes("secret-pw")
  );
});
