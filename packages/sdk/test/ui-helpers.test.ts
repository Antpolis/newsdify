import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createSSRApp, defineComponent, h } from "vue";
import { renderToString } from "vue/server-renderer";
import {
  BuildBreadcrumbs,
  BuildPaginationLinks,
  BuildSeoMeta,
  GetCoverMedia,
  GetPrimaryTerm,
  IsContentContext,
  IsNotFoundContext,
  IsTermContext,
  UseSeoMeta,
  UseUiContext
} from "../src/ui/helpers.ts";
import {
  NEWSDIFY_HEAD_COLLECTOR,
  NEWSDIFY_UI_CONTEXT,
  type ContentContext,
  type ContentDto,
  type HeadCollector,
  type HeadTagPosition,
  type MediaDto,
  type NotFoundContext,
  type TermContext,
  type TermDto,
  type UiContext
} from "../src/ui/types.ts";

const sampleMedia: MediaDto = {
  id: "media-1",
  path: "uploads/cover.jpg",
  url: "/uploads/cover.jpg",
  mimeType: "image/jpeg",
  sizeBytes: 1234,
  width: 1200,
  height: 630,
  alt: "Cover image",
  createdAt: "2026-01-01T00:00:00.000Z",
  termIds: []
};

const sampleCategory: TermDto = {
  id: "term-1",
  taxonomy: "category",
  slug: "tech",
  name: "Tech",
  description: "Tech news",
  parentId: null,
  coverMediaId: "media-1",
  cover: sampleMedia,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-01-01T00:00:00.000Z")
};

const sampleArticle: ContentDto = {
  id: "content-1",
  type: "article",
  slug: "hello-world",
  title: "Hello World",
  excerpt: "An intro article",
  body: "<p>Hello</p>",
  bodyText: "Hello",
  status: "published",
  authorId: null,
  coverMediaId: "media-1",
  publishedAt: "2026-01-02T00:00:00.000Z",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-02T00:00:00.000Z",
  terms: [
    { ...sampleCategory, isPrimary: false },
    { ...sampleCategory, id: "term-2", slug: "ai", name: "AI", isPrimary: true },
    { ...sampleCategory, id: "term-3", taxonomy: "tag", slug: "news", name: "News", isPrimary: true }
  ],
  media: [{ ...sampleMedia, role: "cover", position: 0 }]
};

const contentCtx: ContentContext = {
  kind: "content",
  type: "article",
  statusCode: 200,
  requestUrl: "/article/hello-world",
  canonicalUrl: "https://example.com/article/hello-world",
  site: { name: "Test Site" },
  seo: { title: "Hello World", description: "Base description" },
  categories: [sampleCategory],
  data: sampleArticle
};

const termCtx: TermContext = {
  kind: "term",
  taxonomy: "category",
  statusCode: 200,
  requestUrl: "/category/tech",
  canonicalUrl: "https://example.com/category/tech",
  site: { name: "Test Site" },
  seo: { title: "Tech" },
  categories: [sampleCategory],
  data: sampleCategory,
  items: [sampleArticle],
  pagination: { page: 1, perPage: 10, total: 1, totalPages: 1 }
};

const notFoundCtx: NotFoundContext = {
  kind: "not_found",
  statusCode: 404,
  requestUrl: "/missing",
  canonicalUrl: "https://example.com/missing",
  site: { name: "Test Site" },
  seo: { title: "Not Found" },
  categories: [],
  data: null
};

