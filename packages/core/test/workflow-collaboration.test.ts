import assert from "node:assert/strict";
import test from "node:test";
import type {
  WorkflowAuditLogDto,
  WorkflowCommentDto,
  WorkflowReferenceDto
} from "../src/dto/workflow.dto.js";
import type {
  CoreModuleContext,
  ModuleAdminRouteHandler,
  ModuleAdminRouteOptions,
  ModuleAdminRouteRequest
} from "../src/interfaces/module.js";
import { ModuleRouteError } from "../src/interfaces/module.js";
import {
  registerWorkflowCollaborationRoutes,
  validateReferenceUrl,
  type WorkflowCollaborationDeps
} from "../src/modules/workflow/collaboration-routes.js";

function createTestHarness() {
  const routes = new Map<
    string,
    { handler: ModuleAdminRouteHandler; options?: ModuleAdminRouteOptions }
  >();
  const comments: WorkflowCommentDto[] = [];
  const references: WorkflowReferenceDto[] = [];
  const auditLogs: Array<Record<string, unknown>> = [];
  const emittedEvents: Array<{ name: string; payload: Record<string, unknown> }> = [];
  const contents = new Map<string, { id: string; authorId: string | null }>([
    ["content-1", { id: "content-1", authorId: "author-1" }],
    ["content-2", { id: "content-2", authorId: "author-2" }]
  ]);
  const media = new Map<string, Record<string, unknown>>([
    ["media-1", { id: "media-1", path: "/uploads/hero.png", alt: "Hero image", mimeType: "image/png" }]
  ]);
  const users = new Map<string, { id: string; name: string; email: string }>([
    ["author-1", { id: "author-1", name: "Alice Author", email: "alice@example.com" }],
    ["editor-1", { id: "editor-1", name: "Ed Editor", email: "ed@example.com" }]
  ]);

  let seq = 0;
  const nextId = (prefix: string) => `${prefix}-${++seq}`;

  const deps: WorkflowCollaborationDeps = {
    comments: {
      create: async (input) => {
        const now = new Date().toISOString();
        const dto: WorkflowCommentDto = {
          id: nextId("comment"),
          contentId: input.contentId,
          parentId: input.parentId ?? null,
          authorId: input.authorId ?? null,
          kind: input.kind ?? "comment",
          body: input.body,
          resolvedAt: null,
          resolvedBy: null,
          createdAt: now,
          updatedAt: now
        };
        comments.push(dto);
        return dto;
      },
      getById: async (id) => comments.find((c) => c.id === id) ?? null,
      listByContentId: async (contentId) => comments.filter((c) => c.contentId === contentId),
      setResolved: async (id, resolved, resolvedBy) => {
        const found = comments.find((c) => c.id === id);
        if (!found) return null;
        found.resolvedAt = resolved ? new Date().toISOString() : null;
        found.resolvedBy = resolved ? resolvedBy : null;
        found.updatedAt = new Date().toISOString();
        return { ...found };
      }
    },
    references: {
      create: async (input) => {
        const dto: WorkflowReferenceDto = {
          id: nextId("ref"),
          contentId: input.contentId,
          kind: input.kind,
          url: input.url ?? null,
          mediaId: input.mediaId ?? null,
          title: input.title,
          note: input.note ?? "",
          source: "manual",
          createdBy: input.createdBy ?? null,
          createdAt: new Date().toISOString()
        };
        references.push(dto);
        return dto;
      },
      getById: async (id) => references.find((r) => r.id === id) ?? null,
      listByContentId: async (contentId) => references.filter((r) => r.contentId === contentId),
      deleteById: async (id) => {
        const idx = references.findIndex((r) => r.id === id);
        if (idx === -1) return false;
        references.splice(idx, 1);
        return true;
      }
    },
    auditLogs: {
      append: async (input) => {
        const entry = { id: nextId("audit"), ...input, createdAt: new Date().toISOString() };
        auditLogs.push(entry);
        return entry as unknown as WorkflowAuditLogDto;
      }
    },
    getContent: async (id) => contents.get(id) ?? null,
    getMedia: async (id) => media.get(id) ?? null,
    getUser: async (id) => users.get(id) ?? null,
    emitEvent: async (name, payload) => {
      emittedEvents.push({ name, payload });
    }
  };

  const ctx = {
    moduleId: "workflow",
    isEnabled: () => true,
    adminRoutes: {
      get: (path: string, handler: ModuleAdminRouteHandler, options?: ModuleAdminRouteOptions) => {
        routes.set(`GET ${path}`, { handler, options });
      },
      post: (path: string, handler: ModuleAdminRouteHandler, options?: ModuleAdminRouteOptions) => {
        routes.set(`POST ${path}`, { handler, options });
      },
      put: (path: string, handler: ModuleAdminRouteHandler, options?: ModuleAdminRouteOptions) => {
        routes.set(`PUT ${path}`, { handler, options });
      },
      patch: (path: string, handler: ModuleAdminRouteHandler, options?: ModuleAdminRouteOptions) => {
        routes.set(`PATCH ${path}`, { handler, options });
      },
      delete: (path: string, handler: ModuleAdminRouteHandler, options?: ModuleAdminRouteOptions) => {
        routes.set(`DELETE ${path}`, { handler, options });
      }
    },
    logger: { info: () => {}, warn: () => {}, error: () => {} }
  } as unknown as CoreModuleContext;

  registerWorkflowCollaborationRoutes(ctx, deps);

  const call = (
    key: string,
    user: { id: string; role: string },
    params: Record<string, string>,
    body?: unknown
  ) => {
    const route = routes.get(key);
    assert.ok(route, `Route ${key} must be registered`);
    return route.handler({
      params,
      query: {},
      headers: {},
      body,
      user
    } as unknown as ModuleAdminRouteRequest);
  };

  return { routes, comments, references, auditLogs, emittedEvents, call };
}

