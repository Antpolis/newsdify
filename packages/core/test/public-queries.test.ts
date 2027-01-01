import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  findContentByTypeAndSlug,
  findRedirect,
  findTermByTaxonomyAndSlug,
  listCategories,
  listPublishedArticles,
  listPublishedArticlesByTerm,
  type PublicDb
} from "../src/theme/public-queries.js";
import { content_terms, contents, media, redirects, terms, users } from "../src/db/schema/index.js";

function createMockDb(resolver: (table: unknown, callIndex: number, shape?: unknown) => unknown) {
  let callIndex = 0;
  const recorded: Array<{
    table: unknown;
    shape: unknown;
    whereClause?: unknown;
    hasWhere: boolean;
    hasOrderBy: boolean;
    limit?: number;
    offset?: number;
  }> = [];

  const db = {
    select(shape?: unknown) {
      const idx = callIndex++;
      let currentTable: unknown;
      const entry: (typeof recorded)[number] = {
        table: undefined,
        shape,
        hasWhere: false,
        hasOrderBy: false
      };

      const builder = {
        from(table: unknown) {
          currentTable = table;
          entry.table = table;
          recorded.push(entry);
          return builder;
        },
        innerJoin() {
          return builder;
        },
        where(clause?: unknown) {
          entry.whereClause = clause;
          entry.hasWhere = true;
          return builder;
        },
        groupBy() {
          return builder;
        },
        orderBy() {
          entry.hasOrderBy = true;
          return builder;
        },
        limit(n: number) {
          entry.limit = n;
          return builder;
        },
        offset(n: number) {
          entry.offset = n;
          return builder;
        },
        then(onFulfilled: (val: unknown) => unknown, onRejected?: (err: unknown) => unknown) {
          try {
            return Promise.resolve(resolver(currentTable, idx, shape)).then(onFulfilled, onRejected);
          } catch (err) {
            return Promise.reject(err).then(onFulfilled, onRejected);
          }
        }
      };

      return builder;
    }
  };

  return { db: db as unknown as PublicDb, recorded };
}

const now = new Date("2026-01-01T00:00:00.000Z");

