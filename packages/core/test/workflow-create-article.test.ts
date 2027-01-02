import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WorkflowAuditLogDto, WorkflowReferenceDto } from "../src/dto/workflow.dto.ts";
import {
  CreateArticleNodeError,
  executeCreateArticleNode,
  type CreateDraftContentInput,
  type WorkflowRunLike
} from "../src/modules/workflow/engine/nodes/create-article.node.ts";
import type { CreateArticleWorkflowNode } from "../src/modules/workflow/engine/types.ts";
import type { CreateWorkflowReferenceInput } from "../src/repo/workflow-reference.repo.ts";
import type { AppendWorkflowAuditLogInput } from "../src/repo/workflow-audit-log.repo.ts";

function makeNode(config: Record<string, unknown> = {}): CreateArticleWorkflowNode {
  return {
    id: "create-1",
    type: "create_article",
    position: { x: 0, y: 0 },
    config: config as CreateArticleWorkflowNode["config"]
  };
}

function makeDeps() {
  const createdContents: CreateDraftContentInput[] = [];
  const createdReferences: CreateWorkflowReferenceInput[] = [];
  const auditLogs: AppendWorkflowAuditLogInput[] = [];

  return {
    createdContents,
    createdReferences,
    auditLogs,
    deps: {
      contentService: {
        async create(input: CreateDraftContentInput) {
          createdContents.push(input);
          return { id: "content-001", type: input.type, title: input.title, status: input.status };
        }
      },
      referenceRepo: {
        async create(input: CreateWorkflowReferenceInput): Promise<WorkflowReferenceDto> {
          createdReferences.push(input);
          return {
            id: `ref-${createdReferences.length}`,
            contentId: input.contentId,
            kind: input.kind,
            url: input.url ?? null,
            mediaId: input.mediaId ?? null,
            title: input.title,
            note: input.note ?? "",
            source: "manual",
            createdBy: input.createdBy ?? null,
            createdAt: "2027-01-01T00:00:00.000Z"
          };
        }
      },
      auditStore: {
        async append(input: AppendWorkflowAuditLogInput): Promise<WorkflowAuditLogDto> {
          auditLogs.push(input);
          return {
            id: `audit-${auditLogs.length}`,
            contentId: input.contentId,
            actorType: input.actorType,
            actorId: input.actorId ?? null,
            action: input.action,
            fromStatus: input.fromStatus ?? null,
            toStatus: input.toStatus ?? null,
            metadata: input.metadata ?? {},
            createdAt: "2027-01-01T00:00:00.000Z"
          };
        }
      }
    }
  };
}

describe("create_article node", () => {
  it("always creates content as draft, links run.contentId, attaches media & valid URLs, and records system audit log", async () => {
    const { deps, createdContents, createdReferences, auditLogs } = makeDeps();
    const run: WorkflowRunLike = {
      id: "run-123",
      assignedTo: "user-editor-1",
      context: {
        email: {
          subject: "Email Subject",
          bodyText: "Original email body",
          extractedUrls: [
            "https://example.com/news-story",
            "javascript:alert(1)",
            "https://example.com/news-story"
          ]
        } as WorkflowRunLike["context"]["email"],
        ai: {
          suggestedTitle: "AI Title",
          draftBody: "Structured AI draft body",
          summary: "Research summary",
          references: [
            "https://example.com/news-story",
            "https://source.org/report",
            "ftp://invalid.example.com/file"
          ]
        },
        triage: {
          title: "Triage Override Title",
          contentType: "opinion",
          actorId: "user-triage-1"
        },
        attachments: [
          { mediaId: "media-1", filename: "photo.jpg", note: "Hero image" },
          { mediaId: "media-1", filename: "photo.jpg" }
        ]
      }
    };

    const result = await executeCreateArticleNode(
      makeNode({ contentType: "news", defaultAuthorId: "default-author" }),
      run,
      deps
    );

    assert.equal(createdContents.length, 1);
    assert.deepEqual(createdContents[0], {
      type: "opinion",
      title: "Triage Override Title",
      bodyText: "Structured AI draft body",
      status: "draft",
      authorId: "user-editor-1"
    });

    assert.equal(run.contentId, "content-001");
    assert.equal(run.context.contentId, "content-001");
    assert.equal(result.mediaReferences.length, 1);
    assert.equal(result.references.length, 2);
    assert.equal(result.skippedUrls.length, 2);

    const mediaRefs = createdReferences.filter((r) => r.kind === "media");
    assert.equal(mediaRefs.length, 1);
    assert.equal(mediaRefs[0].mediaId, "media-1");
    assert.equal(mediaRefs[0].title, "photo.jpg");

    const urlRefs = createdReferences.filter((r) => r.kind === "url");
    assert.deepEqual(
      urlRefs.map((r) => r.url),
      ["https://example.com/news-story", "https://source.org/report"]
    );

    assert.equal(auditLogs.length, 1);
    assert.equal(auditLogs[0].actorType, "system");
    assert.equal(auditLogs[0].actorId, null);
    assert.equal(auditLogs[0].action, "workflow_draft_created");
    assert.equal(auditLogs[0].toStatus, "draft");
    assert.equal(auditLogs[0].metadata?.runId, "run-123");
  });

  it("falls back to AI/email/defaults when overrides are absent", async () => {
    const { deps, createdContents } = makeDeps();
    const run: WorkflowRunLike = {
      id: "run-456",
      context: {
        email: {
          subject: "Fallback Subject",
          bodyText: "Email notes here"
        },
        ai: {
          summary: "AI summary here"
        }
      }
    };

    await executeCreateArticleNode(makeNode({ defaultAuthorId: "fallback-author" }), run, deps);

    assert.equal(createdContents[0].type, "article");
    assert.equal(createdContents[0].title, "Fallback Subject");
    assert.equal(createdContents[0].status, "draft");
    assert.equal(createdContents[0].authorId, "fallback-author");
    assert.match(createdContents[0].bodyText, /Research Summary/);
    assert.match(createdContents[0].bodyText, /AI summary here/);
    assert.match(createdContents[0].bodyText, /Email Notes/);
    assert.match(createdContents[0].bodyText, /Email notes here/);
  });

  it("rejects non-draft status in node config", async () => {
    const { deps, createdContents } = makeDeps();
    const run: WorkflowRunLike = {
      id: "run-789",
      context: {}
    };

    await assert.rejects(
      () => executeCreateArticleNode(makeNode({ status: "published" }), run, deps),
      (err: unknown) =>
        err instanceof CreateArticleNodeError && err.code === "INVALID_DRAFT_STATUS"
    );
    assert.equal(createdContents.length, 0);
  });
});
