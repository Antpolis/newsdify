import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Request, Response } from "express";
import { defineComponent, h } from "vue";
import type {
  ContentContext,
  HeadTag,
  NotFoundContext,
  UiContext,
  UiSeoMeta
} from "../src/interfaces/ui-context.js";
import { createResolveContextMiddleware } from "../src/theme/middleware/resolve-context.middleware.js";
import { createResolveTemplateMiddleware } from "../src/theme/middleware/resolve-template.middleware.js";
import { resolveTemplate, type CompiledThemeModule } from "../src/theme/ssr.js";

function makeHomeContext(overrides?: Partial<ContentContext>): ContentContext {
  return {
    kind: "content",
    type: "home",
    statusCode: 200,
    requestUrl: "/",
    canonicalUrl: "/",
    site: { name: "Test Site", description: "Test description" },
    seo: { title: "Home Title", description: "Home desc", canonicalUrl: "/", ogType: "website" },
    categories: [],
    data: null,
    items: [],
    pagination: { page: 1, perPage: 10, total: 0, totalPages: 0 },
    ...overrides
  };
}

function makeNotFoundContext(): NotFoundContext {
  return {
    kind: "not_found",
    statusCode: 404,
    requestUrl: "/missing",
    canonicalUrl: "/missing",
    site: { name: "Test Site", description: "Test description" },
    seo: { title: "Not Found | Test Site" },
    categories: [],
    data: null
  };
}

const simpleTheme: CompiledThemeModule = {
  templates: {
    index: defineComponent({
      name: "IndexTemplate",
      render() {
        return h("main", "Hello");
      }
    })
  }
};

const throwingTheme: CompiledThemeModule = {
  templates: {
    index: defineComponent({
      name: "ThrowingTemplate",
      render() {
        throw new Error("boom");
      }
    })
  }
};

describe("public.context.resolved filter hook", () => {
  it("runs applyFilters on resolved UiContext before calling next()", async () => {
    const calls: string[] = [];
    const middleware = createResolveContextMiddleware({
      site: { name: "Test Site", description: "Desc" },
      findContentByTypeAndSlug: async () => null,
      listPublishedContent: async () => ({ items: [], total: 0 }),
      findTermByTaxonomyAndSlug: async () => null,
      listPublishedContentByTerm: async () => ({ items: [], total: 0 }),
      applyFilters: async <T>(hook: string, value: T): Promise<T> => {
        calls.push(hook);
        if (hook === "public.context.resolved") {
          const ctx = value as UiContext;
          return {
            ...ctx,
            seo: { ...ctx.seo, title: "Filtered Title" }
          } as T;
        }
        return value;
      }
    });

    const req = { path: "/", query: {} } as unknown as Request;
    const res = {} as unknown as Response;
    let nextErr: unknown;
    await middleware(req, res, (err?: unknown) => {
      nextErr = err;
    });

    assert.equal(nextErr, undefined);
    assert.deepEqual(calls, ["public.context.resolved"]);
    assert.equal(req.uiContext?.seo.title, "Filtered Title");
  });

  it("degrades safely when public.context.resolved throws", async () => {
    const middleware = createResolveContextMiddleware({
      site: { name: "Test Site", description: "Desc" },
      findContentByTypeAndSlug: async () => null,
      listPublishedContent: async () => ({ items: [], total: 0 }),
      findTermByTaxonomyAndSlug: async () => null,
      listPublishedContentByTerm: async () => ({ items: [], total: 0 }),
      applyFilters: async () => {
        throw new Error("filter crash");
      }
    });

    const req = { path: "/", query: {} } as unknown as Request;
    const res = {} as unknown as Response;
    let nextErr: unknown;
    await middleware(req, res, (err?: unknown) => {
      nextErr = err;
    });

    assert.equal(nextErr, undefined);
    assert.equal(req.uiContext?.kind, "content");
    assert.equal(req.uiContext?.seo.title, "Test Site");
  });
});

