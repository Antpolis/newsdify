import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CoreModuleContext } from "../src/interfaces/index.js";
import type { SeoStorage } from "../src/modules/seo/storage.js";
import {
  applyTitleTemplate,
  buildSeoJsonLd,
  buildSeoMeta,
  buildSocialHeadTags,
  registerSeoSsrHooks,
  resolveRobotsDirective
} from "../src/modules/seo/ssr-hooks.js";
import { DEFAULT_SEO_SETTINGS, type SeoGlobalSettings } from "../src/modules/seo/types.js";
import type { HeadTag, UiContext, UiSeoMeta } from "../src/theme/index.js";

function makeCtx(overrides: Partial<UiContext> = {}): UiContext {
  return {
    kind: "content",
    site: { name: "Newsdify", description: "Modern CMS", url: "https://example.com" },
    canonicalUrl: "https://example.com/hello-world",
    seo: { title: "Baseline Title", description: "Baseline Desc" },
    data: {
      id: "content-1",
      title: "Hello World",
      excerpt: "An excerpt",
      publishedAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-02T00:00:00Z"
    },
    ...overrides
  } as UiContext;
}

describe("applyTitleTemplate", () => {
  it("interpolates all supported tokens", () => {
    const out = applyTitleTemplate("%%title%% %%page%% %%sep%% %%sitename%% %%tagline%%", {
      title: "News",
      page: "Page 2",
      sep: "|",
      sitename: "Newsdify",
      tagline: "Fast CMS"
    });
    assert.equal(out, "News Page 2 | Newsdify Fast CMS");
  });

  it("collapses duplicate separators and trims edges when optional tokens are empty", () => {
    const out = applyTitleTemplate("%%sep%% %%title%% %%sep%% %%sep%% %%sitename%% %%sep%%", {
      title: "Hello",
      sep: "|",
      sitename: ""
    });
    assert.equal(out, "Hello");
  });
});

describe("resolveRobotsDirective", () => {
  it("forces noindex, follow on search and 404 pages", () => {
    assert.equal(
      resolveRobotsDirective({ noindex: false, nofollow: false }, undefined, "search"),
      "noindex, follow"
    );
    assert.equal(
      resolveRobotsDirective({ noindex: false, nofollow: false }, { noindex: false, nofollow: true }, "404"),
      "noindex, follow"
    );
  });

  it("prefers entity robots over global defaults", () => {
    assert.equal(
      resolveRobotsDirective({ noindex: false, nofollow: false }, { noindex: true, nofollow: true }, "content"),
      "noindex, nofollow"
    );
    assert.equal(
      resolveRobotsDirective({ noindex: true, nofollow: false }, undefined, "content"),
      "noindex, follow"
    );
  });
});

describe("buildSeoMeta", () => {
  it("applies global template and entity overrides with default OG image fallback", () => {
    const settings: SeoGlobalSettings = {
      ...DEFAULT_SEO_SETTINGS,
      titleSeparator: "—",
      defaultOgImage: "https://example.com/default-og.png"
    };
    const seo = buildSeoMeta({ title: "Fallback" }, makeCtx(), settings, {
      description: "Custom meta description"
    });
    assert.equal(seo.title, "Hello World — Newsdify");
    assert.equal(seo.description, "Custom meta description");
    assert.equal(seo.ogImage, "https://example.com/default-og.png");
    assert.equal(seo.robots, "index, follow");
    assert.equal(seo.ogType, "article");
  });
});

