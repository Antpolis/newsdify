import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ContentService,
  ContentServiceError,
  type ContentStatusAuthorizationContext
} from "../src/index.js";

function createFakeDb(existingRow?: Record<string, unknown>) {
  const insertedRows: unknown[] = [];
  const updatedRows: unknown[] = [];

  const db = {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => (existingRow ? [existingRow] : [])
        }),
        innerJoin: () => ({
          where: () => ({
            orderBy: async () => []
          })
        })
      })
    }),
    transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        select: () => ({
          from: () => ({
            where: () => ({
              limit: async () => []
            }),
            innerJoin: () => ({
              where: () => ({
                orderBy: async () => []
              })
            })
          })
        }),
        insert: () => ({
          values: (val: unknown) => {
            insertedRows.push(val);
            return {
              returning: async () => [val]
            };
          }
        }),
        update: () => ({
          set: (val: unknown) => {
            updatedRows.push(val);
            return {
              where: () => ({
                returning: async () => [{ ...(existingRow ?? {}), ...(val as object) }]
              })
            };
          }
        })
      };
      return fn(tx);
    }
  };

  return { db: db as never, insertedRows, updatedRows };
}

describe("Content status-transition authorization guard", () => {
  it("invokes the guard on create with isCreate=true and existingStatus=null", async () => {
    const { db, insertedRows } = createFakeDb();
    const calls: ContentStatusAuthorizationContext[] = [];
    const service = new ContentService(db).setHooks({
      authorizeStatusChange: async (ctx) => {
        calls.push(ctx);
      }
    });

    await service.createContent(
      { type: "article", title: "Hello World", status: "published" },
      "actor-1",
      "editor"
    );

    assert.deepEqual(calls, [
      {
        actor: { id: "actor-1", role: "editor" },
        contentType: "article",
        existingStatus: null,
        nextStatus: "published",
        isCreate: true
      }
    ]);
    assert.equal(insertedRows.length, 1);
  });

  it("invokes the guard on update with isCreate=false and existingStatus", async () => {
    const now = new Date();
    const existingRow = {
      id: "01950000-0000-7000-8000-000000000001",
      type: "article",
      locale: "en-US",
      translationGroupId: null,
      slug: "hello-world",
      title: "Hello World",
      excerpt: "",
      body: "<p>Hi</p>",
      bodyText: "Hi",
      status: "draft",
      authorId: "author-1",
      coverMediaId: null,
      publishedAt: null,
      createdAt: now,
      updatedAt: now
    };
    const { db, updatedRows } = createFakeDb(existingRow);
    const calls: ContentStatusAuthorizationContext[] = [];
    const service = new ContentService(db).setHooks({
      authorizeStatusChange: async (ctx) => {
        calls.push(ctx);
      }
    });

    await service.updateContent(
      existingRow.id,
      { status: "published" },
      "author-1",
      "author"
    );

    assert.deepEqual(calls, [
      {
        actor: { id: "author-1", role: "author" },
        contentType: "article",
        existingStatus: "draft",
        nextStatus: "published",
        isCreate: false
      }
    ]);
    assert.equal(updatedRows.length, 1);
  });

  it("aborts create and propagates ContentServiceError(403, STATUS_TRANSITION_FORBIDDEN)", async () => {
    const { db, insertedRows } = createFakeDb();
    const service = new ContentService(db).setHooks({
      authorizeStatusChange: async () => {
        throw new Error("Authors cannot publish directly");
      }
    });

    await assert.rejects(
      () =>
        service.createContent(
          { type: "article", title: "Blocked", status: "published" },
          "author-1",
          "author"
        ),
      (err: unknown) => {
        assert.ok(err instanceof ContentServiceError);
        assert.equal(err.status, 403);
        assert.equal(err.code, "STATUS_TRANSITION_FORBIDDEN");
        assert.equal(err.message, "Authors cannot publish directly");
        return true;
      }
    );
    assert.equal(insertedRows.length, 0);
  });

  it("preserves explicit ContentServiceError thrown by the guard on update", async () => {
    const now = new Date();
    const existingRow = {
      id: "01950000-0000-7000-8000-000000000002",
      type: "article",
      locale: "en-US",
      translationGroupId: null,
      slug: "blocked-update",
      title: "Blocked Update",
      excerpt: "",
      body: "",
      bodyText: "",
      status: "draft",
      authorId: "author-1",
      coverMediaId: null,
      publishedAt: null,
      createdAt: now,
      updatedAt: now
    };
    const { db, updatedRows } = createFakeDb(existingRow);
    const service = new ContentService(db).setHooks({
      authorizeStatusChange: async () => {
        throw new ContentServiceError(403, "STATUS_TRANSITION_FORBIDDEN", "Forbidden transition");
      }
    });

    await assert.rejects(
      () => service.updateContent(existingRow.id, { status: "published" }, "author-1", "author"),
      (err: unknown) => {
        assert.ok(err instanceof ContentServiceError);
        assert.equal(err.status, 403);
        assert.equal(err.code, "STATUS_TRANSITION_FORBIDDEN");
        assert.equal(err.message, "Forbidden transition");
        return true;
      }
    );
    assert.equal(updatedRows.length, 0);
  });
});