describe("SSR filter hooks in resolveTemplate", () => {
  it("preserves default output when no applyFilters is provided", async () => {
    const result = await resolveTemplate(makeHomeContext(), {
      theme: simpleTheme,
      themeId: "test-theme"
    });
    assert.equal(result.statusCode, 200);
    assert.match(result.html, /<html lang="en">/);
    assert.doesNotMatch(result.html, /name="robots"/);
    assert.match(result.html, /<script type="application\/ld\+json">/);
  });

  it("applies public.seo.meta including escaped robots meta tag", async () => {
    const result = await resolveTemplate(makeHomeContext(), {
      theme: simpleTheme,
      themeId: "test-theme",
      applyFilters: async <T>(hook: string, value: T): Promise<T> => {
        if (hook === "public.seo.meta") {
          const payload = value as { seo: UiSeoMeta; ctx: UiContext };
          return {
            ...payload,
            seo: {
              ...payload.seo,
              title: "SEO Title",
              description: "SEO Desc",
              robots: 'noindex, "nofollow"'
            }
          } as T;
        }
        return value;
      }
    });
    assert.match(result.html, /<title>SEO Title<\/title>/);
    assert.match(result.html, /<meta name="description" content="SEO Desc">/);
    assert.match(result.html, /<meta name="robots" content="noindex, &quot;nofollow&quot;">/);
  });

  it("applies public.json_ld and escapes < as \\u003c", async () => {
    const result = await resolveTemplate(makeHomeContext(), {
      theme: simpleTheme,
      themeId: "test-theme",
      applyFilters: async <T>(hook: string, value: T): Promise<T> => {
        if (hook === "public.json_ld") {
          const payload = value as {
            jsonLd: Record<string, unknown> | Record<string, unknown>[] | null;
            ctx: UiContext;
          };
          return {
            ...payload,
            jsonLd: [
              { "@context": "https://schema.org", "@type": "WebSite", name: "</script>Evil" }
            ]
          } as T;
        }
        return value;
      }
    });
    assert.match(result.html, /<script type="application\/ld\+json">\[.*"name":"\\u003c\/script>Evil".*\]<\/script>/);
  });

  it("omits JSON-LD script when public.json_ld returns null", async () => {
    const result = await resolveTemplate(makeHomeContext(), {
      theme: simpleTheme,
      themeId: "test-theme",
      applyFilters: async <T>(hook: string, value: T): Promise<T> => {
        if (hook === "public.json_ld") {
          const payload = value as { jsonLd: unknown; ctx: UiContext };
          return { ...payload, jsonLd: null } as T;
        }
        return value;
      }
    });
    assert.doesNotMatch(result.html, /application\/ld\+json/);
  });

  it("applies public.head.tags across all four headCollector positions", async () => {
    const result = await resolveTemplate(makeHomeContext(), {
      theme: simpleTheme,
      themeId: "test-theme",
      applyFilters: async <T>(hook: string, value: T): Promise<T> => {
        if (hook === "public.head.tags") {
          const payload = value as { tags: HeadTag[]; ctx: UiContext };
          return {
            ...payload,
            tags: [
              { position: "beforeHead", html: "<!-- before-head -->" },
              { position: "afterHead", html: '<link rel="alternate" hreflang="fr" href="/fr/">' },
              { position: "beforeBody", html: "<!-- before-body -->" },
              { position: "afterBody", html: "<!-- after-body -->" }
            ]
          } as T;
        }
        return value;
      }
    });
    assert.match(result.html, /<!-- before-head -->/);
    assert.match(result.html, /<link rel="alternate" hreflang="fr" href="\/fr\/">/);
    assert.match(result.html, /<!-- before-body -->/);
    assert.match(result.html, /<!-- after-body -->/);
  });

  it("applies public.html.lang and escapes it in normal, 404, and 500 HTML", async () => {
    const applyLang = async <T>(hook: string, value: T): Promise<T> => {
      if (hook === "public.html.lang") {
        const payload = value as { lang: string; ctx: UiContext };
        return { ...payload, lang: '  fr"  ' } as T;
      }
      return value;
    };

    const okResult = await resolveTemplate(makeHomeContext(), {
      theme: simpleTheme,
      themeId: "test-theme",
      applyFilters: applyLang
    });
    assert.match(okResult.html, /<html lang="fr&quot;">/);

    const notFoundResult = await resolveTemplate(makeNotFoundContext(), {
      theme: { templates: {} },
      themeId: "test-theme",
      applyFilters: applyLang
    });
    assert.equal(notFoundResult.statusCode, 404);
    assert.match(notFoundResult.html, /<html lang="fr&quot;">/);

    const errResult = await resolveTemplate(makeHomeContext(), {
      theme: throwingTheme,
      themeId: "test-theme",
      applyFilters: applyLang
    });
    assert.equal(errResult.statusCode, 500);
    assert.match(errResult.html, /<html lang="fr&quot;">/);
  });

  it("falls back to lang=\"en\" for non-string or empty public.html.lang return values", async () => {
    const result = await resolveTemplate(makeHomeContext(), {
      theme: simpleTheme,
      themeId: "test-theme",
      applyFilters: async <T>(hook: string, value: T): Promise<T> => {
        if (hook === "public.html.lang") {
          return { lang: "   ", ctx: (value as { ctx: UiContext }).ctx } as T;
        }
        return value;
      }
    });
    assert.match(result.html, /<html lang="en">/);
  });

  it("degrades safely when SSR filters throw", async () => {
    const result = await resolveTemplate(makeHomeContext(), {
      theme: simpleTheme,
      themeId: "test-theme",
      applyFilters: async () => {
        throw new Error("ssr filter crash");
      }
    });
    assert.equal(result.statusCode, 200);
    assert.match(result.html, /<html lang="en">/);
    assert.match(result.html, /<title>Home Title<\/title>/);
  });

  it("passes applyFilters from resolveTemplateMiddleware to resolveTemplate", async () => {
    let sentStatus = 0;
    let sentHtml = "";
    const middleware = createResolveTemplateMiddleware({
      getThemeOptions: () => ({
        theme: simpleTheme,
        themeId: "test-theme"
      }),
      applyFilters: async <T>(hook: string, value: T): Promise<T> => {
        if (hook === "public.html.lang") {
          return { ...(value as { lang: string; ctx: UiContext }), lang: "de" } as T;
        }
        return value;
      }
    });

    const req = { uiContext: makeHomeContext() } as unknown as Request;
    const res = {
      setHeader: () => res,
      status: (code: number) => {
        sentStatus = code;
        return res;
      },
      send: (body: string) => {
        sentHtml = body;
        return res;
      }
    } as unknown as Response;

    await middleware(req, res, () => {});
    assert.equal(sentStatus, 200);
    assert.match(sentHtml, /<html lang="de">/);
  });
});
