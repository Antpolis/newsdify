import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import {
  CONTENT_CREATED_EVENT,
  CONTENT_DELETED_EVENT,
  CONTENT_UPDATED_EVENT
} from "../src/hooks/index.js";
import {
  ContentService,
  buildSessionCookie,
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  renderContentBody,
  sanitizeHtml
} from "../src/admin/index.js";
import { createDatabase, runMigrations, type DatabaseConnection } from "../src/db/index.js";
import { user_sessions, users } from "../src/db/schema/index.ts";
import { createWebsiteRuntime, type WebsiteRuntime } from "../src/runtime.js";

const testDbHost = process.env.NEWSDIFY_TEST_DB_HOST;
const testDbPort = process.env.NEWSDIFY_TEST_DB_PORT
  ? Number(process.env.NEWSDIFY_TEST_DB_PORT)
  : undefined;
const testDbUser = process.env.NEWSDIFY_TEST_DB_USERNAME;
const testDbPassword = process.env.NEWSDIFY_TEST_DB_PASSWORD;
const testDbName = process.env.NEWSDIFY_TEST_DB_DATABASE;

const hasTestDb = Boolean(
  testDbHost && testDbPort && testDbUser && testDbPassword && testDbName
);

const CSRF_HEADER = { "x-requested-with": "newsdify-admin" };

describe("Content formatting & sanitization unit checks", () => {
  it("strips XSS vectors while preserving safe rendered HTML", () => {
    const raw =
      '# Hello\n\nSafe **bold** text.\n\n<script>alert("xss")</script>\n\n<p onclick="alert(1)">Click</p>\n\n[Bad](javascript:alert(1))';
    const html = renderContentBody(raw, "markdown");
    assert.ok(html.includes("<h1>Hello</h1>"));
    assert.ok(html.includes("<strong>bold</strong>"));
    assert.ok(!html.includes("<script"));
    assert.ok(!html.includes("onclick="));
    assert.ok(!html.includes("javascript:"));
    assert.ok(sanitizeHtml('<iframe src="https://evil.test"></iframe><p>ok</p>') === "<p>ok</p>");
  });

  it("escapes plain text mode completely", () => {
    const html = renderContentBody("<script>alert(1)</script>\n\nLine 2", "text");
    assert.ok(!html.includes("<script>"));
    assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
    assert.ok(html.includes("<p>Line 2</p>"));
  });
});