describe("buildSeoJsonLd", () => {
  it("emits WebSite, Organization, Article, and BreadcrumbList for content", () => {
    const settings: SeoGlobalSettings = {
      ...DEFAULT_SEO_SETTINGS,
      identity: {
        type: "Organization",
        name: "Newsdify Media",
        logoUrl: "https://example.com/logo.png",
        url: "https://example.com"
      }
    };
    const ctx = makeCtx();
    const seo = buildSeoMeta({}, ctx, settings, {});
    const jsonLd = buildSeoJsonLd(ctx, settings, {}, seo);
    assert.equal(jsonLd["@context"], "https://schema.org");
    const graph = jsonLd["@graph"] as Record<string, unknown>[];
    const types = graph.map((node) => node["@type"]);
    assert.ok(types.includes("WebSite"));
    assert.ok(types.includes("Organization"));
    assert.ok(types.includes("Article"));
    assert.ok(types.includes("BreadcrumbList"));
  });

  it("emits CollectionPage and BreadcrumbList for terms", () => {
    const ctx = makeCtx({
      kind: "term",
      canonicalUrl: "https://example.com/category/tech",
      data: { id: "term-1", name: "Tech" }
    });
    const seo = buildSeoMeta({}, ctx, DEFAULT_SEO_SETTINGS, {});
    const jsonLd = buildSeoJsonLd(ctx, DEFAULT_SEO_SETTINGS, {}, seo);
    const graph = jsonLd["@graph"] as Record<string, unknown>[];
    const types = graph.map((node) => node["@type"]);
    assert.ok(types.includes("CollectionPage"));
    assert.ok(types.includes("BreadcrumbList"));
  });
});

describe("buildSocialHeadTags", () => {
  it("escapes HTML attributes and emits Twitter Card + hreflang tags", () => {
    const ctx = makeCtx();
    const tags = buildSocialHeadTags(
      ctx,
      DEFAULT_SEO_SETTINGS,
      { twitterCard: "summary", twitterTitle: 'Quote "here" <script>' },
      {},
      [{ hreflang: "en", href: "https://example.com/en/hello" }]
    );
    const html = tags.map((t) => t.html).join("\n");
    assert.ok(html.includes('property="og:site_name" content="Newsdify"'));
    assert.ok(html.includes('name="twitter:card" content="summary"'));
    assert.ok(html.includes("&quot;here&quot; &lt;script&gt;"));
    assert.ok(html.includes('rel="alternate" hreflang="en" href="https://example.com/en/hello"'));
  });
});

describe("registerSeoSsrHooks", () => {
  it("registers hooks that pass through when disabled and apply when enabled", async () => {
    const registered = new Map<string, (payload: unknown) => Promise<unknown>>();
    let enabled = false;
    const errors: string[] = [];

    const mockCtx = {
      moduleId: "seo",
      isEnabled: () => enabled,
      filters: {
        add(name: string, handler: (payload: unknown) => Promise<unknown>) {
          registered.set(name, handler);
        }
      },
      logger: {
        info() {},
        warn() {},
        error(msg: string) {
          errors.push(msg);
        }
      }
    } as unknown as CoreModuleContext;

    const mockStorage = {
      async getGlobalSettings() {
        return DEFAULT_SEO_SETTINGS;
      },
      async getContentSeo() {
        return { title: "Override SEO Title", robots: { noindex: true, nofollow: false } };
      },
      async getTermSeo() {
        return {};
      }
    } as unknown as SeoStorage;

    registerSeoSsrHooks(mockCtx, mockStorage, async (name, payload) => {
      if (name === "seo.alternate_links") {
        return {
          ...(payload as Record<string, unknown>),
          links: [{ hreflang: "fr", href: "https://example.com/fr/hello" }]
        } as typeof payload;
      }
      return payload;
    });

    const ctx = makeCtx();
    const seoHook = registered.get("public.seo.meta")!;
    const headHook = registered.get("public.head.tags")!;
    const jsonLdHook = registered.get("public.json_ld")!;

    // Disabled -> passthrough
    const baseline = { seo: { title: "Baseline" } as UiSeoMeta, ctx };
    assert.deepEqual(await seoHook(baseline), baseline);

    // Enabled -> applies overrides
    enabled = true;
    const seoOut = (await seoHook(baseline)) as { seo: UiSeoMeta };
    assert.equal(seoOut.seo.title, "Override SEO Title");
    assert.equal(seoOut.seo.robots, "noindex, follow");

    const headOut = (await headHook({ tags: [] as HeadTag[], ctx })) as { tags: HeadTag[] };
    assert.ok(headOut.tags.some((t) => t.html.includes('hreflang="fr"')));

    const jsonLdOut = (await jsonLdHook({ jsonLd: null, ctx })) as {
      jsonLd: Record<string, unknown>;
    };
    assert.equal(jsonLdOut.jsonLd["@context"], "https://schema.org");
    assert.equal(errors.length, 0);
  });
});