test("validateReferenceUrl accepts http and https and rejects dangerous schemes", () => {
  assert.equal(validateReferenceUrl("https://example.com/source"), "https://example.com/source");
  assert.equal(validateReferenceUrl("http://example.com/doc"), "http://example.com/doc");

  for (const bad of ["javascript:alert(1)", "data:text/html,<h1>x</h1>", "file:///etc/passwd", "not-a-url", ""]) {
    assert.throws(
      () => validateReferenceUrl(bad),
      (err: unknown) => err instanceof ModuleRouteError && err.status === 400
    );
  }
});

test("comments CRUD: create, reply, list with author meta, resolve/unresolve, audit log & event", async () => {
  const { call, auditLogs, emittedEvents } = createTestHarness();
  const author = { id: "author-1", role: "author" };
  const editor = { id: "editor-1", role: "editor" };

  const createdRes = (await call("POST /content/:contentId/comments", author, { contentId: "content-1" }, {
    body: "Please verify this quote."
  })) as { comment: WorkflowCommentDto };
  assert.equal(createdRes.comment.body, "Please verify this quote.");
  assert.equal(createdRes.comment.parentId, null);

  const replyRes = (await call("POST /content/:contentId/comments", editor, { contentId: "content-1" }, {
    body: "Verified against source.",
    parentId: createdRes.comment.id
  })) as { comment: WorkflowCommentDto };
  assert.equal(replyRes.comment.parentId, createdRes.comment.id);

  const listRes = (await call("GET /content/:contentId/comments", author, { contentId: "content-1" })) as {
    comments: Array<WorkflowCommentDto & { author: { id: string; name: string } | null }>;
  };
  assert.equal(listRes.comments.length, 2);
  assert.equal(listRes.comments[0].author?.name, "Alice Author");
  assert.equal(listRes.comments[1].author?.name, "Ed Editor");

  const resolvedRes = (await call(
    "PATCH /content/:contentId/comments/:commentId/resolve",
    editor,
    { contentId: "content-1", commentId: createdRes.comment.id },
    { resolved: true }
  )) as { comment: WorkflowCommentDto };
  assert.ok(resolvedRes.comment.resolvedAt);
  assert.equal(resolvedRes.comment.resolvedBy, "editor-1");

  const unresolvedRes = (await call(
    "PATCH /content/:contentId/comments/:commentId/resolve",
    editor,
    { contentId: "content-1", commentId: createdRes.comment.id },
    { resolved: false }
  )) as { comment: WorkflowCommentDto };
  assert.equal(unresolvedRes.comment.resolvedAt, null);
  assert.equal(unresolvedRes.comment.resolvedBy, null);

  assert.equal(emittedEvents.length, 2);
  assert.equal(emittedEvents[0].name, "workflow.comment_added");
  assert.equal(auditLogs.length, 4);
  assert.equal(auditLogs[0].action, "comment_added");
  assert.equal(auditLogs[2].action, "comment_resolved");
  assert.equal(auditLogs[3].action, "comment_unresolved");
});

