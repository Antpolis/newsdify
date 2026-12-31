import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, before, after } from "node:test";
import { fileURLToPath } from "node:url";
import { createWebsiteRuntime, type WebsiteRuntime } from "../src/runtime.js";
import { createDatabase, type DatabaseConnection } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { users, media, terms } from "../src/db/schema/index.ts";
import { hashPassword } from "../src/ulti/password.ulti.ts";
import { canPerform } from "../src/admin/rbac.js";
import { validate as isUuid } from "uuid";
import { TermServiceError } from "../src/repo/term.repo.ts";
import { eq } from "drizzle-orm";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEST_DB_HOST = process.env.NEWSDIFY_TEST_DB_HOST;

function getTestDbConfig() {
  return {
    host: process.env.NEWSDIFY_TEST_DB_HOST ?? "127.0.0.1",
    port: Number(process.env.NEWSDIFY_TEST_DB_PORT ?? "54328"),
    username: process.env.NEWSDIFY_TEST_DB_USERNAME ?? "newsdify",
    password: process.env.NEWSDIFY_TEST_DB_PASSWORD ?? "",
    database: process.env.NEWSDIFY_TEST_DB_DATABASE ?? "newsdify_test"
  };
}

describe("Term CRUD unit checks (offline)", () => {
  it("validates UUID strings accurately", () => {
    assert.equal(isUuid("550e8400-e29b-41d4-a716-446655440000"), true);
    assert.equal(isUuid("not-a-uuid"), false);
    assert.equal(isUuid(""), false);
  });

  it("constructs TermServiceError with status and code", () => {
    const err = new TermServiceError(409, "TERM_CYCLE", "Hierarchy cycle detected");
    assert.equal(err.status, 409);
    assert.equal(err.code, "TERM_CYCLE");
    assert.equal(err.message, "Hierarchy cycle detected");
    assert.ok(err instanceof Error);
  });

  it("enforces RBAC permissions for terms", () => {
    const admin = { id: "u1", role: "admin" };
    const editor = { id: "u2", role: "editor" };
    const author = { id: "u3", role: "author" };

    for (const perm of ["term:read", "term:create", "term:update", "term:delete"] as const) {
      assert.equal(canPerform(admin, perm), true);
      assert.equal(canPerform(editor, perm), true);
    }

    assert.equal(canPerform(author, "term:read"), true);
    assert.equal(canPerform(author, "term:create"), false);
    assert.equal(canPerform(author, "term:update"), false);
    assert.equal(canPerform(author, "term:delete"), false);
  });
});

