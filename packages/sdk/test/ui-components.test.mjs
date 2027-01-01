import test from "node:test";
import assert from "node:assert/strict";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import {
  NLink,
  NImage,
  NRichContent,
  NArticleList,
  NCategoryList,
  NPagination,
  NDate,
  NBreadcrumb,
  NEWSDIFY_UI_COMPONENTS,
  NEWSDIFY_PAGE_CONTEXT,
  sanitizeUrl
} from "../dist/ui/index.js";

test("exports all 8 N-prefixed components and symbols", () => {
  const names = Object.keys(NEWSDIFY_UI_COMPONENTS);
  assert.deepEqual(names.sort(), [
    "NArticleList",
    "NBreadcrumb",
    "NCategoryList",
    "NDate",
    "NImage",
    "NLink",
    "NPagination",
    "NRichContent"
  ]);
  for (const name of names) {
    assert.match(name, /^N[A-Z][A-Za-z0-9]*$/);
  }
  assert.equal(typeof NEWSDIFY_PAGE_CONTEXT, "symbol");
});

test("sanitizeUrl blocks javascript:, data:, and vbscript: URLs", () => {
  assert.equal(sanitizeUrl("javascript:alert(1)"), "#");
  assert.equal(sanitizeUrl("JAVASCRIPT:alert(1)"), "#");
  assert.equal(sanitizeUrl("   javascript:alert(1)"), "#");
  assert.equal(sanitizeUrl("\t\njava\tscript:alert(1)"), "#");
  assert.equal(sanitizeUrl("data:text/html,<script>alert(1)</script>"), "#");
  assert.equal(sanitizeUrl("  DATA:text/html,hi"), "#");
  assert.equal(sanitizeUrl("vbscript:msgbox(1)"), "#");
  assert.equal(sanitizeUrl(""), "#");
  assert.equal(sanitizeUrl("   "), "#");
  assert.equal(sanitizeUrl("/article/hello"), "/article/hello");
  assert.equal(sanitizeUrl("https://example.com/news"), "https://example.com/news");
});

test("NLink renders internal, external, and blocked unsafe links", async () => {
  const internalApp = createSSRApp(() => h(NLink, { to: "/article/hello" }, () => "Hello"));
  const internalHtml = await renderToString(internalApp);
  assert.match(internalHtml, /href="\/article\/hello"/);
  assert.doesNotMatch(internalHtml, /target="_blank"/);

  const externalApp = createSSRApp(() =>
    h(NLink, { to: "https://example.com", external: true }, () => "Example")
  );
  const externalHtml = await renderToString(externalApp);
  assert.match(externalHtml, /href="https:\/\/example\.com"/);
  assert.match(externalHtml, /target="_blank"/);
  assert.match(externalHtml, /rel="noopener noreferrer"/);

  const xssApp = createSSRApp(() =>
    h(NLink, { to: "  JavaScript:alert(1)" }, () => "Bad")
  );
  const xssHtml = await renderToString(xssApp);
  assert.match(xssHtml, /href="#"/);
  assert.doesNotMatch(xssHtml, /javascript:/i);
});

test("NImage renders from media object or src props with lazy loading", async () => {
  const mediaApp = createSSRApp(() =>
    h(NImage, {
      media: { url: "/uploads/cover.jpg", alt: "Cover", width: 800, height: 450 }
    })
  );
  const mediaHtml = await renderToString(mediaApp);
  assert.match(mediaHtml, /src="\/uploads\/cover\.jpg"/);
  assert.match(mediaHtml, /alt="Cover"/);
  assert.match(mediaHtml, /width="800"/);
  assert.match(mediaHtml, /height="450"/);
  assert.match(mediaHtml, /loading="lazy"/);

  const srcApp = createSSRApp(() =>
    h(NImage, { src: "/uploads/pic.png", alt: "Pic", loading: "eager" })
  );
  const srcHtml = await renderToString(srcApp);
  assert.match(srcHtml, /src="\/uploads\/pic\.png"/);
  assert.match(srcHtml, /alt="Pic"/);
  assert.match(srcHtml, /loading="eager"/);
});

test("NRichContent renders HTML in semantic wrapper", async () => {
  const app = createSSRApp(() => h(NRichContent, { html: "<p>Hello <strong>world</strong></p>" }));
  const html = await renderToString(app);
  assert.match(html, /class="n-rich-content"/);
  assert.match(html, /<p>Hello <strong>world<\/strong><\/p>/);
});

test("NArticleList renders default card list and supports scoped slot", async () => {
  const articles = [
    {
      id: "1",
      title: "First Post",
      slug: "first-post",
      excerpt: "An excerpt",
      publishedAt: "2026-12-26T10:00:00.000Z"
    }
  ];

  const defaultApp = createSSRApp(() => h(NArticleList, { articles }));
  const defaultHtml = await renderToString(defaultApp);
  assert.match(defaultHtml, /href="\/article\/first-post"/);
  assert.match(defaultHtml, /First Post/);
  assert.match(defaultHtml, /An excerpt/);
  assert.match(defaultHtml, /<time /);

  const slotApp = createSSRApp(() =>
    h(NArticleList, { articles }, {
      item: ({ article }) => h("span", { class: "custom" }, `Custom: ${article.title}`)
    })
  );
  const slotHtml = await renderToString(slotApp);
  assert.match(slotHtml, /<span class="custom">Custom: First Post<\/span>/);
});