test("reply rejects parentId from a different contentId with 400", async () => {
  const { call } = createTestHarness();
  const editor = { id: "editor-1", role: "editor" };

  const parent = (await call("POST /content/:contentId/comments", editor, { contentId: "content-2" }, {
    body: "Other content comment"
  })) as { comment: WorkflowCommentDto };

  await assert.rejects(
    () =>
      call("POST /content/:contentId/comments", editor, { contentId: "content-1" }, {
        body: "Cross-content reply",
        parentId: parent.comment.id
      }),
    (err: unknown) => err instanceof ModuleRouteError && err.status === 400
  );
});

test("author RBAC forbids accessing another user's comments and references", async () => {
  const { call } = createTestHarness();
  const author1 = { id: "author-1", role: "author" };

  await assert.rejects(
    () => call("GET /content/:contentId/comments", author1, { contentId: "content-2" }),
    (err: unknown) => err instanceof ModuleRouteError && err.status === 403
  );
  await assert.rejects(
    () => call("POST /content/:contentId/comments", author1, { contentId: "content-2" }, { body: "Hi" }),
    (err: unknown) => err instanceof ModuleRouteError && err.status === 403
  );
  await assert.rejects(
    () => call("GET /content/:contentId/references", author1, { contentId: "content-2" }),
    (err: unknown) => err instanceof ModuleRouteError && err.status === 403
  );
  await assert.rejects(
    () =>
      call("POST /content/:contentId/references", author1, { contentId: "content-2" }, {
        url: "https://example.com"
      }),
    (err: unknown) => err instanceof ModuleRouteError && err.status === 403
  );
});

test("references CRUD: attach http(s) URL, reject bad protocol, attach media, list hydrated, delete, audit log", async () => {
  const { call, auditLogs } = createTestHarness();
  const editor = { id: "editor-1", role: "editor" };

  await assert.rejects(
    () =>
      call("POST /content/:contentId/references", editor, { contentId: "content-1" }, {
        url: "javascript:alert(1)"
      }),
    (err: unknown) => err instanceof ModuleRouteError && err.status === 400
  );

  await assert.rejects(
    () =>
      call("POST /content/:contentId/references", editor, { contentId: "content-1" }, {
        mediaId: "does-not-exist"
      }),
    (err: unknown) => err instanceof ModuleRouteError && err.status === 404
  );

  const urlRef = (await call("POST /content/:contentId/references", editor, { contentId: "content-1" }, {
    url: "https://example.com/report",
    title: "Annual Report",
    note: "Primary source"
  })) as { reference: WorkflowReferenceDto };
  assert.equal(urlRef.reference.kind, "url");
  assert.equal(urlRef.reference.url, "https://example.com/report");

  const mediaRef = (await call("POST /content/:contentId/references", editor, { contentId: "content-1" }, {
    mediaId: "media-1",
    note: "Lead photo"
  })) as { reference: WorkflowReferenceDto };
  assert.equal(mediaRef.reference.kind, "media");
  assert.equal(mediaRef.reference.mediaId, "media-1");

  const listRes = (await call("GET /content/:contentId/references", editor, { contentId: "content-1" })) as {
    references: Array<WorkflowReferenceDto & { media: Record<string, unknown> | null }>;
  };
  assert.equal(listRes.references.length, 2);
  assert.equal(listRes.references[0].media, null);
  assert.equal(listRes.references[1].media?.path, "/uploads/hero.png");

  const delRes = (await call(
    "DELETE /content/:contentId/references/:referenceId",
    editor,
    { contentId: "content-1", referenceId: urlRef.reference.id }
  )) as { deleted: boolean; id: string };
  assert.equal(delRes.deleted, true);
  assert.equal(delRes.id, urlRef.reference.id);

  assert.equal(auditLogs.length, 3);
  assert.equal(auditLogs[0].action, "reference_added");
  assert.equal(auditLogs[1].action, "reference_added");
  assert.equal(auditLogs[2].action, "reference_removed");
});
