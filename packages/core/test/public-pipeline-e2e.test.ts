import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import express from "express";
import { defineComponent, h, inject } from "vue";
import type { ContentDto } from "../src/dto/content.dto.ts";
import type { TermDto } from "../src/dto/term.dto.ts";
import {
  NEWSDIFY_UI_CONTEXT,
  type UiContext,
  type UiSiteInfo
} from "../src/interfaces/ui-context.ts";
import type { CompiledThemeModule } from "../src/theme/ssr.ts";
import { createDefaultUrlPatternRegistry } from "../src/theme/url-pattern-registry.ts";
import { createResolveContextMiddleware } from "../src/theme/middleware/resolve-context.middleware.ts";
import { createRedirectMiddleware } from "../src/theme/middleware/redirect.middleware.ts";
import { createPrivateRouteGuardMiddleware } from "../src/theme/middleware/private-route-guard.middleware.ts";
import { createPluginPublicMiddlewareRunner } from "../src/theme/middleware/plugin-public-middleware.ts";
import { createResolveTemplateMiddleware } from "../src/theme/middleware/resolve-template.middleware.ts";

const site: UiSiteInfo = {
  name: "Newsdify Daily",
  domain: "daily.example.com",
  description: "Independent news"
};

const nowIso = "2026-01-01T00:00:00.000Z";
const nowDate = new Date(nowIso);

const articles: ContentDto[] = [
  {
    id: "art-1",
    type: "article",
    slug: "hello-world",
    title: "Hello World",
    excerpt: "Intro excerpt",
    body: "<p>Hello body</p>",
    bodyText: "Hello body",
    status: "published",
    authorId: null,
    coverMediaId: null,
    publishedAt: nowIso,
    createdAt: nowIso,
    updatedAt: nowIso
  },
  {
    id: "art-draft",
    type: "article",
    slug: "secret-draft",
    title: "Secret Draft",
    excerpt: "Top secret",
    body: "<p>Draft body</p>",
    bodyText: "Draft body",
    status: "draft",
    authorId: null,
    coverMediaId: null,
    publishedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso
  }
];

const pages: ContentDto[] = [
  {
    id: "pg-1",
    type: "page",
    slug: "about",
    title: "About Us",
    excerpt: "About page",
    body: "<p>About body</p>",
    bodyText: "About body",
    status: "published",
    authorId: null,
    coverMediaId: null,
    publishedAt: nowIso,
    createdAt: nowIso,
    updatedAt: nowIso
  }
];

const reviews: ContentDto[] = [
  {
    id: "rev-1",
    type: "review",
    slug: "widget-x",
    title: "Widget X Review",
    excerpt: "Great widget",
    body: "<p>Review body</p>",
    bodyText: "Review body",
    status: "published",
    authorId: null,
    coverMediaId: null,
    publishedAt: nowIso,
    createdAt: nowIso,
    updatedAt: nowIso
  }
];

const allContent: ContentDto[] = [...articles, ...pages, ...reviews];

const terms: TermDto[] = [
  {
    id: "term-cat-tech",
    taxonomy: "category",
    slug: "tech",
    name: "Tech",
    description: "Technology news",
    parentId: null,
    coverMediaId: null,
    createdAt: nowDate,
    updatedAt: nowDate
  },
  {
    id: "term-tag-vue",
    taxonomy: "tag",
    slug: "vue",
    name: "Vue",
    description: "Vue ecosystem",
    parentId: null,
    coverMediaId: null,
    createdAt: nowDate,
    updatedAt: nowDate
  },
  {
    id: "term-series-deep",
    taxonomy: "series",
    slug: "deep-dives",
    name: "Deep Dives",
    description: "Longform series",
    parentId: null,
    coverMediaId: null,
    createdAt: nowDate,
    updatedAt: nowDate
  }
];

