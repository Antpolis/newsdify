import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Request, Response } from "express";
import type { ContentDto } from "../src/dto/content.dto.ts";
import type { TermDto } from "../src/dto/term.dto.ts";
import type { UiContext, UiSiteInfo } from "../src/interfaces/ui-context.ts";
import {
  createDefaultUrlPatternRegistry,
  UrlPatternRegistry
} from "../src/theme/url-pattern-registry.ts";
import {
  createResolveContextMiddleware,
  type ResolveContextMiddlewareDeps
} from "../src/theme/middleware/resolve-context.middleware.ts";

const sampleSite: UiSiteInfo = {
  name: "Test News",
  domain: "news.example.com",
  description: "Daily news"
};

const nowIso = "2026-01-01T00:00:00.000Z";
const nowDate = new Date(nowIso);

function makeContent(overrides: Partial<ContentDto> = {}): ContentDto {
  return {
    id: "c-1",
    type: "article",
    slug: "hello-world",
    title: "Hello World",
    excerpt: "Intro excerpt",
    body: "<p>Hello</p>",
    bodyText: "Hello",
    status: "published",
    authorId: null,
    coverMediaId: null,
    publishedAt: nowIso,
    createdAt: nowIso,
    updatedAt: nowIso,
    ...overrides
  };
}

function makeTerm(overrides: Partial<TermDto> = {}): TermDto {
  return {
    id: "t-1",
    taxonomy: "category",
    slug: "tech",
    name: "Tech",
    description: "Technology news",
    parentId: null,
    coverMediaId: null,
    createdAt: nowDate,
    updatedAt: nowDate,
    ...overrides
  };
}

function createMockReq(path: string, query: Record<string, string> = {}): Request {
  return { path, query } as unknown as Request;
}

function createMockRes(): { res: Response; redirectCalled: () => boolean } {
  let redirected = false;
  const res = {
    redirect: () => {
      redirected = true;
      throw new Error("res.redirect() must not be called by resolveContextMiddleware");
    }
  } as unknown as Response;
  return { res, redirectCalled: () => redirected };
}

async function runMiddleware(
  deps: ResolveContextMiddlewareDeps,
  path: string,
  query: Record<string, string> = {}
): Promise<{ uiContext: UiContext | undefined; error: unknown; redirectCalled: boolean }> {
  const middleware = createResolveContextMiddleware(deps);
  const req = createMockReq(path, query);
  const { res, redirectCalled } = createMockRes();
  let error: unknown;

  await new Promise<void>((resolve) => {
    middleware(req, res, (err?: unknown) => {
      error = err;
      resolve();
    });
  });

  return { uiContext: req.uiContext, error, redirectCalled: redirectCalled() };
}

function baseDeps(
  overrides: Partial<ResolveContextMiddlewareDeps> = {}
): ResolveContextMiddlewareDeps {
  return {
    site: sampleSite,
    findContentByTypeAndSlug: async () => null,
    listPublishedContent: async () => ({ items: [], total: 0 }),
    findTermByTaxonomyAndSlug: async () => null,
    listPublishedContentByTerm: async () => ({ items: [], total: 0 }),
    listCategories: async () => [makeTerm()],
    ...overrides
  };
}

