import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { validate as validateUuid, version as uuidVersion } from "uuid";
import {
  DEFAULT_WORKFLOW_SETTINGS,
  WORKFLOW_SETTINGS_NAMESPACE
} from "../src/modules/workflow/types.ts";
import {
  normalizeWorkflowSettings,
  validateWorkflowSettings,
  WorkflowSettingsValidationError
} from "../src/modules/workflow/validation.ts";
import { WorkflowApprovalRepository } from "../src/repo/workflow-approval.repo.ts";
import { WorkflowAuditLogRepository } from "../src/repo/workflow-audit-log.repo.ts";
import { WorkflowCommentRepository } from "../src/repo/workflow-comment.repo.ts";
import { WorkflowNotificationOutboxRepository } from "../src/repo/workflow-notification-outbox.repo.ts";
import { WorkflowReferenceRepository } from "../src/repo/workflow-reference.repo.ts";

function createInsertMock(onValues: (values: Record<string, unknown>) => unknown) {
  return () => ({
    values(values: Record<string, unknown>) {
      const result = onValues(values);
      return {
        returning: async () => [result],
        onConflictDoUpdate() {
          return { returning: async () => [result] };
        }
      };
    }
  });
}

describe("workflow settings types & validation", () => {
  it("uses namespace 'workflow' and returns safe defaults when missing", () => {
    assert.equal(WORKFLOW_SETTINGS_NAMESPACE, "workflow");
    const settings = normalizeWorkflowSettings(null);
    assert.deepEqual(settings, DEFAULT_WORKFLOW_SETTINGS);
  });

  it("validates partial overrides and deduplicates arrays", () => {
    const settings = validateWorkflowSettings({
      enabledContentTypes: ["article", "article", "press_release"],
      approverRoles: ["editor", "admin", "editor"],
      requiredApprovals: 2,
      smtp: {
        enabled: true,
        host: " smtp.example.com ",
        port: 587,
        secure: false,
        username: "mailer",
        fromEmail: "editorial@example.com",
        fromName: "Editorial"
      }
    });

    assert.deepEqual(settings.enabledContentTypes, ["article", "press_release"]);
    assert.deepEqual(settings.approverRoles, ["editor", "admin"]);
    assert.equal(settings.requiredApprovals, 2);
    assert.equal(settings.smtp.host, "smtp.example.com");
  });

  it("rejects SMTP passwords, secrets, and tokens", () => {
    assert.throws(
      () => validateWorkflowSettings({ smtp: { password: "secret-value" } }),
      WorkflowSettingsValidationError
    );
    assert.throws(
      () => validateWorkflowSettings({ smtp: { apiKey: "abc" } }),
      WorkflowSettingsValidationError
    );
    assert.throws(
      () => validateWorkflowSettings({ secretToken: "xyz" }),
      WorkflowSettingsValidationError
    );
  });

  it("rejects invalid port and requiredApprovals", () => {
    assert.throws(
      () => validateWorkflowSettings({ requiredApprovals: 0 }),
      WorkflowSettingsValidationError
    );
    assert.throws(
      () => validateWorkflowSettings({ smtp: { port: 70000 } }),
      WorkflowSettingsValidationError
    );
  });
});

describe("WorkflowAuditLogRepository", () => {
  it("is strictly append-only and generates UUIDv7 IDs", async () => {
    const inserted: Record<string, unknown>[] = [];
    const mockDb = {
      insert: createInsertMock((values) => {
        inserted.push(values);
        return values;
      })
    };

    const repo = new WorkflowAuditLogRepository(mockDb as never);
    assert.equal("updateById" in repo, false);
    assert.equal("deleteById" in repo, false);

    const record = await repo.append({
      contentId: "01940000-0000-7000-8000-000000000001",
      actorId: "01940000-0000-7000-8000-000000000002",
      actorType: "user",
      action: "status_changed",
      fromStatus: "draft",
      toStatus: "in_review",
      metadata: { reason: "ready" }
    });

    assert.equal(validateUuid(record.id), true);
    assert.equal(uuidVersion(record.id), 7);
    assert.equal(record.action, "status_changed");
    assert.equal(inserted.length, 1);
  });
});