test("NCategoryList renders category links to /category/<slug>", async () => {
  const app = createSSRApp(() =>
    h(NCategoryList, {
      categories: [
        { name: "Tech", slug: "tech" },
        { name: "World", slug: "world" }
      ]
    })
  );
  const html = await renderToString(app);
  assert.match(html, /href="\/category\/tech"[^>]*>(?:<!--\[-->)?Tech(?:<!--\]-->)?<\/a>/);
  assert.match(html, /href="\/category\/world"[^>]*>(?:<!--\[-->)?World(?:<!--\]-->)?<\/a>/);
});

test("NCategoryList filters by parent (top-level vs child) and hasArticle", async () => {
  const categories = [
    { id: "c1", name: "Tech", slug: "tech", parentId: null, articleCount: 3 },
    { id: "c2", name: "AI", slug: "ai", parentId: "c1", articleCount: 2 },
    { id: "c3", name: "Empty Child", slug: "empty-child", parentId: "c1", articleCount: 0 },
    { id: "c4", name: "Empty Top", slug: "empty-top", parentId: null, articleCount: 0 }
  ];

  // Top-level only (parent="" or 0), hasArticle defaults to true
  const topHtml = await renderToString(
    createSSRApp(() => h(NCategoryList, { categories, parent: "" }))
  );
  assert.match(topHtml, /\/category\/tech/);
  assert.doesNotMatch(topHtml, /\/category\/ai/);
  assert.doesNotMatch(topHtml, /\/category\/empty-top/);

  // Top-level with parent=0 and hasArticle=false includes empty top-level
  const topAllHtml = await renderToString(
    createSSRApp(() => h(NCategoryList, { categories, parent: 0, hasArticle: false }))
  );
  assert.match(topAllHtml, /\/category\/tech/);
  assert.match(topAllHtml, /\/category\/empty-top/);
  assert.doesNotMatch(topAllHtml, /\/category\/ai/);

  // Children of parent by ID or slug
  const childByIdHtml = await renderToString(
    createSSRApp(() => h(NCategoryList, { categories, parent: "c1" }))
  );
  assert.match(childByIdHtml, /\/category\/ai/);
  assert.doesNotMatch(childByIdHtml, /\/category\/empty-child/);
  assert.doesNotMatch(childByIdHtml, /\/category\/tech/);

  const childBySlugAllHtml = await renderToString(
    createSSRApp(() => h(NCategoryList, { categories, parent: "tech", hasArticle: false }))
  );
  assert.match(childBySlugAllHtml, /\/category\/ai/);
  assert.match(childBySlugAllHtml, /\/category\/empty-child/);
});

test("NPagination renders ?page=N links and hides when totalPages <= 1", async () => {
  const hiddenApp = createSSRApp(() =>
    h(NPagination, { page: 1, totalPages: 1, basePath: "/" })
  );
  const hiddenHtml = await renderToString(hiddenApp);
  assert.doesNotMatch(hiddenHtml, /<nav/);

  const app = createSSRApp(() =>
    h(NPagination, { page: 2, totalPages: 3, basePath: "/category/tech" })
  );
  const html = await renderToString(app);
  assert.match(html, /aria-label="Pagination"/);
  assert.match(html, /href="\/category\/tech\?page=1"/);
  assert.match(html, /href="\/category\/tech\?page=3"/);
  assert.match(html, /aria-current="page"[^>]*>2<\/span>/);
});

test("NDate renders semantic time element with datetime attribute", async () => {
  const app = createSSRApp(() =>
    h(NDate, { date: "2026-12-26T00:00:00.000Z", format: "long" })
  );
  const html = await renderToString(app);
  assert.match(html, /<time datetime="2026-12-26T00:00:00\.000Z"/);
  assert.match(html, /December 26, 2026/);
});

test("NBreadcrumb renders accessible nav with aria-current on last item", async () => {
  const app = createSSRApp(() =>
    h(NBreadcrumb, {
      items: [
        { label: "Home", to: "/" },
        { label: "Tech", to: "/category/tech" },
        { label: "Article" }
      ]
    })
  );
  const html = await renderToString(app);
  assert.match(html, /<nav aria-label="Breadcrumb"/);
  assert.match(html, /href="\/"[^>]*>(?:<!--\[-->)?Home(?:<!--\]-->)?<\/a>/);
  assert.match(html, /href="\/category\/tech"[^>]*>(?:<!--\[-->)?Tech(?:<!--\]-->)?<\/a>/);
  assert.match(html, /aria-current="page"[^>]*>Article<\/span>/);
});
