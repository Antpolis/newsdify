import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CoreModuleContext } from "../src/interfaces/index.js";
import type { EnqueueWorkflowNotificationInput } from "../src/repo/workflow-notification-outbox.repo.js";
import {
  DEFAULT_WORKFLOW_SETTINGS,
  createWorkflowNotificationHandlers,
  formatWorkflowNotificationEmail,
  registerWorkflowNotificationListeners,
  type WorkflowNotificationRecipientStore,
  type WorkflowSettings
} from "../src/modules/workflow/index.js";
import type { WorkflowSettingsStorage } from "../src/modules/workflow/storage.js";

function createSettings(overrides: Partial<WorkflowSettings> = {}): WorkflowSettings {
  return {
    ...structuredClone(DEFAULT_WORKFLOW_SETTINGS),
    ...overrides,
    smtp: {
      ...DEFAULT_WORKFLOW_SETTINGS.smtp,
      enabled: true,
      host: "smtp.example.com",
      fromEmail: "editorial@example.com",
      ...overrides.smtp
    }
  };
}

function createFakeContext(options: { enabled?: boolean } = {}) {
  const listeners = new Map<string, Array<(payload: unknown) => unknown>>();
  const errors: Array<{ message: string; meta?: unknown }> = [];
  let enabled = options.enabled ?? true;

  const ctx = {
    moduleId: "workflow",
    db: null,
    logger: {
      info: () => {},
      warn: () => {},
      error: (message: string, meta?: unknown) => {
        errors.push({ message, meta });
      }
    },
    secrets: {
      get: () => undefined
    },
    isEnabled: () => enabled,
    setEnabled: (value: boolean) => {
      enabled = value;
    },
    events: {
      on(name: string, handler: (payload: unknown) => unknown) {
        const list = listeners.get(name) ?? [];
        list.push(handler);
        listeners.set(name, list);
      }
    }
  } as unknown as CoreModuleContext & { setEnabled(value: boolean): void };

  return {
    ctx,
    errors,
    async emit(name: string, payload: unknown) {
      const list = listeners.get(name) ?? [];
      for (const handler of list) {
        await handler(payload);
      }
    }
  };
}

function createFakeStorage(settings: WorkflowSettings): WorkflowSettingsStorage {
  return {
    getSettings: async () => settings
  } as unknown as WorkflowSettingsStorage;
}

function createFakeStore(overrides: Partial<WorkflowNotificationRecipientStore> = {}): WorkflowNotificationRecipientStore {
  const usersById: Record<string, { id: string; email: string; name: string; role: string }> = {
    "author-1": { id: "author-1", email: "Author@Example.com", name: "Alice Author", role: "author" },
    "editor-1": { id: "editor-1", email: "editor1@example.com", name: "Ed Editor", role: "editor" },
    "editor-2": { id: "editor-2", email: "EDITOR1@example.com", name: "Ed Duplicate", role: "editor" },
    "admin-1": { id: "admin-1", email: "admin@example.com", name: "Ada Admin", role: "admin" },
    "commenter-1": { id: "commenter-1", email: "commenter@example.com", name: "Cam Commenter", role: "editor" }
  };

  return {
    getContent: async (contentId) => ({
      id: contentId,
      title: "Breaking Editorial Story",
      authorId: "author-1"
    }),
    getUsersByIds: async (ids) => ids.map((id) => usersById[id]).filter(Boolean),
    getUsersByRoles: async (roles) =>
      Object.values(usersById).filter((user) => roles.includes(user.role)),
    listCommentAuthorIds: async () => ["author-1", "commenter-1", "editor-1"],
    ...overrides
  };
}

