import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { access, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { eq } from "drizzle-orm";
import { createDatabase, type DatabaseConnection } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { content_media, contents, media, terms, users } from "../src/db/schema/index.ts";
import { createWebsiteRuntime, type WebsiteRuntime } from "../src/runtime.js";
import { hashPassword } from "../src/ulti/password.ulti.ts";

const hasTestDb = Boolean(
  process.env.NEWSDIFY_TEST_DB_HOST &&
    process.env.NEWSDIFY_TEST_DB_DATABASE &&
    process.env.NEWSDIFY_TEST_DB_USERNAME &&
    process.env.NEWSDIFY_TEST_DB_PASSWORD
);

const PNG_1X1 = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
  "hex"
);

async function loginAs(baseUrl: string, email: string, password: string): Promise<string> {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Requested-With": "newsdify-admin"
    },
    body: JSON.stringify({ email, password })
  });
  assert.equal(res.status, 200, `Login failed for ${email}: ${res.status}`);
  const setCookie = res.headers.get("set-cookie");
  assert.ok(setCookie, "Expected Set-Cookie header");
  return setCookie.split(";")[0];
}

describe("Media CRUD, upload, /uploads serving, media_terms & ON DELETE RESTRICT", { skip: !hasTestDb }, () => {
  let dbConn: DatabaseConnection;
  let runtime: WebsiteRuntime;
  let baseUrl: string;
  let uploadsDir: string;
  let adminCookie: string;
  let authorCookie: string;
  let adminId: string;
  let authorId: string;
  let termId: string;

  before(async () => {
    uploadsDir = await mkdtemp(path.join(os.tmpdir(), "newsdify-media-test-"));
    const dbConfig = {
      host: process.env.NEWSDIFY_TEST_DB_HOST!,
      port: Number(process.env.NEWSDIFY_TEST_DB_PORT ?? 5432),
      username: process.env.NEWSDIFY_TEST_DB_USERNAME!,
      password: process.env.NEWSDIFY_TEST_DB_PASSWORD!,
      database: process.env.NEWSDIFY_TEST_DB_DATABASE!
    };
    await runMigrations(dbConfig);
    dbConn = createDatabase(dbConfig);

    const now = new Date();
    adminId = randomUUID();
    authorId = randomUUID();
    const adminPassword = "admin-test-password-1";
    const authorPassword = "author-test-password-1";
    const adminEmail = `admin-${adminId.slice(0, 8)}@test.local`;
    const authorEmail = `author-${authorId.slice(0, 8)}@test.local`;

    await dbConn.db.insert(users).values([
      {
        id: adminId,
        email: adminEmail,
        name: "Test Admin",
        passwordHash: await hashPassword(adminPassword),
        role: "admin",
        createdAt: now,
        updatedAt: now
      },
      {
        id: authorId,
        email: authorEmail,
        name: "Test Author",
        passwordHash: await hashPassword(authorPassword),
        role: "author",
        createdAt: now,
        updatedAt: now
      }
    ]);

    termId = randomUUID();
    await dbConn.db.insert(terms).values({
      id: termId,
      taxonomy: "category",
      slug: `media-cat-${termId.slice(0, 8)}`,
      name: "Media Category",
      description: "",
      parentId: null,
      coverMediaId: null,
      createdAt: now,
      updatedAt: now
    });

    runtime = createWebsiteRuntime({
      db: dbConn,
      uploadsDir,
      logger: false
    });

    const server = await runtime.listen(0, "127.0.0.1");
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("Failed to get server address");
    baseUrl = `http://127.0.0.1:${addr.port}`;

    adminCookie = await loginAs(baseUrl, adminEmail, adminPassword);
    authorCookie = await loginAs(baseUrl, authorEmail, authorPassword);
  });

  after(async () => {
    if (runtime) await runtime.close();
    if (uploadsDir) await rm(uploadsDir, { recursive: true, force: true });
  });

  it("uploads valid PNG, extracts dimensions, serves /uploads/* with nosniff, and runs hooks", async () => {
    const form = new FormData();
    form.append("file", new Blob([PNG_1X1], { type: "image/png" }), "pixel.png");
    form.append("alt", "Test pixel");
    form.append("termIds", JSON.stringify([termId]));

    const res = await fetch(`${baseUrl}/api/admin/media`, {
      method: "POST",
      headers: {
        Cookie: authorCookie,
        "X-Requested-With": "newsdify-admin"
      },
      body: form
    });
    assert.equal(res.status, 201);
    const data = (await res.json()) as {
      item: {
        id: string;
        path: string;
        url: string;
        mimeType: string;
        width: number | null;
        height: number | null;
        sizeBytes: number;
        alt: string;
        createdAt: string;
        updatedAt: string;
        termIds: string[];
      };
    };
    assert.equal(data.item.mimeType, "image/png");
    assert.equal(data.item.width, 1);
    assert.equal(data.item.height, 1);
    assert.equal(data.item.sizeBytes, PNG_1X1.length);
    assert.equal(data.item.alt, "Test pixel");
    assert.equal(data.item.updatedAt, data.item.createdAt);
    assert.deepEqual(data.item.termIds, [termId]);
    assert.ok(data.item.url.startsWith("/uploads/"));

    // Verify static serving at /uploads/* with X-Content-Type-Options: nosniff
    const fileRes = await fetch(`${baseUrl}${data.item.url}`);
    assert.equal(fileRes.status, 200);
    assert.equal(fileRes.headers.get("x-content-type-options"), "nosniff");
    const servedBytes = Buffer.from(await fileRes.arrayBuffer());
    assert.deepEqual(servedBytes, PNG_1X1);

    // Author can GET list & single
    const listRes = await fetch(`${baseUrl}/api/admin/media?termId=${termId}`, {
      headers: { Cookie: authorCookie }
    });
    assert.equal(listRes.status, 200);
    const listBody = (await listRes.json()) as {
      items: Array<{ id: string; updatedAt: string; terms?: Array<{ id: string; taxonomy: string; slug: string; name: string }> }>;
    };
    const listedItem = listBody.items.find((i) => i.id === data.item.id);
    assert.ok(listedItem);
    assert.equal(listedItem.updatedAt, data.item.updatedAt);
    assert.ok(Array.isArray(listedItem.terms));
    assert.equal(listedItem.terms.length, 1);
    assert.equal(listedItem.terms[0].id, termId);
    assert.equal(listedItem.terms[0].taxonomy, "category");
    assert.equal(listedItem.terms[0].name, "Media Category");

    // Author receives 403 on PATCH, PUT /terms, DELETE
    const patchForbidden = await fetch(`${baseUrl}/api/admin/media/${data.item.id}`, {
      method: "PATCH",
      headers: {
        Cookie: authorCookie,
        "Content-Type": "application/json",
        "X-Requested-With": "newsdify-admin"
      },
      body: JSON.stringify({ alt: "nope" })
    });
    assert.equal(patchForbidden.status, 403);

    const termsForbidden = await fetch(`${baseUrl}/api/admin/media/${data.item.id}/terms`, {
      method: "PUT",
      headers: {
        Cookie: authorCookie,
        "Content-Type": "application/json",
        "X-Requested-With": "newsdify-admin"
      },
      body: JSON.stringify({ termIds: [] })
    });
    assert.equal(termsForbidden.status, 403);

    const delForbidden = await fetch(`${baseUrl}/api/admin/media/${data.item.id}`, {
      method: "DELETE",
      headers: {
        Cookie: authorCookie,
        "X-Requested-With": "newsdify-admin"
      }
    });
    assert.equal(delForbidden.status, 403);

    // Admin can PATCH alt and PUT /terms
    const patchOk = await fetch(`${baseUrl}/api/admin/media/${data.item.id}`, {
      method: "PATCH",
      headers: {
        Cookie: adminCookie,
        "Content-Type": "application/json",
        "X-Requested-With": "newsdify-admin"
      },
      body: JSON.stringify({ alt: "Updated alt" })
    });
    assert.equal(patchOk.status, 200);
    const patchBody = (await patchOk.json()) as { item: { alt: string; updatedAt: string } };
    assert.equal(patchBody.item.alt, "Updated alt");
    assert.ok(new Date(patchBody.item.updatedAt).getTime() >= new Date(data.item.updatedAt).getTime());

    const termsOk = await fetch(`${baseUrl}/api/admin/media/${data.item.id}/terms`, {
      method: "PUT",
      headers: {
        Cookie: adminCookie,
        "Content-Type": "application/json",
        "X-Requested-With": "newsdify-admin"
      },
      body: JSON.stringify({ termIds: [] })
    });
    assert.equal(termsOk.status, 200);
    const termsBody = (await termsOk.json()) as { item: { termIds: string[]; updatedAt: string } };
    assert.deepEqual(termsBody.item.termIds, []);
    assert.ok(new Date(termsBody.item.updatedAt).getTime() >= new Date(patchBody.item.updatedAt).getTime());

    // Link media to content to trigger ON DELETE RESTRICT -> 409 MEDIA_IN_USE
    const contentId = randomUUID();
    const now = new Date();
    await dbConn.db.insert(contents).values({
      id: contentId,
      type: "article",
      slug: `media-ref-${contentId.slice(0, 8)}`,
      title: "Ref Article",
      excerpt: "",
      body: "<p>body</p>",
      bodyText: "body",
      status: "draft",
      authorId: adminId,
      coverMediaId: null,
      publishedAt: null,
      createdAt: now,
      updatedAt: now
    });
    await dbConn.db.insert(content_media).values({
      contentId,
      mediaId: data.item.id,
      role: "inline",
      position: 0
    });

    const conflictRes = await fetch(`${baseUrl}/api/admin/media/${data.item.id}`, {
      method: "DELETE",
      headers: {
        Cookie: adminCookie,
        "X-Requested-With": "newsdify-admin"
      }
    });
    assert.equal(conflictRes.status, 409);
    const conflictBody = (await conflictRes.json()) as {
      code: string;
      referencedByContentIds: string[];
    };
    assert.equal(conflictBody.code, "MEDIA_IN_USE");
    assert.deepEqual(conflictBody.referencedByContentIds, [contentId]);

    // File must still exist on disk
    const absPath = path.resolve(uploadsDir, data.item.path);
    await access(absPath);

    // Unlink content_media and delete media -> 200 and file unlinked
    await dbConn.db.delete(content_media).where(eq(content_media.mediaId, data.item.id));
    const delOk = await fetch(`${baseUrl}/api/admin/media/${data.item.id}`, {
      method: "DELETE",
      headers: {
        Cookie: adminCookie,
        "X-Requested-With": "newsdify-admin"
      }
    });
    assert.equal(delOk.status, 200);
    await assert.rejects(() => access(absPath));

    const [checkDb] = await dbConn.db
      .select()
      .from(media)
      .where(eq(media.id, data.item.id))
      .limit(1);
    assert.equal(checkDb, undefined);
  });

  it("rejects SVG upload with 415", async () => {
    const form = new FormData();
    form.append("file", new Blob(["<svg></svg>"], { type: "image/svg+xml" }), "bad.svg");

    const res = await fetch(`${baseUrl}/api/admin/media`, {
      method: "POST",
      headers: {
        Cookie: adminCookie,
        "X-Requested-With": "newsdify-admin"
      },
      body: form
    });
    assert.equal(res.status, 415);
  });
});