const mockTheme: CompiledThemeModule = {
  Layout: defineComponent({
    name: "Layout",
    setup(_props, { slots }) {
      const ctx = inject(NEWSDIFY_UI_CONTEXT) as UiContext;
      return () =>
        h("div", { class: "layout" }, [
          h("header", ctx.site.name),
          h("main", slots.default?.())
        ]);
    }
  }),
  templates: {
    home: defineComponent({
      name: "HomeTemplate",
      setup() {
        const ctx = inject(NEWSDIFY_UI_CONTEXT) as UiContext;
        const items = ctx.kind === "term" || (ctx.kind === "content" && ctx.items) ? (ctx.items ?? []) : [];
        return () =>
          h("section", { "data-template": "home" }, [
            h("h1", ctx.site.name),
            h(
              "ul",
              items.map((item) => h("li", { key: item.id }, item.title))
            )
          ]);
      }
    }),
    article: defineComponent({
      name: "ArticleTemplate",
      setup() {
        const ctx = inject(NEWSDIFY_UI_CONTEXT) as UiContext;
        const data = ctx.kind === "content" ? ctx.data : null;
        return () =>
          h("article", { "data-template": "article" }, [
            h("h1", data?.title ?? "")
          ]);
      }
    }),
    page: defineComponent({
      name: "PageTemplate",
      setup() {
        const ctx = inject(NEWSDIFY_UI_CONTEXT) as UiContext;
        const data = ctx.kind === "content" ? ctx.data : null;
        return () =>
          h("article", { "data-template": "page" }, [
            h("h1", data?.title ?? "")
          ]);
      }
    }),
    category: defineComponent({
      name: "CategoryTemplate",
      setup() {
        const ctx = inject(NEWSDIFY_UI_CONTEXT) as UiContext;
        const term = ctx.kind === "term" ? ctx.data : null;
        return () =>
          h("section", { "data-template": "category" }, [
            h("h1", term?.name ?? "")
          ]);
      }
    }),
    index: defineComponent({
      name: "IndexTemplate",
      setup() {
        const ctx = inject(NEWSDIFY_UI_CONTEXT) as UiContext;
        const data = ctx.kind === "content" ? ctx.data : null;
        return () =>
          h("article", { "data-template": "index" }, [
            h("h1", data?.title ?? "")
          ]);
      }
    }),
    archive: defineComponent({
      name: "ArchiveTemplate",
      setup() {
        const ctx = inject(NEWSDIFY_UI_CONTEXT) as UiContext;
        const term = ctx.kind === "term" ? ctx.data : null;
        return () =>
          h("section", { "data-template": "archive" }, [
            h("h1", term?.name ?? "")
          ]);
      }
    }),
    "404": defineComponent({
      name: "NotFoundTemplate",
      setup() {
        return () => h("section", { "data-template": "404" }, [h("h1", "Not Found")]);
      }
    })
  }
};