describe("UrlPatternRegistry", () => {
  it("matches built-in routes deterministically", () => {
    const registry = createDefaultUrlPatternRegistry();

    assert.deepEqual(registry.match("/"), {
      kind: "content",
      type: "home",
      pattern: "/",
      params: {}
    });
    assert.deepEqual(registry.match("/category/tech"), {
      kind: "term",
      taxonomy: "category",
      pattern: "/category/:slug",
      params: { slug: "tech" }
    });
    assert.deepEqual(registry.match("/tag/ai/"), {
      kind: "term",
      taxonomy: "tag",
      pattern: "/tag/:slug",
      params: { slug: "ai" }
    });
    assert.deepEqual(registry.match("/article/hello-world"), {
      kind: "content",
      type: "article",
      pattern: "/article/:slug",
      params: { slug: "hello-world" }
    });
    assert.deepEqual(registry.match("/about"), {
      kind: "content",
      type: "page",
      pattern: "/:slug",
      params: { slug: "about" }
    });
    assert.equal(registry.match("/unknown/nested/path"), null);
  });

  it("supports custom content types and custom taxonomies", () => {
    const registry = new UrlPatternRegistry();
    registry.register({ kind: "content", type: "review", pattern: "/reviews/:slug" });
    registry.register({ kind: "term", taxonomy: "series", pattern: "/series/:slug" });

    assert.deepEqual(registry.match("/reviews/iphone-17"), {
      kind: "content",
      type: "review",
      pattern: "/reviews/:slug",
      params: { slug: "iphone-17" }
    });
    assert.deepEqual(registry.match("/series/cloud-native"), {
      kind: "term",
      taxonomy: "series",
      pattern: "/series/:slug",
      params: { slug: "cloud-native" }
    });
  });

  it("rejects reserved prefixes and duplicate patterns", () => {
    const registry = new UrlPatternRegistry();

    assert.throws(() =>
      registry.register({ kind: "content", type: "bad", pattern: "/api/custom/:slug" })
    );
    assert.throws(() =>
      registry.register({ kind: "content", type: "bad", pattern: "/admin/:slug" })
    );
    assert.throws(() =>
      registry.register({ kind: "content", type: "bad", pattern: "/health" })
    );
    assert.throws(() =>
      registry.register({ kind: "content", type: "bad", pattern: "/ready" })
    );
    assert.throws(() =>
      registry.register({ kind: "content", type: "bad", pattern: "/themes/:slug" })
    );
    assert.throws(() =>
      registry.register({ kind: "content", type: "bad", pattern: "/uploads/:slug" })
    );
    assert.throws(() =>
      registry.register({ kind: "content", type: "dup", pattern: "/article/:slug" })
    );
    registry.register({ kind: "content", type: "review", pattern: "/reviews/:slug" });
    assert.throws(() =>
      registry.register({ kind: "content", type: "review2", pattern: "/reviews/:slug/" })
    );
  });
});