describe("WorkflowCommentRepository", () => {
  it("creates comments with UUIDv7 IDs and lists distinct participants", async () => {
    const mockDb = {
      insert: createInsertMock((values) => values),
      selectDistinct: () => ({
        from: () => ({
          where: async () => [
            { authorId: "u1" },
            { authorId: null },
            { authorId: "u2" }
          ]
        })
      })
    };

    const repo = new WorkflowCommentRepository(mockDb as never);
    const created = await repo.create({
      contentId: "c1",
      authorId: "u1",
      body: "Please tighten the intro"
    });
    assert.equal(validateUuid(created.id), true);
    assert.equal(uuidVersion(created.id), 7);
    assert.equal(created.kind, "comment");

    const participants = await repo.listParticipantIds("c1");
    assert.deepEqual(participants, ["u1", "u2"]);
  });
});

describe("WorkflowApprovalRepository", () => {
  it("records votes with UUIDv7 IDs and counts approvals in a cycle", async () => {
    const mockDb = {
      insert: createInsertMock((values) => values),
      select: () => ({
        from: () => ({
          where: async () => [{ total: 2, latestCycle: 3 }]
        })
      })
    };

    const repo = new WorkflowApprovalRepository(mockDb as never);
    const vote = await repo.recordVote({
      contentId: "c1",
      cycleNumber: 3,
      approverId: "u1",
      decision: "approved",
      note: "LGTM"
    });
    assert.equal(validateUuid(vote.id), true);
    assert.equal(uuidVersion(vote.id), 7);
    assert.equal(vote.decision, "approved");

    assert.equal(await repo.countApprovedInCycle("c1", 3), 2);
    assert.equal(await repo.getLatestCycleNumber("c1"), 3);
  });
});

describe("WorkflowReferenceRepository", () => {
  it("creates manual references with UUIDv7 IDs and deletes by id", async () => {
    const mockDb = {
      insert: createInsertMock((values) => values),
      delete: () => ({
        where: () => ({
          returning: async () => [{ id: "ref-1" }]
        })
      })
    };

    const repo = new WorkflowReferenceRepository(mockDb as never);
    const ref = await repo.create({
      contentId: "c1",
      kind: "url",
      url: "https://example.com/source",
      title: "Primary source"
    });
    assert.equal(validateUuid(ref.id), true);
    assert.equal(uuidVersion(ref.id), 7);
    assert.equal(ref.source, "manual");
    assert.equal(await repo.deleteById("ref-1"), true);
  });
});

describe("WorkflowNotificationOutboxRepository", () => {
  it("enqueues pending notifications and transitions retry -> failed when exhausted", async () => {
    const now = new Date("2027-01-01T12:00:00.000Z");
    const store = new Map<string, Record<string, unknown>>();

    const mockDb = {
      insert: createInsertMock((values) => {
        store.set(values.id as string, values);
        return values;
      }),
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => Array.from(store.values()).slice(0, 1)
          })
        })
      }),
      update: () => ({
        set: (patch: Record<string, unknown>) => ({
          where: () => ({
            returning: async () => {
              const first = Array.from(store.values())[0];
              if (!first) return [];
              const updated = { ...first, ...patch };
              store.set(updated.id as string, updated);
              return [updated];
            }
          })
        })
      })
    };

    const repo = new WorkflowNotificationOutboxRepository(mockDb as never);
    const queued = await repo.enqueue({
      contentId: "c1",
      eventType: "review_requested",
      recipientEmail: "editor@example.com",
      subject: "Review needed",
      bodyText: "Please review",
      maxAttempts: 2,
      nextAttemptAt: now
    });

    assert.equal(validateUuid(queued.id), true);
    assert.equal(uuidVersion(queued.id), 7);
    assert.equal(queued.status, "pending");
    assert.equal(queued.attempts, 0);

    const retried = await repo.markRetryOrFailed(queued.id, "SMTP timeout", 30_000, now);
    assert.equal(retried?.status, "pending");
    assert.equal(retried?.attempts, 1);

    const failed = await repo.markRetryOrFailed(queued.id, "SMTP timeout again", 30_000, now);
    assert.equal(failed?.status, "failed");
    assert.equal(failed?.attempts, 2);

    const sent = await repo.markSent(queued.id, now);
    assert.equal(sent?.status, "sent");
    assert.equal(sent?.lastError, null);
  });
});