describe("public pipeline E2E", () => {
  let server: http.Server;
  let baseUrl: string;

  before(async () => {
    const app = express();
    const urlPatternRegistry = createDefaultUrlPatternRegistry();
    urlPatternRegistry.register({
      kind: "content",
      type: "review",
      pattern: "/reviews/:slug"
    });
    urlPatternRegistry.register({
      kind: "term",
      taxonomy: "series",
      pattern: "/series/:slug"
    });

    const redirectMap = new Map<string, { to: string; statusCode: 301 | 302 }>([
      ["/old-post", { to: "/article/hello-world", statusCode: 301 }]
    ]);

    app.use(
      createResolveContextMiddleware({
        registry: urlPatternRegistry,
        site,
        listCategories: async () => terms.filter((t) => t.taxonomy === "category"),
        findRedirect: async (fromPath) => redirectMap.get(fromPath) ?? null,
        findContentByTypeAndSlug: async (type, slug) =>
          allContent.find((c) => c.type === type && c.slug === slug) ?? null,
        findTermByTaxonomyAndSlug: async (taxonomy, slug) =>
          terms.find((t) => t.taxonomy === taxonomy && t.slug === slug) ?? null,
        listPublishedContent: async () => ({
          items: articles.filter((a) => a.status === "published"),
          total: 1
        }),
        listPublishedContentByTerm: async () => ({
          items: articles.filter((a) => a.status === "published"),
          total: 1
        })
      })
    );

    app.use(createRedirectMiddleware());

    app.use(
      createPrivateRouteGuardMiddleware({
        authenticate: async (req) => {
          if (req.headers["x-test-auth"] === "admin") {
            return {
              userId: "u-1",
              email: "admin@example.com",
              displayName: "Admin",
              roles: ["admin"],
              sessionId: "s-1"
            };
          }
          return null;
        }
      })
    );

    app.use(
      createPluginPublicMiddlewareRunner(() => [
        {
          pluginId: "seo-tweaker",
          order: 10,
          handler: (req, _res, next) => {
            if (req.uiContext && req.path === "/article/hello-world") {
              req.uiContext.seo.title = "Plugin Modified Title";
            }
            next();
          }
        }
      ])
    );

    app.use(
      createResolveTemplateMiddleware({
        getThemeOptions: () => ({
          theme: mockTheme,
          themeId: "default"
        })
      })
    );

    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it("renders home (/) with 200 and articles", async () => {
    const res = await fetch(`${baseUrl}/`);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /data-template="home"/);
    assert.match(html, /Hello World/);
  });

  it("renders article (/article/hello-world) with plugin-modified <title>", async () => {
    const res = await fetch(`${baseUrl}/article/hello-world`);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /data-template="article"/);
    assert.match(html, /<h1>Hello World<\/h1>/);
    assert.match(html, /<title>Plugin Modified Title<\/title>/);
  });

  it("renders page (/about) with 200", async () => {
    const res = await fetch(`${baseUrl}/about`);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /data-template="page"/);
    assert.match(html, /About Us/);
  });

  it("renders category (/category/tech) and tag (/tag/vue) with 200", async () => {
    const catRes = await fetch(`${baseUrl}/category/tech`);
    assert.equal(catRes.status, 200);
    const catHtml = await catRes.text();
    assert.match(catHtml, /data-template="category"/);
    assert.match(catHtml, /Tech/);

    const tagRes = await fetch(`${baseUrl}/tag/vue`);
    assert.equal(tagRes.status, 200);
    const tagHtml = await tagRes.text();
    assert.match(tagHtml, /data-template="archive"/);
    assert.match(tagHtml, /Vue/);
  });

  it("renders custom content type (/reviews/widget-x) and custom taxonomy (/series/deep-dives)", async () => {
    const revRes = await fetch(`${baseUrl}/reviews/widget-x`);
    assert.equal(revRes.status, 200);
    const revHtml = await revRes.text();
    assert.match(revHtml, /data-template="index"/);
    assert.match(revHtml, /Widget X Review/);

    const seriesRes = await fetch(`${baseUrl}/series/deep-dives`);
    assert.equal(seriesRes.status, 200);
    const seriesHtml = await seriesRes.text();
    assert.match(seriesHtml, /data-template="archive"/);
    assert.match(seriesHtml, /Deep Dives/);
  });

  it("handles DB redirect (/old-post) and canonical trailing-slash redirect (/article/hello-world/)", async () => {
    const dbRedir = await fetch(`${baseUrl}/old-post`, { redirect: "manual" });
    assert.equal(dbRedir.status, 301);
    assert.equal(dbRedir.headers.get("location"), "/article/hello-world");

    const slashRedir = await fetch(`${baseUrl}/article/hello-world/`, { redirect: "manual" });
    assert.equal(slashRedir.status, 301);
    assert.equal(slashRedir.headers.get("location"), "/article/hello-world");
  });

  it("guards draft preview: 404 when unauthenticated, 200 with no-store when authenticated", async () => {
    const unauth = await fetch(`${baseUrl}/article/secret-draft`);
    assert.equal(unauth.status, 404);
    const unauthHtml = await unauth.text();
    assert.match(unauthHtml, /data-template="404"/);

    const auth = await fetch(`${baseUrl}/article/secret-draft`, {
      headers: { "x-test-auth": "admin" }
    });
    assert.equal(auth.status, 200);
    assert.equal(auth.headers.get("cache-control"), "private, no-store");
    const authHtml = await auth.text();
    assert.match(authHtml, /Secret Draft/);
  });

  it("returns 404 HTML for unknown routes", async () => {
    const res = await fetch(`${baseUrl}/does-not-exist`);
    assert.equal(res.status, 404);
    const html = await res.text();
    assert.match(html, /data-template="404"/);
  });
});