function createFakeOutbox() {
  const enqueued: EnqueueWorkflowNotificationInput[] = [];
  return {
    enqueued,
    enqueue: async (input: EnqueueWorkflowNotificationInput) => {
      enqueued.push(input);
      return {
        id: `notif-${enqueued.length}`,
        contentId: input.contentId ?? null,
        eventType: input.eventType,
        recipientEmail: input.recipientEmail,
        subject: input.subject,
        bodyText: input.bodyText,
        status: "pending" as const,
        attempts: 0,
        maxAttempts: 5,
        nextAttemptAt: new Date().toISOString(),
        lastError: null,
        sentAt: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
    }
  };
}

describe("workflow notification listeners", () => {
  it("notifies approverRoles on submitted, excluding actor and deduplicating emails", async () => {
    const { ctx, errors, emit } = createFakeContext();
    const outbox = createFakeOutbox();
    registerWorkflowNotificationListeners({
      ctx,
      storage: createFakeStorage(createSettings({ approverRoles: ["admin", "editor"] })),
      outbox,
      store: createFakeStore(),
      siteBaseUrl: "https://cms.example.com/"
    });

    await emit("workflow.transition", {
      contentId: "content-1",
      actorId: "admin-1",
      actorRole: "admin",
      action: "submitted",
      fromStatus: "draft",
      toStatus: "in_review",
      note: "Ready for review"
    });

    assert.equal(errors.length, 0);
    assert.deepEqual(
      outbox.enqueued.map((row) => row.recipientEmail),
      ["editor1@example.com", "commenter@example.com"]
    );
    assert.equal(outbox.enqueued[0].eventType, "workflow.submitted");
    assert.match(outbox.enqueued[0].subject, /Submitted for review: Breaking Editorial Story/);
    assert.match(outbox.enqueued[0].bodyText, /Ready for review/);
    assert.match(
      outbox.enqueued[0].bodyText,
      /https:\/\/cms\.example\.com\/admin\/contents\/content-1/
    );
  });

  it("notifies content author on review/publish actions and excludes actor when author acts", async () => {
    const actions = ["changes_requested", "approved", "scheduled", "published", "auto_published"];
    const { ctx, errors } = createFakeContext();
    const outbox = createFakeOutbox();
    const handlers = createWorkflowNotificationHandlers({
      ctx,
      storage: createFakeStorage(createSettings()),
      outbox,
      store: createFakeStore()
    });

    for (const action of actions) {
      await handlers.handleTransition({
        contentId: "content-2",
        actorId: "editor-1",
        actorRole: "editor",
        action,
        fromStatus: "in_review",
        toStatus: action
      });
    }

    assert.equal(errors.length, 0);
    assert.equal(outbox.enqueued.length, actions.length);
    for (const row of outbox.enqueued) {
      assert.equal(row.recipientEmail, "author@example.com");
    }

    // Author acting on own content should not be notified
    outbox.enqueued.length = 0;
    await handlers.handleTransition({
      contentId: "content-2",
      actorId: "author-1",
      actorRole: "author",
      action: "published",
      fromStatus: "approved",
      toStatus: "published"
    });
    assert.equal(outbox.enqueued.length, 0);
  });

  it("notifies author and prior comment participants on comment_added, excluding actor and deduplicating", async () => {
    const { ctx, errors, emit } = createFakeContext();
    const outbox = createFakeOutbox();
    registerWorkflowNotificationListeners({
      ctx,
      storage: createFakeStorage(createSettings()),
      outbox,
      store: createFakeStore()
    });

    await emit("workflow.comment_added", {
      contentId: "content-3",
      commentId: "c-99",
      authorId: "editor-1",
      body: "Please tighten the second paragraph."
    });

    assert.equal(errors.length, 0);
    assert.deepEqual(
      outbox.enqueued.map((row) => row.recipientEmail),
      ["author@example.com", "commenter@example.com"]
    );
    assert.equal(outbox.enqueued[0].eventType, "workflow.comment_added");
    assert.match(outbox.enqueued[0].bodyText, /Please tighten the second paragraph\./);
  });

  it("is a zero-error no-op when module is disabled, smtp is disabled, or smtp is unconfigured", async () => {
    // Module disabled
    const disabledCtx = createFakeContext({ enabled: false });
    const outbox1 = createFakeOutbox();
    const h1 = createWorkflowNotificationHandlers({
      ctx: disabledCtx.ctx,
      storage: createFakeStorage(createSettings()),
      outbox: outbox1,
      store: createFakeStore()
    });
    await h1.handleTransition({
      contentId: "c-1",
      actorId: "author-1",
      actorRole: "author",
      action: "submitted",
      fromStatus: "draft",
      toStatus: "in_review"
    });
    assert.equal(outbox1.enqueued.length, 0);
    assert.equal(disabledCtx.errors.length, 0);

    // SMTP disabled
    const smtpOffCtx = createFakeContext();
    const outbox2 = createFakeOutbox();
    const h2 = createWorkflowNotificationHandlers({
      ctx: smtpOffCtx.ctx,
      storage: createFakeStorage(createSettings({ smtp: { ...DEFAULT_WORKFLOW_SETTINGS.smtp, enabled: false } })),
      outbox: outbox2,
      store: createFakeStore()
    });
    await h2.handleCommentAdded({
      contentId: "c-1",
      authorId: "editor-1",
      body: "Hello"
    });
    assert.equal(outbox2.enqueued.length, 0);
    assert.equal(smtpOffCtx.errors.length, 0);

    // SMTP enabled but host/fromEmail missing
    const unconfCtx = createFakeContext();
    const outbox3 = createFakeOutbox();
    const h3 = createWorkflowNotificationHandlers({
      ctx: unconfCtx.ctx,
      storage: createFakeStorage(
        createSettings({ smtp: { ...DEFAULT_WORKFLOW_SETTINGS.smtp, enabled: true, host: "", fromEmail: "" } })
      ),
      outbox: outbox3,
      store: createFakeStore()
    });
    await h3.handleTransition({
      contentId: "c-1",
      actorId: "author-1",
      actorRole: "author",
      action: "submitted",
      fromStatus: "draft",
      toStatus: "in_review"
    });
    assert.equal(outbox3.enqueued.length, 0);
    assert.equal(unconfCtx.errors.length, 0);
  });

  it("swallows enqueue errors and logs via ctx.logger.error", async () => {
    const { ctx, errors } = createFakeContext();
    const failingOutbox = {
      enqueue: async () => {
        throw new Error("DB connection lost");
      }
    };
    const handlers = createWorkflowNotificationHandlers({
      ctx,
      storage: createFakeStorage(createSettings()),
      outbox: failingOutbox,
      store: createFakeStore()
    });

    await assert.doesNotReject(() =>
      handlers.handleTransition({
        contentId: "c-1",
        actorId: "author-1",
        actorRole: "author",
        action: "submitted",
        fromStatus: "draft",
        toStatus: "in_review"
      })
    );

    assert.equal(errors.length, 1);
    assert.equal(errors[0].message, "workflow.notification.enqueue_failed");
  });

  it("omits admin editor link when siteBaseUrl is not configured", () => {
    const formatted = formatWorkflowNotificationEmail({
      action: "approved",
      contentId: "content-42",
      contentTitle: "Quarterly Report"
    });
    assert.equal(formatted.subject, "[Workflow] Approved: Quarterly Report");
    assert.doesNotMatch(formatted.bodyText, /\/admin\/contents\//);
  });
});