describe("Term CRUD API integration (Postgres)", { skip: !TEST_DB_HOST }, () => {
  let dbConn: DatabaseConnection;
  let runtime: WebsiteRuntime;
  let baseUrl: string;
  let server: Awaited<ReturnType<WebsiteRuntime["listen"]>>;
  let adminCookie: string;
  let editorCookie: string;
  let authorCookie: string;
  let testMediaId: string;

  const hooksTriggered: Array<{ type: string; hook: string; payload: unknown }> = [];

  async function loginAs(email: string, password: string): Promise<string> {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-requested-with": "newsdify-admin"
      },
      body: JSON.stringify({ email, password })
    });
    assert.equal(res.status, 200);
    const setCookie = res.headers.get("set-cookie");
    assert.ok(setCookie);
    return setCookie.split(";")[0];
  }

  before(async () => {
    const dbConfig = getTestDbConfig();
    dbConn = createDatabase(dbConfig);
    await runMigrations(dbConfig);

    // Clean relevant tables
    await dbConn.db.delete(terms);
    await dbConn.db.delete(media);
    await dbConn.db.delete(users);

    const now = new Date();
    const adminPass = "AdminPass123!";
    const editorPass = "EditorPass123!";
    const authorPass = "AuthorPass123!";

    await dbConn.db.insert(users).values([
      {
        id: randomUUID(),
        email: "admin-terms@newsdify.local",
        passwordHash: await hashPassword(adminPass),
        name: "Admin User",
        role: "admin",
        createdAt: now,
        updatedAt: now
      },
      {
        id: randomUUID(),
        email: "editor-terms@newsdify.local",
        passwordHash: await hashPassword(editorPass),
        name: "Editor User",
        role: "editor",
        createdAt: now,
        updatedAt: now
      },
      {
        id: randomUUID(),
        email: "author-terms@newsdify.local",
        passwordHash: await hashPassword(authorPass),
        name: "Author User",
        role: "author",
        createdAt: now,
        updatedAt: now
      }
    ]);

    testMediaId = randomUUID();
    await dbConn.db.insert(media).values({
      id: testMediaId,
      path: `2026/12/${testMediaId}.png`,
      mimeType: "image/png",
      sizeBytes: 1234,
      width: 100,
      height: 100,
      alt: "Cover image",
      createdAt: now
    });

    runtime = createWebsiteRuntime({ db: dbConn });
    server = await runtime.listen(0, "127.0.0.1");
    const addr = server.address();
    assert.ok(addr && typeof addr === "object");
    baseUrl = `http://127.0.0.1:${addr.port}`;

    adminCookie = await loginAs("admin-terms@newsdify.local", adminPass);
    editorCookie = await loginAs("editor-terms@newsdify.local", editorPass);
    authorCookie = await loginAs("author-terms@newsdify.local", authorPass);
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await dbConn.close();
  });

  it("rejects unauthenticated requests with 401", async () => {
    const res = await fetch(`${baseUrl}/api/admin/terms`);
    assert.equal(res.status, 401);
  });

  it("rejects mutating requests without CSRF header or same-origin with 403", async () => {
    const postRes = await fetch(`${baseUrl}/api/admin/terms`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: adminCookie
      },
      body: JSON.stringify({ taxonomy: "category", name: "No CSRF" })
    });
    assert.equal(postRes.status, 403);

    const patchRes = await fetch(`${baseUrl}/api/admin/terms/${randomUUID()}`, {
      method: "PATCH",
      headers: {
        "content-type": "application/json",
        cookie: adminCookie
      },
      body: JSON.stringify({ name: "No CSRF" })
    });
    assert.equal(patchRes.status, 403);

    const delRes = await fetch(`${baseUrl}/api/admin/terms/${randomUUID()}`, {
      method: "DELETE",
      headers: { cookie: adminCookie }
    });
    assert.equal(delRes.status, 403);
  });

  it("rejects unknown taxonomy with 400", async () => {
    const res = await fetch(`${baseUrl}/api/admin/terms`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-requested-with": "newsdify-admin",
        cookie: adminCookie
      },
      body: JSON.stringify({ taxonomy: "unknown_tax", name: "Bad" })
    });
    assert.equal(res.status, 400);
  });

  it("creates category and tag terms with auto-generated slug and coverMediaId", async () => {
    const catRes = await fetch(`${baseUrl}/api/admin/terms`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-requested-with": "newsdify-admin",
        cookie: adminCookie
      },
      body: JSON.stringify({
        taxonomy: "category",
        name: "Breaking News",
        coverMediaId: testMediaId
      })
    });
    assert.equal(catRes.status, 201);
    const cat = await catRes.json();
    assert.equal(cat.taxonomy, "category");
    assert.equal(cat.name, "Breaking News");
    assert.equal(cat.slug, "breaking-news");
    assert.equal(cat.description, "");
    assert.equal(cat.coverMediaId, testMediaId);
    assert.ok(cat.id);

    const tagRes = await fetch(`${baseUrl}/api/admin/terms`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-requested-with": "newsdify-admin",
        cookie: editorCookie
      },
      body: JSON.stringify({
        taxonomy: "tag",
        name: "TypeScript 5",
        slug: "typescript-5",
        description: "All TS posts"
      })
    });
    assert.equal(tagRes.status, 201);
    const tag = await tagRes.json();
    assert.equal(tag.taxonomy, "tag");
    assert.equal(tag.slug, "typescript-5");
    assert.equal(tag.description, "All TS posts");
  });

  it("returns 409 Conflict on duplicate (taxonomy, slug)", async () => {
    const res = await fetch(`${baseUrl}/api/admin/terms`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-requested-with": "newsdify-admin",
        cookie: adminCookie
      },
      body: JSON.stringify({
        taxonomy: "category",
        name: "Breaking News",
        slug: "breaking-news"
      })
    });
    assert.equal(res.status, 409);
  });

  it("returns 400 when parentId or coverMediaId does not exist", async () => {
    const fakeId = randomUUID();
    const resParent = await fetch(`${baseUrl}/api/admin/terms`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-requested-with": "newsdify-admin",
        cookie: adminCookie
      },
      body: JSON.stringify({
        taxonomy: "category",
        name: "Orphan",
        parentId: fakeId
      })
    });
    assert.equal(resParent.status, 400);

    const resMedia = await fetch(`${baseUrl}/api/admin/terms`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-requested-with": "newsdify-admin",
        cookie: adminCookie
      },
      body: JSON.stringify({
        taxonomy: "category",
        name: "Bad Cover",
        coverMediaId: fakeId
      })
    });
    assert.equal(resMedia.status, 400);
  });

  it("lists and filters terms by taxonomy and q", async () => {
    const allRes = await fetch(`${baseUrl}/api/admin/terms`, {
      headers: { cookie: authorCookie }
    });
    assert.equal(allRes.status, 200);
    const allData = await allRes.json();
    assert.ok(allData.items.length >= 2);
    assert.equal(allData.pagination.page, 1);
    assert.equal(allData.pagination.perPage, 25);
    assert.ok(allData.pagination.total >= 2);

    const catRes = await fetch(`${baseUrl}/api/admin/terms?taxonomy=category`, {
      headers: { cookie: authorCookie }
    });
    assert.equal(catRes.status, 200);
    const catData = await catRes.json();
    assert.ok(catData.items.every((t: { taxonomy: string }) => t.taxonomy === "category"));

    const searchRes = await fetch(`${baseUrl}/api/admin/terms?q=TypeScript`, {
      headers: { cookie: authorCookie }
    });
    assert.equal(searchRes.status, 200);
    const searchData = await searchRes.json();
    assert.equal(searchData.items.length, 1);
    assert.equal(searchData.items[0].slug, "typescript-5");
    assert.equal(searchData.pagination.total, 1);
  });

  it("prevents parent_id self-reference and ancestor cycles with 409 Conflict", async () => {
    const createTerm = async (name: string, parentId?: string) => {
      const res = await fetch(`${baseUrl}/api/admin/terms`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-requested-with": "newsdify-admin",
          cookie: adminCookie
        },
        body: JSON.stringify({ taxonomy: "category", name, parentId })
      });
      assert.equal(res.status, 201);
      return res.json();
    };

    const termA = await createTerm("Cycle A");
    const termB = await createTerm("Cycle B", termA.id);
    const termC = await createTerm("Cycle C", termB.id);

    // Self-reference A -> A
    const selfRes = await fetch(`${baseUrl}/api/admin/terms/${termA.id}`, {
      method: "PATCH",
      headers: {
        "content-type": "application/json",
        "x-requested-with": "newsdify-admin",
        cookie: adminCookie
      },
      body: JSON.stringify({ parentId: termA.id })
    });
    assert.equal(selfRes.status, 409);

    // 2-node cycle A -> B -> A
    const twoCycleRes = await fetch(`${baseUrl}/api/admin/terms/${termA.id}`, {
      method: "PATCH",
      headers: {
        "content-type": "application/json",
        "x-requested-with": "newsdify-admin",
        cookie: adminCookie
      },
      body: JSON.stringify({ parentId: termB.id })
    });
    assert.equal(twoCycleRes.status, 409);

    // 3-node cycle A -> C -> B -> A
    const threeCycleRes = await fetch(`${baseUrl}/api/admin/terms/${termA.id}`, {
      method: "PATCH",
      headers: {
        "content-type": "application/json",
        "x-requested-with": "newsdify-admin",
        cookie: adminCookie
      },
      body: JSON.stringify({ parentId: termC.id })
    });
    assert.equal(threeCycleRes.status, 409);
  });

  it("enforces author RBAC: 200 on GET, 403 on POST/PATCH/DELETE", async () => {
    const [existing] = await dbConn.db
      .select()
      .from(terms)
      .where(eq(terms.slug, "typescript-5"));
    assert.ok(existing);

    const getRes = await fetch(`${baseUrl}/api/admin/terms/${existing.id}`, {
      headers: { cookie: authorCookie }
    });
    assert.equal(getRes.status, 200);

    const postRes = await fetch(`${baseUrl}/api/admin/terms`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-requested-with": "newsdify-admin",
        cookie: authorCookie
      },
      body: JSON.stringify({ taxonomy: "tag", name: "Author Forbidden" })
    });
    assert.equal(postRes.status, 403);

    const patchRes = await fetch(`${baseUrl}/api/admin/terms/${existing.id}`, {
      method: "PATCH",
      headers: {
        "content-type": "application/json",
        "x-requested-with": "newsdify-admin",
        cookie: authorCookie
      },
      body: JSON.stringify({ name: "Hacked" })
    });
    assert.equal(patchRes.status, 403);

    const deleteRes = await fetch(`${baseUrl}/api/admin/terms/${existing.id}`, {
      method: "DELETE",
      headers: {
        "x-requested-with": "newsdify-admin",
        cookie: authorCookie
      }
    });
    assert.equal(deleteRes.status, 403);
  });

  it("updates and deletes a term cleanly", async () => {
    const [existing] = await dbConn.db
      .select()
      .from(terms)
      .where(eq(terms.slug, "typescript-5"));
    assert.ok(existing);

    const patchRes = await fetch(`${baseUrl}/api/admin/terms/${existing.id}`, {
      method: "PATCH",
      headers: {
        "content-type": "application/json",
        "x-requested-with": "newsdify-admin",
        cookie: editorCookie
      },
      body: JSON.stringify({ name: "TypeScript 5.x", description: "Updated desc" })
    });
    assert.equal(patchRes.status, 200);
    const updated = await patchRes.json();
    assert.equal(updated.name, "TypeScript 5.x");
    assert.equal(updated.description, "Updated desc");

    const delRes = await fetch(`${baseUrl}/api/admin/terms/${existing.id}`, {
      method: "DELETE",
      headers: {
        "x-requested-with": "newsdify-admin",
        cookie: adminCookie
      }
    });
    assert.equal(delRes.status, 200);

    const getAfter = await fetch(`${baseUrl}/api/admin/terms/${existing.id}`, {
      headers: { cookie: adminCookie }
    });
    assert.equal(getAfter.status, 404);
  });
});
