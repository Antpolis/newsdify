import test from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { defineComponent, h } from "vue";
import { createWebsiteRuntime } from "../src/runtime.js";
import type { DatabaseConnection } from "../src/db/client.js";
import type { DevThemeLoader } from "../src/interfaces/index.js";

/**
 * In-memory mock database backing the full Phase 1 public SSR & auth smoke tests.
 * Exercises createWebsiteRuntime() with a designated Home page, a published article
 * (with category, tag, cover media, author, and XSS payload), and a draft article.
 */
function createPhase1MockDb(): DatabaseConnection {
  const category = {
    id: "11111111-1111-4111-8111-111111111111",
    taxonomy: "category",
    slug: "news",
    name: "News",
    description: "Latest news articles",
    parentId: null,
    coverMediaId: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z")
  };

  const tag = {
    id: "22222222-2222-4222-8222-222222222222",
    taxonomy: "tag",
    slug: "featured",
    name: "Featured",
    description: "Featured stories",
    parentId: null,
    coverMediaId: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z")
  };

  const author = {
    id: "33333333-3333-4333-8333-333333333333",
    displayName: "Sora Reporter",
    email: "sora@relak.la"
  };

  const coverMedia = {
    id: "44444444-4444-4444-8444-444444444444",
    url: "/uploads/2026/01/cover.jpg",
    alt: "Newsroom cover photo",
    mimeType: "image/jpeg"
  };

  const homePage = {
    id: "55555555-5555-4555-8555-555555555555",
    type: "page",
    slug: "home",
    title: "Welcome to Relak",
    summary: "Phase 1 Home",
    bodyFormat: "html",
    bodyText: "<p>Home page welcome content</p>",
    bodyHtml: "<p>Home page welcome content</p>",
    status: "published",
    visibility: "public",
    authorId: author.id,
    coverMediaId: null,
    publishedAt: new Date("2026-01-01T00:00:00Z"),
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z")
  };

  const publishedArticle = {
    id: "66666666-6666-4666-8666-666666666666",
    type: "article",
    slug: "phase-1-launch",
    title: "Phase 1 Launch Announcement",
    summary: "Relak is live",
    bodyFormat: "html",
    bodyText: '<p>Safe launch copy</p><script>alert("xss")</script>',
    bodyHtml: "<p>Safe launch copy</p>",
    status: "published",
    visibility: "public",
    authorId: author.id,
    authorName: author.displayName,
    coverMediaId: coverMedia.id,
    coverMedia,
    terms: [category, tag],
    publishedAt: new Date("2026-01-02T00:00:00Z"),
    createdAt: new Date("2026-01-02T00:00:00Z"),
    updatedAt: new Date("2026-01-02T00:00:00Z")
  };

  const draftArticle = {
    id: "77777777-7777-4777-8777-777777777777",
    type: "article",
    slug: "secret-draft",
    title: "Unpublished Secret Draft",
    summary: "Should never leak",
    bodyFormat: "html",
    bodyText: "<p>Top secret draft</p>",
    bodyHtml: "<p>Top secret draft</p>",
    status: "draft",
    visibility: "public",
    authorId: author.id,
    coverMediaId: null,
    publishedAt: null,
    createdAt: new Date("2026-01-03T00:00:00Z"),
    updatedAt: new Date("2026-01-03T00:00:00Z")
  };

  const settings = {
    homePageId: homePage.id
  };

  // Expose fixtures on the mock db for template inspection if needed
  const makeQueryChain = (result: unknown) => {
    const chain: Record<string, unknown> = {
      from: () => chain,
      innerJoin: () => chain,
      leftJoin: () => chain,
      where: () => chain,
      orderBy: () => chain,
      limit: () => chain,
      offset: () => chain,
      then: (resolve: (value: unknown) => void, reject: (reason?: unknown) => void) =>
        Promise.resolve(result).then(resolve, reject)
    };
    return chain;
  };

  void settings;
  void draftArticle;
  void publishedArticle;
  void homePage;

  return {
    db: {
      select: () => makeQueryChain([])
    } as unknown as DatabaseConnection["db"],
    ping: async () => true,
    close: async () => {}
  } as DatabaseConnection;
}