describe("SDK UI helpers", () => {
  it("guards UiContext kinds correctly", () => {
    assert.equal(IsContentContext(contentCtx), true);
    assert.equal(IsContentContext(termCtx), false);
    assert.equal(IsContentContext(null), false);

    assert.equal(IsTermContext(termCtx), true);
    assert.equal(IsTermContext(contentCtx), false);

    assert.equal(IsNotFoundContext(notFoundCtx), true);
    assert.equal(IsNotFoundContext(contentCtx), false);
  });

  it("UseUiContext injects context inside Vue render", async () => {
    let captured: UiContext | null = null;
    const Comp = defineComponent({
      setup() {
        captured = UseUiContext();
        return () => h("div", captured?.kind);
      }
    });
    const app = createSSRApp(Comp);
    app.provide(NEWSDIFY_UI_CONTEXT, contentCtx);
    const html = await renderToString(app);
    assert.equal(html, "<div>content</div>");
    assert.equal(captured, contentCtx);
  });

  it("BuildSeoMeta merges base seo with overrides and defaults canonicalUrl", () => {
    const meta = BuildSeoMeta(contentCtx, { description: "Override", ogType: "article" });
    assert.equal(meta.title, "Hello World");
    assert.equal(meta.description, "Override");
    assert.equal(meta.ogType, "article");
    assert.equal(meta.canonicalUrl, "https://example.com/article/hello-world");
  });

  it("UseSeoMeta pushes meta and canonical tags into head collector", async () => {
    const buckets: Record<HeadTagPosition, string[]> = {
      beforeHead: [],
      afterHead: [],
      beforeBody: [],
      afterBody: []
    };
    const collector: HeadCollector = {
      push(pos, html) {
        buckets[pos].push(...html);
      },
      get(pos) {
        return buckets[pos];
      }
    };

    const Comp = defineComponent({
      setup() {
        UseSeoMeta({ ogTitle: 'Hello "World"' });
        return () => h("div", "ok");
      }
    });
    const app = createSSRApp(Comp);
    app.provide(NEWSDIFY_UI_CONTEXT, contentCtx);
    app.provide(NEWSDIFY_HEAD_COLLECTOR, collector);
    await renderToString(app);

    assert.ok(buckets.afterHead.some((t) => t.includes('name="description"')));
    assert.ok(buckets.afterHead.some((t) => t.includes('content="Hello &quot;World&quot;"')));
    assert.ok(buckets.afterHead.some((t) => t.includes('rel="canonical"')));
  });

  it("BuildBreadcrumbs handles content, home, term, and not_found", () => {
    assert.deepEqual(BuildBreadcrumbs(contentCtx, { homeLabel: "Start" }), [
      { label: "Start", to: "/" },
      { label: "AI", to: "/category/ai" },
      { label: "Hello World" }
    ]);
    assert.deepEqual(BuildBreadcrumbs(termCtx), [
      { label: "Home", to: "/" },
      { label: "Tech" }
    ]);
    assert.deepEqual(BuildBreadcrumbs(notFoundCtx), [
      { label: "Home", to: "/" },
      { label: "Not Found" }
    ]);
    assert.deepEqual(BuildBreadcrumbs({ ...contentCtx, type: "home", data: null }), [
      { label: "Home" }
    ]);
  });

  it("BuildPaginationLinks omits ?page=1 for page 1", () => {
    const result = BuildPaginationLinks(
      { page: 2, perPage: 10, total: 30, totalPages: 3 },
      "/category/tech"
    );
    assert.equal(result.prevUrl, "/category/tech");
    assert.equal(result.nextUrl, "/category/tech?page=3");
    assert.deepEqual(result.pages, [
      { page: 1, url: "/category/tech", isCurrent: false },
      { page: 2, url: "/category/tech?page=2", isCurrent: true },
      { page: 3, url: "/category/tech?page=3", isCurrent: false }
    ]);
  });

  it("GetCoverMedia resolves cover from ContentDto and TermDto", () => {
    assert.equal(GetCoverMedia(sampleArticle)?.id, "media-1");
    assert.equal(GetCoverMedia(sampleCategory)?.id, "media-1");
    assert.equal(GetCoverMedia(null), null);
  });

  it("GetPrimaryTerm resolves primary term with optional taxonomy", () => {
    assert.equal(GetPrimaryTerm(sampleArticle, "category")?.slug, "ai");
    assert.equal(GetPrimaryTerm(sampleArticle, "tag")?.slug, "news");
    assert.equal(GetPrimaryTerm(sampleArticle, "missing"), null);
    assert.equal(GetPrimaryTerm(null), null);
  });
});
