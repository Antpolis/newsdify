import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defineComponent, h } from "vue";
import { resolveTemplate, type CompiledThemeModule } from "../src/theme/ssr.ts";
import { createDefaultUrlPatternRegistry } from "../src/theme/url-pattern-registry.ts";
import { createResolveContextMiddleware } from "../src/theme/middleware/resolve-context.middleware.ts";
import type { ContentContext, TermContext } from "../src/interfaces/ui-context.ts";
import type { ContentDto } from "../src/dto/content.dto.ts";
import type { TermDto } from "../src/dto/term.dto.ts";

const stubTemplate = defineComponent({
  render() {
    return h("main", "ok");
  }
});

const stubTheme: CompiledThemeModule = {
  templates: {
    home: stubTemplate,
    article: stubTemplate,
    category: stubTemplate,
    search: stubTemplate,
    index: stubTemplate
  }
};

function makeArticle(overrides: Partial<ContentDto> = {}): ContentDto {
  return {
    id: "art-1",
    type: "article",
    title: "Hello World",
    slug: "hello-world",
    excerpt: "Short excerpt",
    body: "<p>Body</p>",
    status: "published",
    ...overrides
  } as ContentDto;
}

function makeTerm(overrides: Partial<TermDto> = {}): TermDto {
  return {
    id: "term-1",
    taxonomy: "category",
    name: "News",
    slug: "news",
    description: "Latest news",
    ...overrides
  } as TermDto;
}

describe("SEO canonical link and JSON-LD in resolveTemplate", () => {
  it("emits canonical link and WebSite JSON-LD for home", async () => {
    const ctx: ContentContext = {
      kind: "content",
      type: "home",
      statusCode: 200,
      requestUrl: "/",
      canonicalUrl: "https://example.com/",
      site: { name: "Example Site", description: "Example description" },
      seo: {
        title: "Example Site",
        canonicalUrl: "https://example.com/",
        ogType: "website"
      },
      categories: [],
      data: null,
      items: []
    };

    const result = await resolveTemplate(ctx, { theme: stubTheme, themeId: "default" });
    assert.equal(result.statusCode, 200);
    assert.match(result.html, /<link rel="canonical" href="https:\/\/example\.com\/">/);
    assert.match(result.html, /<script type="application\/ld\+json">/);
    assert.match(result.html, /"@type":"WebSite"/);
    assert.match(result.html, /"name":"Example Site"/);
  });

  it("emits canonical link and Article JSON-LD with </script> escaping", async () => {
    const ctx: ContentContext = {
      kind: "content",
      type: "article",
      statusCode: 200,
      requestUrl: "/article/hello-world",
      canonicalUrl: "https://example.com/article/hello-world",
      site: { name: "Example Site" },
      seo: {
        title: "Hello",
        canonicalUrl: "https://example.com/article/hello-world",
        ogType: "article"
      },
      categories: [],
      data: makeArticle({ title: "Attack </script><script>alert(1)</script>" })
    };

    const result = await resolveTemplate(ctx, { theme: stubTheme, themeId: "default" });
    assert.equal(result.statusCode, 200);
    assert.match(
      result.html,
      /<link rel="canonical" href="https:\/\/example\.com\/article\/hello-world">/
    );
    assert.match(result.html, /"@type":"Article"/);
    assert.ok(!result.html.includes("</script><script>"));
    assert.ok(result.html.includes("\\u003c/script>"));
  });

  it("emits CollectionPage JSON-LD for term archive", async () => {
    const ctx: TermContext = {
      kind: "term",
      taxonomy: "category",
      statusCode: 200,
      requestUrl: "/category/news",
      canonicalUrl: "https://example.com/category/news",
      site: { name: "Example Site" },
      seo: {
        title: "News",
        canonicalUrl: "https://example.com/category/news",
        ogType: "website"
      },
      categories: [],
      data: makeTerm(),
      items: [],
      pagination: { page: 1, perPage: 10, total: 0, totalPages: 0 }
    };

    const result = await resolveTemplate(ctx, { theme: stubTheme, themeId: "default" });
    assert.equal(result.statusCode, 200);
    assert.match(
      result.html,
      /<link rel="canonical" href="https:\/\/example\.com\/category\/news">/
    );
    assert.match(result.html, /"@type":"CollectionPage"/);
    assert.match(result.html, /"name":"News"/);
  });
});

describe("public /search route", () => {
  it("matches /search before the /:slug page fallback", () => {
    const registry = createDefaultUrlPatternRegistry();
    assert.deepEqual(registry.match("/search"), {
      kind: "content",
      type: "search",
      pattern: "/search",
      params: {}
    });
  });

  it("resolves /search?q=news using searchPublishedContent", async () => {
    let calledWith: { query: string; page: number; perPage: number } | undefined;
    const middleware = createResolveContextMiddleware({
      site: { name: "Example Site" },
      findContentByTypeAndSlug: async () => null,
      listPublishedContent: async () => ({ items: [], total: 0 }),
      findTermByTaxonomyAndSlug: async () => null,
      listPublishedContentByTerm: async () => ({ items: [], total: 0 }),
      searchPublishedContent: async (opts) => {
        calledWith = opts;
        return { items: [makeArticle()], total: 1 };
      }
    });

    const req = {
      path: "/search",
      originalUrl: "/search?q=news",
      query: { q: "  news  " }
    } as unknown as Parameters<typeof middleware>[0];
    let nextErr: unknown = "not-called";
    const next = (err?: unknown) => {
      nextErr = err;
    };

    await middleware(req, {} as Parameters<typeof middleware>[1], next);

    assert.equal(nextErr, undefined);
    assert.deepEqual(calledWith, {
      query: "news",
      page: 1,
      perPage: 10
    });
    assert.equal(req.uiContext?.kind, "content");
    if (req.uiContext?.kind === "content") {
      assert.equal(req.uiContext.type, "search");
      assert.equal(req.uiContext.statusCode, 200);
      assert.equal(req.uiContext.items?.length, 1);
    }
  });

  it("returns empty 200 results without querying when q is empty", async () => {
    let called = false;
    const middleware = createResolveContextMiddleware({
      site: { name: "Example Site" },
      findContentByTypeAndSlug: async () => null,
      listPublishedContent: async () => ({ items: [], total: 0 }),
      findTermByTaxonomyAndSlug: async () => null,
      listPublishedContentByTerm: async () => ({ items: [], total: 0 }),
      searchPublishedContent: async () => {
        called = true;
        return { items: [], total: 0 };
      }
    });

    const req = {
      path: "/search",
      originalUrl: "/search?q=   ",
      query: { q: "   " }
    } as unknown as Parameters<typeof middleware>[0];
    let nextErr: unknown = "not-called";
    const next = (err?: unknown) => {
      nextErr = err;
    };

    await middleware(req, {} as Parameters<typeof middleware>[1], next);

    assert.equal(nextErr, undefined);
    assert.equal(called, false);
    assert.equal(req.uiContext?.kind, "content");
    if (req.uiContext?.kind === "content") {
      assert.equal(req.uiContext.type, "search");
      assert.equal(req.uiContext.statusCode, 200);
      assert.deepEqual(req.uiContext.items, []);
      assert.equal(req.uiContext.pagination?.total, 0);
    }
  });
});