describe(
  "Content CRUD, search, linking, RBAC, and Quick Article Post integration",
  { skip: !hasTestDb ? "NEWSDIFY_TEST_DB_* not configured" : false },
  () => {
    let dbConn: DatabaseConnection;
    let runtime: WebsiteRuntime;
    let baseUrl: string;
    let tmpDir: string;

    let adminCookie: string;
    let editorCookie: string;
    let authorACookie: string;
    let authorBCookie: string;
    let authorAId: string;
    let authorBId: string;

    let term1Id: string;
    let term2Id: string;
    let media1Id: string;
    let media2Id: string;
    let articleId: string;

    const hookEvents: Array<{ name: string; payload: unknown }> = [];

    async function seedUser(role: string, email: string): Promise<{ id: string; cookie: string }> {
      const id = randomUUID();
      const now = new Date();
      const passwordHash = await hashPassword("correct-horse-battery-staple");
      await dbConn.db.insert(users).values({
        id,
        email,
        name: `${role} user`,
        role,
        passwordHash,
        createdAt: now,
        updatedAt: now
      });
      const token = generateSessionToken();
      await dbConn.db.insert(user_sessions).values({
        id: randomUUID(),
        userId: id,
        tokenHash: hashSessionToken(token),
        ipAddress: "127.0.0.1",
        userAgent: "node-test",
        expiresAt: new Date(Date.now() + 60_000 * 60),
        lastUsedAt: now,
        revokedAt: null,
        createdAt: now
      });
      return { id, cookie: buildSessionCookie(token, false).split(";")[0] };
    }

    async function api(
      method: string,
      urlPath: string,
      options: { cookie?: string; csrf?: boolean; body?: unknown } = {}
    ): Promise<Response> {
      const headers: Record<string, string> = {};
      if (options.cookie) {
        headers.cookie = options.cookie;
      }
      if (options.csrf) {
        Object.assign(headers, CSRF_HEADER);
      }
      if (options.body !== undefined) {
        headers["content-type"] = "application/json";
      }
      return fetch(`${baseUrl}${urlPath}`, {
        method,
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined
      });
    }

    before(async () => {
      dbConn = createDatabase({
        host: testDbHost!,
        port: testDbPort!,
        username: testDbUser!,
        password: testDbPassword!,
        database: testDbName!
      });
      await runMigrations({
        host: testDbHost!,
        port: testDbPort!,
        username: testDbUser!,
        password: testDbPassword!,
        database: testDbName!
      });

      tmpDir = await mkdtemp(path.join(os.tmpdir(), "newsdify-content-test-"));
      runtime = createWebsiteRuntime({
        logger: false,
        db: dbConn,
        uploadsDir: tmpDir
      });

      const server = await runtime.listen(0, "127.0.0.1");
      const address = server.address();
      if (!address || typeof address === "string") {
        throw new Error("Failed to resolve test server address");
      }
      baseUrl = `http://127.0.0.1:${address.port}`;

      const suffix = randomUUID().slice(0, 8);
      const admin = await seedUser("admin", `admin-${suffix}@example.test`);
      const editor = await seedUser("editor", `editor-${suffix}@example.test`);
      const authorA = await seedUser("author", `author-a-${suffix}@example.test`);
      const authorB = await seedUser("author", `author-b-${suffix}@example.test`);

      adminCookie = admin.cookie;
      editorCookie = editor.cookie;
      authorACookie = authorA.cookie;
      authorAId = authorA.id;
      authorBCookie = authorB.cookie;
      authorBId = authorB.id;

      // Seed two terms via Term API
      const t1Res = await api("POST", "/api/admin/terms", {
        cookie: adminCookie,
        csrf: true,
        body: { taxonomy: "category", name: `News ${suffix}` }
      });
      assert.equal(t1Res.status, 201);
      term1Id = ((await t1Res.json()) as { id: string }).id;

      const t2Res = await api("POST", "/api/admin/terms", {
        cookie: adminCookie,
        csrf: true,
        body: { taxonomy: "tag", name: `Featured ${suffix}` }
      });
      assert.equal(t2Res.status, 201);
      term2Id = ((await t2Res.json()) as { id: string }).id;

      // Seed two media items directly in DB
      const { media } = await import("../src/db/schema/index.ts");
      media1Id = randomUUID();
      media2Id = randomUUID();
      const now = new Date();
      await dbConn.db.insert(media).values([
        {
          id: media1Id,
          path: `2026/12/cover-${suffix}.png`,
          mimeType: "image/png",
          sizeBytes: 123,
          width: 100,
          height: 100,
          alt: "Cover image",
          createdAt: now
        },
        {
          id: media2Id,
          path: `2026/12/gallery-${suffix}.png`,
          mimeType: "image/png",
          sizeBytes: 456,
          width: 200,
          height: 200,
          alt: "Gallery image",
          createdAt: now
        }
      ]);
    });

    after(async () => {
      await runtime?.close().catch(() => {});
      await dbConn?.close().catch(() => {});
      if (tmpDir) {
        await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
      }
    });

    it("enforces auth (401) and CSRF (403) on content endpoints", async () => {
      const unauth = await api("GET", "/api/admin/contents");
      assert.equal(unauth.status, 401);

      const noCsrfPost = await api("POST", "/api/admin/contents", {
        cookie: adminCookie,
        csrf: false,
        body: { type: "article", title: "No CSRF" }
      });
      assert.equal(noCsrfPost.status, 403);

      const noCsrfPutTerms = await api("PUT", `/api/admin/contents/${randomUUID()}/terms`, {
        cookie: adminCookie,
        csrf: false,
        body: { terms: [] }
      });
      assert.equal(noCsrfPutTerms.status, 403);

      const noCsrfPutMedia = await api("PUT", `/api/admin/contents/${randomUUID()}/media`, {
        cookie: adminCookie,
        csrf: false,
        body: { media: [] }
      });
      assert.equal(noCsrfPutMedia.status, 403);
    });

    it("supports Quick Article Post with XSS sanitization, bodyText preservation, coverMediaId, and terms/media linking", async () => {
      const rawMarkdown =
        '# Breaking News\n\nQuantum penguins launch.\n\n<script>alert("xss")</script>\n\n[Docs](javascript:alert(1))';
      const createRes = await api("POST", "/api/admin/contents", {
        cookie: authorACookie,
        csrf: true,
        body: {
          type: "article",
          title: "Quantum Penguins Launch",
          bodyText: rawMarkdown,
          bodyFormat: "markdown",
          status: "draft",
          coverMediaId: media1Id,
          terms: [
            { termId: term1Id, isPrimary: true },
            { termId: term2Id, isPrimary: false }
          ],
          media: [{ mediaId: media2Id, role: "gallery", position: 0 }]
        }
      });

      assert.equal(createRes.status, 201);
      const created = (await createRes.json()) as {
        id: string;
        type: string;
        slug: string;
        title: string;
        body: string;
        bodyText: string;
        status: string;
        authorId: string;
        coverMediaId: string | null;
        publishedAt: string | null;
        terms: Array<{ id: string; isPrimary: boolean }>;
        media: Array<{ id: string; role: string; position: number }>;
      };

      articleId = created.id;
      assert.equal(created.type, "article");
      assert.equal(created.slug, "quantum-penguins-launch");
      assert.equal(created.status, "draft");
      assert.equal(created.authorId, authorAId);
      assert.equal(created.coverMediaId, media1Id);
      assert.equal(created.publishedAt, null);
      assert.equal(created.bodyText, rawMarkdown);
      assert.ok(created.body.includes("<h1>Breaking News</h1>"));
      assert.ok(!created.body.includes("<script"));
      assert.ok(!created.body.includes("javascript:"));
      assert.equal(created.terms.length, 2);
      assert.equal(created.terms.find((t) => t.id === term1Id)?.isPrimary, true);
      assert.equal(created.media.length, 1);
      assert.equal(created.media[0].id, media2Id);
      assert.equal(created.media[0].role, "gallery");
      assert.equal(created.media[0].position, 0);
    });

    it("returns 409 Conflict on duplicate (type, slug)", async () => {
      const dupRes = await api("POST", "/api/admin/contents", {
        cookie: adminCookie,
        csrf: true,
        body: {
          type: "article",
          title: "Duplicate",
          slug: "quantum-penguins-launch",
          bodyText: "dup"
        }
      });
      assert.equal(dupRes.status, 409);
    });

    it("supports filtering by type, status, termId, and full-text search q", async () => {
      const res = await api(
        "GET",
        `/api/admin/contents?type=article&status=draft&termId=${term1Id}&q=penguins`
      , { cookie: adminCookie });
      assert.equal(res.status, 200);
      const data = (await res.json()) as {
        items: Array<{ id: string }>;
        pagination: { page: number; perPage: number; total: number; totalPages: number };
      };
      assert.ok(data.items.some((c) => c.id === articleId));
      assert.equal(data.pagination.page, 1);
      assert.equal(data.pagination.perPage, 25);
      assert.ok(data.pagination.total >= 1);

      const partialRes = await api("GET", "/api/admin/contents?q=peng", {
        cookie: adminCookie
      });
      assert.equal(partialRes.status, 200);
      const partialData = (await partialRes.json()) as {
        items: Array<{ id: string }>;
        pagination: { total: number };
      };
      assert.ok(partialData.items.some((c) => c.id === articleId));
      assert.ok(partialData.pagination.total >= 1);

      const missRes = await api("GET", "/api/admin/contents?q=nonexistentxyztoken999", {
        cookie: adminCookie
      });
      assert.equal(missRes.status, 200);
      const missData = (await missRes.json()) as {
        items: Array<{ id: string }>;
        pagination: { total: number; totalPages: number };
      };
      assert.equal(missData.items.length, 0);
      assert.equal(missData.pagination.total, 0);
      assert.equal(missData.pagination.totalPages, 1);
    });

    it("enforces author ownership RBAC (403 on another author's content)", async () => {
      const patchRes = await api("PATCH", `/api/admin/contents/${articleId}`, {
        cookie: authorBCookie,
        csrf: true,
        body: { title: "Hijacked" }
      });
      assert.equal(patchRes.status, 403);

      const termsRes = await api("PUT", `/api/admin/contents/${articleId}/terms`, {
        cookie: authorBCookie,
        csrf: true,
        body: { terms: [] }
      });
      assert.equal(termsRes.status, 403);

      const mediaRes = await api("PUT", `/api/admin/contents/${articleId}/media`, {
        cookie: authorBCookie,
        csrf: true,
        body: { media: [] }
      });
      assert.equal(mediaRes.status, 403);

      const delRes = await api("DELETE", `/api/admin/contents/${articleId}`, {
        cookie: authorBCookie,
        csrf: true
      });
      assert.equal(delRes.status, 403);
      assert.notEqual(authorAId, authorBId);
    });

    it("auto-sets publishedAt when publishing and allows editor to update any content", async () => {
      const patchRes = await api("PATCH", `/api/admin/contents/${articleId}`, {
        cookie: editorCookie,
        csrf: true,
        body: { status: "published" }
      });
      assert.equal(patchRes.status, 200);
      const updated = (await patchRes.json()) as {
        status: string;
        publishedAt: string | null;
      };
      assert.equal(updated.status, "published");
      assert.ok(updated.publishedAt);
    });

    it("prevents deleting media referenced in content_media (409 MEDIA_IN_USE)", async () => {
      const delMediaRes = await api("DELETE", `/api/admin/media/${media2Id}`, {
        cookie: adminCookie,
        csrf: true
      });
      assert.equal(delMediaRes.status, 409);
      const body = (await delMediaRes.json()) as { code?: string };
      assert.equal(body.code, "MEDIA_IN_USE");
    });

    it("replaces terms and media transactionally via PUT endpoints and deletes content cleanly", async () => {
      const putTermsRes = await api("PUT", `/api/admin/contents/${articleId}/terms`, {
        cookie: authorACookie,
        csrf: true,
        body: { terms: [{ termId: term2Id, isPrimary: true }] }
      });
      assert.equal(putTermsRes.status, 200);
      const putTermsBody = (await putTermsRes.json()) as {
        terms: Array<{ id: string; isPrimary: boolean }>;
      };
      assert.equal(putTermsBody.terms.length, 1);
      assert.equal(putTermsBody.terms[0].id, term2Id);
      assert.equal(putTermsBody.terms[0].isPrimary, true);

      const putMediaRes = await api("PUT", `/api/admin/contents/${articleId}/media`, {
        cookie: authorACookie,
        csrf: true,
        body: { media: [] }
      });
      assert.equal(putMediaRes.status, 200);
      const putMediaBody = (await putMediaRes.json()) as { media: unknown[] };
      assert.equal(putMediaBody.media.length, 0);

      const delRes = await api("DELETE", `/api/admin/contents/${articleId}`, {
        cookie: authorACookie,
        csrf: true
      });
      assert.equal(delRes.status, 200);

      const getAfter = await api("GET", `/api/admin/contents/${articleId}`, {
        cookie: adminCookie
      });
      assert.equal(getAfter.status, 404);
    });

    it("emits content lifecycle events via ContentService", async () => {
      const localEvents: string[] = [];
      const service = new ContentService({
        db: dbConn.db,
        emitEvent: async (hook) => {
          localEvents.push(hook);
        }
      });
      const created = await service.createContent(
        { type: "page", title: "Hook Test Page", bodyText: "hello" },
        authorAId
      );
      await service.updateContent(created.id, { title: "Hook Test Page 2" }, authorAId);
      await service.deleteContent(created.id, authorAId);
      assert.deepEqual(localEvents, [
        CONTENT_CREATED_EVENT,
        CONTENT_UPDATED_EVENT,
        CONTENT_DELETED_EVENT
      ]);
      assert.equal(hookEvents.length, 0);
    });

    it("supports authorId (admin/editor only, validated) and backdated publishedAt on POST/PATCH", async () => {
      const historicalDate = "2021-05-14T10:30:00.000Z";
      const updatedDate = "2022-08-20T15:45:00.000Z";

      // Author cannot spoof authorId on POST
      const spoofCreateRes = await api("POST", "/api/admin/contents", {
        cookie: authorACookie,
        csrf: true,
        body: {
          type: "article",
          title: "Spoofed Post",
          status: "draft",
          authorId: authorBId
        }
      });
      assert.equal(spoofCreateRes.status, 403);
      assert.equal(((await spoofCreateRes.json()) as { code?: string }).code, "FORBIDDEN");

      // Invalid authorId UUID returns 400 INVALID_AUTHOR_ID
      const invalidAuthorRes = await api("POST", "/api/admin/contents", {
        cookie: adminCookie,
        csrf: true,
        body: {
          type: "article",
          title: "Invalid Author Post",
          status: "draft",
          authorId: "not-a-uuid"
        }
      });
      assert.equal(invalidAuthorRes.status, 400);
      assert.equal(((await invalidAuthorRes.json()) as { code?: string }).code, "INVALID_AUTHOR_ID");

      // Missing user UUID returns 400 AUTHOR_NOT_FOUND
      const missingAuthorRes = await api("POST", "/api/admin/contents", {
        cookie: adminCookie,
        csrf: true,
        body: {
          type: "article",
          title: "Missing Author Post",
          status: "draft",
          authorId: randomUUID()
        }
      });
      assert.equal(missingAuthorRes.status, 400);
      assert.equal(((await missingAuthorRes.json()) as { code?: string }).code, "AUTHOR_NOT_FOUND");

      // Invalid publishedAt returns 400 INVALID_PUBLISHED_AT
      const invalidDateRes = await api("POST", "/api/admin/contents", {
        cookie: adminCookie,
        csrf: true,
        body: {
          type: "article",
          title: "Invalid Date Post",
          status: "published",
          publishedAt: "not-a-date"
        }
      });
      assert.equal(invalidDateRes.status, 400);
      assert.equal(((await invalidDateRes.json()) as { code?: string }).code, "INVALID_PUBLISHED_AT");

      // Admin creates published post with explicit authorId and backdated publishedAt
      const createRes = await api("POST", "/api/admin/contents", {
        cookie: adminCookie,
        csrf: true,
        body: {
          type: "article",
          title: "Migrated Post",
          status: "published",
          authorId: authorAId,
          publishedAt: historicalDate
        }
      });
      assert.equal(createRes.status, 201);
      const created = (await createRes.json()) as {
        id: string;
        authorId: string;
        publishedAt: string | null;
      };
      assert.equal(created.authorId, authorAId);
      assert.equal(created.publishedAt, historicalDate);

      // Author cannot reassign authorId on PATCH
      const spoofPatchRes = await api("PATCH", `/api/admin/contents/${created.id}`, {
        cookie: authorACookie,
        csrf: true,
        body: { authorId: authorBId }
      });
      assert.equal(spoofPatchRes.status, 403);
      assert.equal(((await spoofPatchRes.json()) as { code?: string }).code, "FORBIDDEN");

      // Editor can reassign authorId and update publishedAt
      const patchRes = await api("PATCH", `/api/admin/contents/${created.id}`, {
        cookie: editorCookie,
        csrf: true,
        body: { authorId: authorBId, publishedAt: updatedDate }
      });
      assert.equal(patchRes.status, 200);
      const patched = (await patchRes.json()) as {
        authorId: string;
        publishedAt: string | null;
      };
      assert.equal(patched.authorId, authorBId);
      assert.equal(patched.publishedAt, updatedDate);

      // Cleanup
      await api("DELETE", `/api/admin/contents/${created.id}`, {
        cookie: adminCookie,
        csrf: true
      });
    });
  }
);