describe("createResolveContextMiddleware", () => {
  it("attaches redirect target on NotFoundContext without calling res.redirect()", async () => {
    const { uiContext, error, redirectCalled } = await runMiddleware(
      baseDeps({
        findRedirect: async (fromPath) =>
          fromPath === "/old-path" ? { toPath: "/new-path", statusCode: 301 } : null
      }),
      "/old-path/"
    );

    assert.equal(error, undefined);
    assert.equal(redirectCalled, false);
    assert.equal(uiContext?.kind, "not_found");
    assert.equal(uiContext?.statusCode, 404);
    assert.equal(uiContext?.requestUrl, "/old-path/");
    assert.equal(uiContext?.canonicalUrl, "/old-path");
    assert.deepEqual(uiContext?.redirect, { toPath: "/new-path", statusCode: 301 });
  });

  it("resolves home with published pagination", async () => {
    const item = makeContent();
    const { uiContext, error } = await runMiddleware(
      baseDeps({
        listPublishedContent: async ({ page, perPage }) => {
          assert.equal(page, 2);
          assert.equal(perPage, 10);
          return { items: [item], total: 12 };
        }
      }),
      "/",
      { page: "2" }
    );

    assert.equal(error, undefined);
    assert.equal(uiContext?.kind, "content");
    if (uiContext?.kind === "content") {
      assert.equal(uiContext.type, "home");
      assert.equal(uiContext.statusCode, 200);
      assert.equal(uiContext.items?.length, 1);
      assert.deepEqual(uiContext.pagination, {
        page: 2,
        perPage: 10,
        total: 12,
        totalPages: 2
      });
    }
  });

  it("loads draft article regardless of status for downstream private guard", async () => {
    const draft = makeContent({ status: "draft", slug: "secret-draft" });
    const { uiContext, error } = await runMiddleware(
      baseDeps({
        findContentByTypeAndSlug: async (type, slug) => {
          if (type === "article" && slug === "secret-draft") return draft;
          return null;
        }
      }),
      "/article/secret-draft/"
    );

    assert.equal(error, undefined);
    assert.equal(uiContext?.kind, "content");
    assert.equal(uiContext?.requestUrl, "/article/secret-draft/");
    assert.equal(uiContext?.canonicalUrl, "/article/secret-draft");
    if (uiContext?.kind === "content") {
      assert.equal(uiContext.type, "article");
      assert.equal(uiContext.data?.status, "draft");
    }
  });

  it("resolves page, category, tag, custom content type, and custom taxonomy", async () => {
    const registry = createDefaultUrlPatternRegistry();
    registry.register({ kind: "content", type: "review", pattern: "/reviews/:slug" });
    registry.register({ kind: "term", taxonomy: "series", pattern: "/series/:slug" });

    const deps = baseDeps({
      registry,
      findContentByTypeAndSlug: async (type, slug) =>
        makeContent({ type, slug, title: `${type}:${slug}` }),
      findTermByTaxonomyAndSlug: async (taxonomy, slug) =>
        makeTerm({ id: `term-${taxonomy}`, taxonomy, slug, name: `${taxonomy}:${slug}` }),
      listPublishedContentByTerm: async ({ termId }) => ({
        items: [makeContent({ id: `item-for-${termId}` })],
        total: 1
      })
    });

    const pageRes = await runMiddleware(deps, "/about");
    assert.equal(pageRes.uiContext?.kind, "content");
    if (pageRes.uiContext?.kind === "content") {
      assert.equal(pageRes.uiContext.type, "page");
    }

    const catRes = await runMiddleware(deps, "/category/tech");
    assert.equal(catRes.uiContext?.kind, "term");
    if (catRes.uiContext?.kind === "term") {
      assert.equal(catRes.uiContext.taxonomy, "category");
      assert.equal(catRes.uiContext.items.length, 1);
    }

    const tagRes = await runMiddleware(deps, "/tag/ai");
    assert.equal(tagRes.uiContext?.kind, "term");
    if (tagRes.uiContext?.kind === "term") {
      assert.equal(tagRes.uiContext.taxonomy, "tag");
    }

    const reviewRes = await runMiddleware(deps, "/reviews/camera-x");
    assert.equal(reviewRes.uiContext?.kind, "content");
    if (reviewRes.uiContext?.kind === "content") {
      assert.equal(reviewRes.uiContext.type, "review");
    }

    const seriesRes = await runMiddleware(deps, "/series/devops");
    assert.equal(seriesRes.uiContext?.kind, "term");
    if (seriesRes.uiContext?.kind === "term") {
      assert.equal(seriesRes.uiContext.taxonomy, "series");
    }
  });

  it("falls back to NotFoundContext when no pattern or DB record matches", async () => {
    const noMatch = await runMiddleware(baseDeps(), "/a/b/c/d");
    assert.equal(noMatch.uiContext?.kind, "not_found");
    assert.equal(noMatch.uiContext?.statusCode, 404);
    assert.equal(noMatch.uiContext?.data, null);

    const missingArticle = await runMiddleware(baseDeps(), "/article/does-not-exist");
    assert.equal(missingArticle.uiContext?.kind, "not_found");
    assert.equal(missingArticle.uiContext?.statusCode, 404);
  });

  it("populates UiContext.menus via resolveMenus and falls back to {} on error", async () => {
    const sampleMenu = {
      slug: "main",
      name: "Main Menu",
      lang: null,
      items: [
        {
          id: "item-1",
          label: "Home",
          url: "/",
          type: "custom" as const,
          target: "_self" as const,
          children: []
        }
      ]
    };

    const okRes = await runMiddleware(
      baseDeps({
        resolveMenus: async ({ locale, requestUrl }) => {
          assert.equal(locale, undefined);
          assert.equal(requestUrl, "/");
          return { main: sampleMenu };
        }
      }),
      "/"
    );

    assert.equal(okRes.error, undefined);
    assert.deepEqual(okRes.uiContext?.menus, { main: sampleMenu });

    let loggedError: unknown = null;
    const errRes = await runMiddleware(
      baseDeps({
        resolveMenus: async () => {
          throw new Error("DB connection lost");
        },
        onMenuResolveError: (err) => {
          loggedError = err;
        }
      }),
      "/"
    );

    assert.equal(errRes.error, undefined);
    assert.equal(errRes.uiContext?.statusCode, 200);
    assert.deepEqual(errRes.uiContext?.menus, {});
    assert.ok(loggedError instanceof Error);
    assert.equal(loggedError.message, "DB connection lost");
  });
});