describe("public-queries", () => {
  it("findRedirect returns { to, statusCode } from redirects.fromPath", async () => {
    const { db, recorded } = createMockDb((table) => {
      if (table === redirects) {
        return [{ toPath: "/new-path", statusCode: 301 }];
      }
      return [];
    });

    const result = await findRedirect(db, "/old-path");
    assert.deepEqual(result, { to: "/new-path", statusCode: 301 });
    assert.equal(recorded[0]?.table, redirects);
    assert.equal(recorded[0]?.hasWhere, true);
    assert.equal(recorded[0]?.limit, 1);
  });

  it("findRedirect returns null when no match exists", async () => {
    const { db } = createMockDb(() => []);
    const result = await findRedirect(db, "/missing");
    assert.equal(result, null);
  });

  it("findContentByTypeAndSlug hydrates coverMedia, terms (with isPrimary), and public author without passwordHash/email", async () => {
    const articleRow = {
      id: "c1",
      type: "article",
      slug: "hello-world",
      title: "Hello",
      excerpt: "Ex",
      body: "<p>Body</p>",
      bodyText: "Body",
      status: "draft",
      authorId: "u1",
      coverMediaId: "m1",
      publishedAt: null,
      createdAt: now,
      updatedAt: now
    };

    const { db, recorded } = createMockDb((table) => {
      if (table === contents) return [articleRow];
      if (table === media) {
        return [{ id: "m1", path: "uploads/cover.jpg", alt: "Cover Alt", width: 1200, height: 630 }];
      }
      if (table === content_terms) {
        return [
          {
            contentId: "c1",
            isPrimary: true,
            term: {
              id: "t1",
              taxonomy: "category",
              slug: "news",
              name: "News",
              description: "",
              parentId: null,
              coverMediaId: null,
              createdAt: now,
              updatedAt: now
            }
          },
          {
            contentId: "c1",
            isPrimary: false,
            term: {
              id: "t2",
              taxonomy: "tag",
              slug: "tech",
              name: "Tech",
              description: "",
              parentId: null,
              coverMediaId: null,
              createdAt: now,
              updatedAt: now
            }
          }
        ];
      }
      if (table === users) {
        return [{ id: "u1", name: "Alice" }];
      }
      return [];
    });

    const result = await findContentByTypeAndSlug(db, "article", "hello-world");
    assert.ok(result);
    assert.equal(result.status, "draft");
    assert.deepEqual(result.coverMedia, {
      url: "/uploads/cover.jpg",
      alt: "Cover Alt",
      width: 1200,
      height: 630
    });
    assert.equal(result.terms.length, 2);
    assert.equal(result.terms[0]?.slug, "news");
    assert.equal(result.terms[0]?.isPrimary, true);
    assert.equal(result.terms[1]?.slug, "tech");
    assert.equal(result.terms[1]?.isPrimary, false);
    assert.deepEqual(result.author, { id: "u1", name: "Alice" });
    assert.equal("passwordHash" in (result.author as unknown as Record<string, unknown>), false);
    assert.equal("email" in (result.author as unknown as Record<string, unknown>), false);

    // Verify users select projection only asks for id & name
    const userQuery = recorded.find((r) => r.table === users);
    assert.deepEqual(Object.keys((userQuery?.shape as Record<string, unknown>) ?? {}), [
      "id",
      "name"
    ]);
  });

  it("listPublishedArticles paginates and batch-hydrates without N+1 queries", async () => {
    const articles = [
      {
        id: "a1",
        type: "article",
        slug: "one",
        title: "One",
        excerpt: "",
        body: "",
        bodyText: "",
        status: "published",
        authorId: "u1",
        coverMediaId: "m1",
        publishedAt: now,
        createdAt: now,
        updatedAt: now
      },
      {
        id: "a2",
        type: "article",
        slug: "two",
        title: "Two",
        excerpt: "",
        body: "",
        bodyText: "",
        status: "published",
        authorId: "u1",
        coverMediaId: "m1",
        publishedAt: now,
        createdAt: now,
        updatedAt: now
      }
    ];

    const { db, recorded } = createMockDb((table, _idx, shape) => {
      if (table === contents && shape && typeof shape === "object" && "count" in shape) {
        return [{ count: 5 }];
      }
      if (table === contents) return articles;
      if (table === media) {
        return [{ id: "m1", path: "/uploads/shared.jpg", alt: "Shared", width: 800, height: 400 }];
      }
      if (table === content_terms) return [];
      if (table === users) return [{ id: "u1", name: "Alice" }];
      return [];
    });

    const result = await listPublishedArticles(db, { page: 2, perPage: 2 });
    assert.equal(result.total, 5);
    assert.equal(result.items.length, 2);
    assert.equal(result.items[0]?.coverMedia?.url, "/uploads/shared.jpg");
    assert.deepEqual(result.items[1]?.author, { id: "u1", name: "Alice" });

    // Only 1 query each for media, content_terms, users (no N+1)
    assert.equal(recorded.filter((r) => r.table === media).length, 1);
    assert.equal(recorded.filter((r) => r.table === content_terms).length, 1);
    assert.equal(recorded.filter((r) => r.table === users).length, 1);

    const listQuery = recorded.find((r) => r.table === contents && !r.shape);
    assert.equal(listQuery?.hasOrderBy, true);
    assert.equal(listQuery?.limit, 2);
    assert.equal(listQuery?.offset, 2);
  });

  it("listPublishedArticlesByTerm returns hydrated items and total", async () => {
    const contentRow = {
      id: "a1",
      type: "article",
      slug: "tagged",
      title: "Tagged",
      excerpt: "",
      body: "",
      bodyText: "",
      status: "published",
      authorId: null,
      coverMediaId: null,
      publishedAt: now,
      createdAt: now,
      updatedAt: now
    };

    const { db } = createMockDb((table, _idx, shape) => {
      if (table === content_terms && shape && typeof shape === "object" && "count" in shape) {
        return [{ count: 1 }];
      }
      if (table === content_terms && shape && typeof shape === "object" && "content" in shape) {
        return [{ content: contentRow }];
      }
      if (table === content_terms) return [];
      return [];
    });

    const result = await listPublishedArticlesByTerm(db, { termId: "t1", page: 1, perPage: 10 });
    assert.equal(result.total, 1);
    assert.equal(result.items.length, 1);
    assert.equal(result.items[0]?.slug, "tagged");
    assert.equal(result.items[0]?.coverMedia, null);
    assert.equal(result.items[0]?.author, null);
  });

  it("findTermByTaxonomyAndSlug and listCategories query terms table", async () => {
    const cat = {
      id: "t1",
      taxonomy: "category",
      slug: "news",
      name: "News",
      description: "",
      parentId: null,
      coverMediaId: null,
      createdAt: now,
      updatedAt: now
    };
    const { db } = createMockDb((table) => (table === terms ? [cat] : []));

    assert.deepEqual(await findTermByTaxonomyAndSlug(db, "category", "news"), cat);
    assert.deepEqual(await listCategories(db), [{ ...cat, articleCount: 0 }]);
  });

  it("prefixes relative media.path with /uploads/ without double-prefixing", async () => {
    const makeRow = (id: string, coverMediaId: string) => ({
      id,
      type: "article",
      slug: `post-${id}`,
      title: `Post ${id}`,
      excerpt: "",
      body: "",
      bodyText: "",
      status: "published",
      authorId: null,
      coverMediaId,
      publishedAt: now,
      createdAt: now,
      updatedAt: now
    });

    const { db } = createMockDb((table, _idx, shape) => {
      if (table === contents && shape && typeof shape === "object" && "count" in shape) {
        return [{ count: 4 }];
      }
      if (table === contents) {
        return [makeRow("1", "m1"), makeRow("2", "m2"), makeRow("3", "m3"), makeRow("4", "m4")];
      }
      if (table === media) {
        return [
          { id: "m1", path: "2026/img.jpg", alt: "A", width: 100, height: 100 },
          { id: "m2", path: "/2026/img2.jpg", alt: "B", width: 100, height: 100 },
          { id: "m3", path: "uploads/already.jpg", alt: "C", width: 100, height: 100 },
          { id: "m4", path: "/uploads/already2.jpg", alt: "D", width: 100, height: 100 }
        ];
      }
      if (table === content_terms) return [];
      return [];
    });

    const result = await listPublishedArticles(db, { page: 1, perPage: 10 });
    assert.equal(result.items[0]?.coverMedia?.url, "/uploads/2026/img.jpg");
    assert.equal(result.items[1]?.coverMedia?.url, "/uploads/2026/img2.jpg");
    assert.equal(result.items[2]?.coverMedia?.url, "/uploads/already.jpg");
    assert.equal(result.items[3]?.coverMedia?.url, "/uploads/already2.jpg");
  });

  it("applies publishedAt IS NULL OR publishedAt <= NOW guard in listPublishedArticles, listPublishedArticlesByTerm, and listCategories", async () => {
    const { PgDialect } = await import("drizzle-orm/pg-core");
    const dialect = new PgDialect();

    const { db, recorded } = createMockDb((table, _idx, shape) => {
      if (table === contents && shape && typeof shape === "object" && "count" in shape) {
        return [{ count: 0 }];
      }
      if (table === content_terms && shape && typeof shape === "object" && "count" in shape) {
        return [{ count: 0 }];
      }
      return [];
    });

    await listPublishedArticles(db, { page: 1, perPage: 10 });
    await listPublishedArticlesByTerm(db, { termId: "t1", page: 1, perPage: 10 });
    await listCategories(db);

    const contentListQuery = recorded.find((r) => r.table === contents && !r.shape);
    const termListQuery = recorded.find(
      (r) => r.table === content_terms && r.shape && typeof r.shape === "object" && "content" in r.shape
    );
    const categoryCountQuery = recorded.find(
      (r) => r.table === content_terms && r.shape && typeof r.shape === "object" && "termId" in r.shape
    );

    for (const [name, entry] of [
      ["listPublishedArticles", contentListQuery],
      ["listPublishedArticlesByTerm", termListQuery],
      ["listCategories", categoryCountQuery]
    ] as const) {
      assert.ok(entry?.whereClause, `${name} must pass a where clause`);
      const compiled = dialect.sqlToQuery(entry.whereClause as Parameters<typeof dialect.sqlToQuery>[0]);
      assert.match(
        compiled.sql,
        /"published_at" is null or "contents"\."published_at" <=/i,
        `${name} SQL should guard publishedAt IS NULL OR <= now; got: ${compiled.sql}`
      );
      assert.ok(
        compiled.params.some((p) => p instanceof Date || typeof p === "string"),
        `${name} SQL should include a timestamp param`
      );
    }
  });
});
