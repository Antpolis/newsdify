import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseEnvFile, redactSecrets } from "../env.ts";
import { appendManifestEntry, readManifest, type ManifestEntry } from "../manifest.ts";
import { rollbackEntries } from "../rollback.ts";

test("parseEnvFile parses KEY=VALUE lines and ignores comments/blanks", () => {
  const parsed = parseEnvFile(`
# comment
WP_BASE_URL=https://relak.la
USERNAME="alice"
PASSWORD='super-secret-value'

NEWSDIFY_EMAIL=admin@example.com
`);
  assert.equal(parsed.WP_BASE_URL, "https://relak.la");
  assert.equal(parsed.USERNAME, "alice");
  assert.equal(parsed.PASSWORD, "super-secret-value");
  assert.equal(parsed.NEWSDIFY_EMAIL, "admin@example.com");
});

test("redactSecrets masks known secret values and auth headers", () => {
  const input =
    "Failed auth with super-secret-pw and Cookie: newsdify_session=abc123; Authorization: Basic dXNlcjpwYXNz";
  const output = redactSecrets(input, ["super-secret-pw"]);
  assert.equal(output.includes("super-secret-pw"), false);
  assert.equal(output.includes("newsdify_session=abc123"), false);
  assert.equal(output.includes("dXNlcjpwYXNz"), false);
  assert.match(output, /\[REDACTED\]/);
});

test("manifest appendManifestEntry and readManifest preserve append-only JSONL records", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "newsdify-manifest-"));
  const manifestPath = path.join(tmpDir, "run-1.jsonl");
  try {
    const first: ManifestEntry = {
      timestamp: "2026-12-30T00:00:00.000Z",
      entityType: "user",
      action: "created",
      wpId: 1,
      newsdifyId: "u-1",
      slug: "alice",
      url: "https://relak.la/author/alice/",
    };
    const second: ManifestEntry = {
      timestamp: "2026-12-30T00:00:01.000Z",
      entityType: "content",
      action: "reused",
      wpId: 10,
      newsdifyId: "c-10",
      slug: "hello-world",
      url: "https://relak.la/hello-world/",
    };
    appendManifestEntry(manifestPath, first);
    appendManifestEntry(manifestPath, second);

    const entries = readManifest(manifestPath);
    assert.equal(entries.length, 2);
    assert.deepEqual(entries[0], first);
    assert.deepEqual(entries[1], second);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("rollbackEntries deletes only created entries in strict reverse FK order", async () => {
  const calls: string[] = [];
  const client = {
    async delete(apiPath: string) {
      calls.push(apiPath);
      return { status: 200 };
    },
  };

  const entries: ManifestEntry[] = [
    {
      timestamp: "2026-12-30T00:00:01.000Z",
      entityType: "user",
      action: "created",
      wpId: 1,
      newsdifyId: "user-1",
      slug: "author-1",
      url: "https://relak.la/author/1/",
    },
    {
      timestamp: "2026-12-30T00:00:02.000Z",
      entityType: "user",
      action: "created",
      wpId: 2,
      newsdifyId: "admin-id",
      slug: "admin",
      url: "https://relak.la/author/admin/",
    },
    {
      timestamp: "2026-12-30T00:00:03.000Z",
      entityType: "user",
      action: "reused",
      wpId: 3,
      newsdifyId: "user-reused",
      slug: "existing",
      url: "https://relak.la/author/existing/",
    },
    {
      timestamp: "2026-12-30T00:00:04.000Z",
      entityType: "media",
      action: "created",
      wpId: 10,
      newsdifyId: "media-1",
      slug: "photo-1",
      url: "https://relak.la/post-1/",
    },
    {
      timestamp: "2026-12-30T00:00:05.000Z",
      entityType: "term",
      action: "created",
      wpId: 20,
      newsdifyId: "term-1",
      slug: "news",
      url: "https://relak.la/category/news/",
    },
    {
      timestamp: "2026-12-30T00:00:06.000Z",
      entityType: "content",
      action: "created",
      wpId: 30,
      newsdifyId: "content-1",
      slug: "post-1",
      url: "https://relak.la/post-1/",
    },
  ];

  const result = await rollbackEntries(entries, client, {
    activeUserId: "admin-id",
  });

  assert.deepEqual(calls, [
    "/api/admin/contents/content-1",
    "/api/admin/terms/term-1",
    "/api/admin/media/media-1",
    "/api/admin/users/user-1",
  ]);
  assert.equal(result.deleted, 4);
  assert.equal(result.skippedReused, 1);
  assert.equal(result.skippedActiveUser, 1);
  assert.equal(result.alreadyGone, 0);
  assert.equal(result.failed, 0);
});

test("rollbackEntries treats 404 as idempotent success and supports url filter", async () => {
  const calls: string[] = [];
  const client = {
    async delete(apiPath: string) {
      calls.push(apiPath);
      return { status: apiPath.endsWith("content-a") ? 404 : 200 };
    },
  };

  const entries: ManifestEntry[] = [
    {
      timestamp: "2026-12-30T00:00:01.000Z",
      entityType: "content",
      action: "created",
      wpId: 1,
      newsdifyId: "content-a",
      slug: "a",
      url: "https://relak.la/a/",
    },
    {
      timestamp: "2026-12-30T00:00:02.000Z",
      entityType: "content",
      action: "created",
      wpId: 2,
      newsdifyId: "content-b",
      slug: "b",
      url: "https://relak.la/b/",
    },
  ];

  const result = await rollbackEntries(entries, client, {
    filterUrl: "https://relak.la/a/",
  });

  assert.deepEqual(calls, ["/api/admin/contents/content-a"]);
  assert.equal(result.deleted, 0);
  assert.equal(result.alreadyGone, 1);
  assert.equal(result.failed, 0);
});
