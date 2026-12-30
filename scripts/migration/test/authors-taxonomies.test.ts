import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { migrateAuthors, resolveAuthorEmail, type NewsdifyUser, type WpAuthor } from "../authors.ts";
import { readManifest } from "../manifest.ts";
import {
  migrateTaxonomies,
  sortCategoriesTopologically,
  type NewsdifyTerm,
  type WpTerm,
} from "../taxonomies.ts";

test("resolveAuthorEmail normalizes existing email and falls back to <slug>@relak.la", () => {
  assert.equal(
    resolveAuthorEmail({ id: 1, slug: "alice", email: " Alice@Example.COM " }),
    "alice@example.com",
  );
  assert.equal(resolveAuthorEmail({ id: 2, slug: "Bob-Writer" }), "bob-writer@relak.la");
  assert.equal(resolveAuthorEmail({ id: 3 }), "author-3@relak.la");
});

test("migrateAuthors creates editor users with random passwords and reuses existing by email", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "newsdify-authors-"));
  const manifestPath = path.join(tmpDir, "run.jsonl");
  try {
    const wpAuthors: WpAuthor[] = [
      { id: 1, name: "Admin", slug: "admin", email: "ADMIN@relak.la", link: "https://relak.la/author/admin/" },
      { id: 2, name: "Alice", slug: "alice", link: "https://relak.la/author/alice/" },
      { id: 3, name: "Bob", slug: "bob", email: "bob@relak.la", link: "https://relak.la/author/bob/" },
    ];
    const users: NewsdifyUser[] = [{ id: "u-admin", email: "admin@relak.la", role: "admin" }];
    const createBodies: Record<string, unknown>[] = [];
    let seq = 1;

    const wp = {
      async getAll<T>(endpoint: string): Promise<T[]> {
        assert.equal(endpoint, "users");
        return wpAuthors as T[];
      },
    };
    const newsdify = {
      async get<T>(_apiPath: string) {
        return { status: 200, data: { users } as T };
      },
      async post<T>(_apiPath: string, body?: unknown) {
        const record = body as Record<string, unknown>;
        createBodies.push(record);
        const created: NewsdifyUser = {
          id: `u-new-${seq++}`,
          email: String(record.email),
          name: String(record.name),
          role: String(record.role),
        };
        users.push(created);
        return { status: 201, data: created as T };
      },
    };

    const firstRun = await migrateAuthors(wp, newsdify, { manifestPath });
    assert.equal(firstRun.reused, 1);
    assert.equal(firstRun.created, 2);
    assert.equal(firstRun.idMap.get(1), "u-admin");
    assert.equal(firstRun.idMap.get(2), "u-new-1");
    assert.equal(firstRun.idMap.get(3), "u-new-2");
    assert.equal(createBodies.length, 2);
    assert.equal(createBodies[0].email, "alice@relak.la");
    assert.equal(createBodies[0].role, "editor");
    assert.equal(typeof createBodies[0].password, "string");
    assert.equal((createBodies[0].password as string).length, 64);

    // Re-run is idempotent: all 3 reused
    const secondRun = await migrateAuthors(wp, newsdify, { manifestPath });
    assert.equal(secondRun.reused, 3);
    assert.equal(secondRun.created, 0);
    assert.equal(createBodies.length, 2);

    const entries = readManifest(manifestPath);
    assert.equal(entries.length, 6);
    assert.deepEqual(
      entries.slice(0, 3).map((e) => e.action),
      ["reused", "created", "created"],
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("sortCategoriesTopologically handles multi-level nesting, orphans, and cycles", () => {
  const categories: WpTerm[] = [
    { id: 3, name: "Grandchild", slug: "grandchild", parent: 2 },
    { id: 2, name: "Child", slug: "child", parent: 1 },
    { id: 1, name: "Root", slug: "root", parent: 0 },
    { id: 4, name: "Orphan", slug: "orphan", parent: 999 },
    { id: 5, name: "Cycle A", slug: "cycle-a", parent: 6 },
    { id: 6, name: "Cycle B", slug: "cycle-b", parent: 5 },
  ];

  const sorted = sortCategoriesTopologically(categories);
  const indexOf = (id: number) => sorted.findIndex((c) => c.id === id);
  assert.equal(sorted.length, 6);
  assert.ok(indexOf(1) < indexOf(2));
  assert.ok(indexOf(2) < indexOf(3));
  assert.ok(indexOf(4) !== -1);
  assert.ok(indexOf(5) !== -1);
  assert.ok(indexOf(6) !== -1);
});

test("migrateTaxonomies links category parentId, imports tags, and is idempotent on re-run", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "newsdify-tax-"));
  const manifestPath = path.join(tmpDir, "run.jsonl");
  try {
    const wpCategories: WpTerm[] = [
      { id: 102, name: "Tech", slug: "tech", description: "Tech news", parent: 101, link: "https://relak.la/category/news/tech/" },
      { id: 101, name: "News", slug: "news", description: "All news", parent: 0, link: "https://relak.la/category/news/" },
    ];
    const wpTags: WpTerm[] = [
      { id: 201, name: "Breaking", slug: "breaking", description: "", link: "https://relak.la/tag/breaking/" },
    ];
    const terms: NewsdifyTerm[] = [
      { id: "t-existing-tag", taxonomy: "tag", name: "Breaking", slug: "breaking" },
    ];
    const createBodies: Record<string, unknown>[] = [];
    let seq = 1;

    const wp = {
      async getAll<T>(endpoint: string): Promise<T[]> {
        if (endpoint === "categories") return wpCategories as T[];
        if (endpoint === "tags") return wpTags as T[];
        throw new Error(`Unexpected endpoint: ${endpoint}`);
      },
    };
    const newsdify = {
      async get<T>(_apiPath: string) {
        return { status: 200, data: { terms } as T };
      },
      async post<T>(_apiPath: string, body?: unknown) {
        const record = body as Record<string, unknown>;
        createBodies.push(record);
        const created: NewsdifyTerm = {
          id: `t-new-${seq++}`,
          taxonomy: String(record.taxonomy),
          name: String(record.name),
          slug: String(record.slug),
          parentId: record.parentId ? String(record.parentId) : null,
        };
        terms.push(created);
        return { status: 201, data: created as T };
      },
    };

    const first = await migrateTaxonomies(wp, newsdify, { manifestPath });
    assert.equal(first.created, 2);
    assert.equal(first.reused, 1);
    assert.equal(first.categoryIdMap.get(101), "t-new-1");
    assert.equal(first.categoryIdMap.get(102), "t-new-2");
    assert.equal(first.tagIdMap.get(201), "t-existing-tag");
    assert.equal(createBodies[0].slug, "news");
    assert.equal(createBodies[0].parentId, undefined);
    assert.equal(createBodies[1].slug, "tech");
    assert.equal(createBodies[1].parentId, "t-new-1");

    const second = await migrateTaxonomies(wp, newsdify, { manifestPath });
    assert.equal(second.created, 0);
    assert.equal(second.reused, 3);
    assert.equal(createBodies.length, 2);

    const entries = readManifest(manifestPath);
    assert.equal(entries.length, 6);
    assert.deepEqual(
      entries.slice(0, 3).map((e) => ({ action: e.action, slug: e.slug })),
      [
        { action: "created", slug: "news" },
        { action: "created", slug: "tech" },
        { action: "reused", slug: "breaking" },
      ],
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