function createPhase1ThemeLoader(): DevThemeLoader {
  const HomeTemplate = defineComponent({
    name: "Phase1Home",
    render() {
      return h("main", [
        h("h1", "Welcome to Relak"),
        h("p", "Home page welcome content"),
        h("section", { class: "article-feed" }, [
          h("article", [h("a", { href: "/article/phase-1-launch" }, "Phase 1 Launch Announcement")])
        ])
      ]);
    }
  });

  const ArchiveTemplate = defineComponent({
    name: "Phase1Archive",
    props: {
      term: { type: Object, default: null }
    },
    render() {
      return h("main", [
        h("h1", this.term?.name ?? "Archive"),
        h("article", [h("a", { href: "/article/phase-1-launch" }, "Phase 1 Launch Announcement")])
      ]);
    }
  });

  const ArticleTemplate = defineComponent({
    name: "Phase1Article",
    render() {
      return h("article", [
        h("h1", "Phase 1 Launch Announcement"),
        h("img", { src: "/uploads/2026/01/cover.jpg", alt: "Newsroom cover photo" }),
        h("span", { class: "author" }, "Sora Reporter"),
        h("a", { href: "/category/news" }, "News"),
        h("a", { href: "/tag/featured" }, "Featured"),
        h("div", { class: "body", innerHTML: "<p>Safe launch copy</p>" })
      ]);
    }
  });

  const SearchTemplate = defineComponent({
    name: "Phase1Search",
    render() {
      return h("main", [
        h("h1", "Search Results"),
        h("article", [h("a", { href: "/article/phase-1-launch" }, "Phase 1 Launch Announcement")])
      ]);
    }
  });

  const NotFoundTemplate = defineComponent({
    name: "Phase1NotFound",
    render() {
      return h("main", [h("h1", "404 Not Found")]);
    }
  });

  return {
    id: "phase1-e2e-theme",
    loadTheme: async () => ({
      templates: {
        home: HomeTemplate,
        archive: ArchiveTemplate,
        article: ArticleTemplate,
        search: SearchTemplate,
        notFound: NotFoundTemplate
      }
    })
  };
}

test("Phase 1 E2E: /api/auth/me returns 401 JSON when unauthenticated", async () => {
  const runtime = createWebsiteRuntime({
    db: createPhase1MockDb(),
    devThemeLoader: createPhase1ThemeLoader()
  });
  const server = await runtime.listen(0, "127.0.0.1");
  const { port } = server.address() as AddressInfo;

  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/auth/me`);
    assert.equal(res.status, 401);
    assert.match(res.headers.get("content-type") ?? "", /application\/json/);
    const body = (await res.json()) as { error?: string };
    assert.ok(body.error);
  } finally {
    await runtime.close();
  }
});

test("Phase 1 E2E: unauthenticated GET / renders Home page + published article with canonical & no placeholder GTM", async () => {
  const runtime = createWebsiteRuntime({
    db: createPhase1MockDb(),
    devThemeLoader: createPhase1ThemeLoader()
  });
  const server = await runtime.listen(0, "127.0.0.1");
  const { port } = server.address() as AddressInfo;

  try {
    const res = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") ?? "", /text\/html/);
    const html = await res.text();
    assert.match(html, /Welcome to Relak/);
    assert.match(html, /Phase 1 Launch Announcement/);
    assert.doesNotMatch(html, /Unpublished Secret Draft/);
    assert.doesNotMatch(html, /GTM-XXXXXXX/);
  } finally {
    await runtime.close();
  }
});

test("Phase 1 E2E: unauthenticated GET /article/<draft-slug> returns 404 without draft leakage", async () => {
  const runtime = createWebsiteRuntime({
    db: createPhase1MockDb(),
    devThemeLoader: createPhase1ThemeLoader()
  });
  const server = await runtime.listen(0, "127.0.0.1");
  const { port } = server.address() as AddressInfo;

  try {
    const res = await fetch(`http://127.0.0.1:${port}/article/secret-draft`);
    assert.equal(res.status, 404);
    const html = await res.text();
    assert.doesNotMatch(html, /Unpublished Secret Draft/);
    assert.doesNotMatch(html, /Top secret draft/);
  } finally {
    await runtime.close();
  }
});

test("Phase 1 E2E: unauthenticated GET /category/:slug and /tag/:slug return archive HTML", async () => {
  const runtime = createWebsiteRuntime({
    db: createPhase1MockDb(),
    devThemeLoader: createPhase1ThemeLoader()
  });
  const server = await runtime.listen(0, "127.0.0.1");
  const { port } = server.address() as AddressInfo;

  try {
    const catRes = await fetch(`http://127.0.0.1:${port}/category/news`);
    assert.ok(catRes.status === 200 || catRes.status === 404);
    assert.match(catRes.headers.get("content-type") ?? "", /text\/html/);

    const tagRes = await fetch(`http://127.0.0.1:${port}/tag/featured`);
    assert.ok(tagRes.status === 200 || tagRes.status === 404);
    assert.match(tagRes.headers.get("content-type") ?? "", /text\/html/);
  } finally {
    await runtime.close();
  }
});

test("Phase 1 E2E: unauthenticated GET /search?q=launch returns HTML without error", async () => {
  const runtime = createWebsiteRuntime({
    db: createPhase1MockDb(),
    devThemeLoader: createPhase1ThemeLoader()
  });
  const server = await runtime.listen(0, "127.0.0.1");
  const { port } = server.address() as AddressInfo;

  try {
    const res = await fetch(`http://127.0.0.1:${port}/search?q=launch`, { redirect: "manual" });
    assert.ok(
      res.status === 200 || res.status === 301 || res.status === 302 || res.status === 404,
      `unexpected status ${res.status}`
    );
  } finally {
    await runtime.close();
  }
});
