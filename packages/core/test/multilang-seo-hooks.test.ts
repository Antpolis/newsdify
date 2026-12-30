import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CoreModuleContext, UiContext } from "../src/interfaces/index.js";
import {
  registerMultiLangSeoHooks,
  type SeoAlternateLinksPayload,
  type SeoSitemapEntriesPayload
} from "../src/modules/multilang/seo-hooks.js";
import type { MultiLangStorage } from "../src/modules/multilang/storage.js";
import type { MultiLangSettings } from "../src/modules/multilang/types.js";
import { buildSitemapXml } from "../src/modules/seo/public-routes.js";
import { registerSeoSsrHooks } from "../src/modules/seo/ssr-hooks.js";
import type { SeoStorage } from "../src/modules/seo/storage.js";
import { DEFAULT_SEO_SETTINGS } from "../src/modules/seo/types.js";
import type { HeadTag } from "../src/theme/index.js";

const SETTINGS: MultiLangSettings = {
  defaultLocale: "en-US",
  prefixDefaultLocale: false,
  locales: [
    { code: "en-US", label: "English (US)", dir: "ltr" },
    { code: "fr-FR", label: "Français", dir: "ltr" },
    { code: "ar", label: "العربية", dir: "rtl" }
  ]
};

function createFilterBus() {
  const handlers = new Map<string, Array<(payload: unknown) => Promise<unknown>>>();
  return {
    add(name: string, fn: (payload: unknown) => Promise<unknown>) {
      const list = handlers.get(name) ?? [];
      list.push(fn);
      handlers.set(name, list);
    },
    async apply<T>(name: string, initial: T): Promise<T> {
      let current: unknown = initial;
      for (const fn of handlers.get(name) ?? []) {
        current = await fn(current);
      }
      return current as T;
    }
  };
}

function makeMockStorage(): MultiLangStorage {
  return {
    async getSettings() {
      return SETTINGS;
    },
    async getContentTranslations(id: string) {
      if (id !== "c-en") return null;
      return {
        entityId: "c-en",
        locale: "en-US",
        translationGroupId: "grp-1",
        missingLocales: [],
        translations: [
          { id: "c-en", locale: "en-US", slug: "hello-world", title: "Hello", status: "published" },
          { id: "c-fr", locale: "fr-FR", slug: "bonjour-monde", title: "Bonjour", status: "published" },
          { id: "c-ar", locale: "ar", slug: "draft-arabic", title: "Draft", status: "draft" }
        ]
      };
    },
    async getTermTranslations(id: string) {
      if (id !== "t-en") return null;
      return {
        entityId: "t-en",
        locale: "en-US",
        translationGroupId: "tgrp-1",
        missingLocales: ["ar"],
        translations: [
          { id: "t-en", locale: "en-US", slug: "tech", name: "Tech" },
          { id: "t-fr", locale: "fr-FR", slug: "technologie", name: "Technologie" }
        ]
      };
    }
  } as unknown as MultiLangStorage;
}

describe("registerMultiLangSeoHooks", () => {
  it("emits hreflang links for published content siblings and x-default, excluding drafts", async () => {
    const bus = createFilterBus();
    const ctx = {
      moduleId: "multilang",
      isEnabled: () => true,
      filters: { add: (name: string, fn: (p: unknown) => Promise<unknown>) => bus.add(name, fn) }
    } as unknown as CoreModuleContext;

    registerMultiLangSeoHooks(ctx, makeMockStorage());

    const uiCtx = {
      kind: "content",
      canonicalUrl: "https://example.com/articles/hello-world",
      site: { name: "Newsdify", url: "https://example.com" },
      data: { id: "c-en", type: "article", slug: "hello-world" }
    } as UiContext;

    const result = await bus.apply<SeoAlternateLinksPayload>("seo.alternate_links", {
      links: [],
      ctx: uiCtx
    });

    assert.deepEqual(result.links, [
      { hreflang: "en-US", href: "https://example.com/articles/hello-world" },
      { hreflang: "fr-FR", href: "https://example.com/fr-FR/articles/bonjour-monde" },
      { hreflang: "x-default", href: "https://example.com/articles/hello-world" }
    ]);
  });

  it("emits hreflang links for term translation groups", async () => {
    const bus = createFilterBus();
    const ctx = {
      moduleId: "multilang",
      isEnabled: () => true,
      filters: { add: (name: string, fn: (p: unknown) => Promise<unknown>) => bus.add(name, fn) }
    } as unknown as CoreModuleContext;

    registerMultiLangSeoHooks(ctx, makeMockStorage());

    const uiCtx = {
      kind: "term",
      taxonomy: "category",
      canonicalUrl: "https://example.com/category/tech",
      site: { name: "Newsdify", url: "https://example.com" },
      data: { id: "t-en", taxonomy: "category", slug: "tech" }
    } as UiContext;

    const result = await bus.apply<SeoAlternateLinksPayload>("seo.alternate_links", {
      links: [],
      ctx: uiCtx
    });

    assert.deepEqual(result.links, [
      { hreflang: "en-US", href: "https://example.com/category/tech" },
      { hreflang: "fr-FR", href: "https://example.com/fr-FR/category/technologie" },
      { hreflang: "x-default", href: "https://example.com/category/tech" }
    ]);
  });

  it("is a clean no-op when multilang is disabled", async () => {
    const bus = createFilterBus();
    const ctx = {
      moduleId: "multilang",
      isEnabled: () => false,
      filters: { add: (name: string, fn: (p: unknown) => Promise<unknown>) => bus.add(name, fn) }
    } as unknown as CoreModuleContext;

    registerMultiLangSeoHooks(ctx, makeMockStorage());

    const initialLinks: SeoAlternateLinksPayload = {
      links: [],
      ctx: {
        kind: "content",
        canonicalUrl: "https://example.com/articles/hello-world",
        data: { id: "c-en", type: "article" }
      } as UiContext
    };
    const outLinks = await bus.apply("seo.alternate_links", initialLinks);
    assert.deepEqual(outLinks.links, []);

    const initialSitemap: SeoSitemapEntriesPayload = {
      entries: [
        { loc: "https://example.com/articles/hello-world", locale: "en-US", translationGroupId: "grp-1" }
      ]
    };
    const outSitemap = await bus.apply("seo.sitemap.entries", initialSitemap);
    assert.equal(outSitemap.entries[0]?.alternates, undefined);
  });

  it("attaches xhtml:link alternates to grouped sitemap entries and renders valid XML", async () => {
    const bus = createFilterBus();
    const ctx = {
      moduleId: "multilang",
      isEnabled: () => true,
      filters: { add: (name: string, fn: (p: unknown) => Promise<unknown>) => bus.add(name, fn) }
    } as unknown as CoreModuleContext;

    registerMultiLangSeoHooks(ctx, makeMockStorage());

    const payload: SeoSitemapEntriesPayload = {
      origin: "https://example.com",
      entries: [
        { loc: "https://example.com/" },
        {
          loc: "https://example.com/articles/hello-world",
          locale: "en-US",
          translationGroupId: "grp-1"
        },
        {
          loc: "https://example.com/fr-FR/articles/bonjour-monde",
          locale: "fr-FR",
          translationGroupId: "grp-1"
        }
      ]
    };

    const result = await bus.apply("seo.sitemap.entries", payload);
    assert.equal(result.entries[0]?.alternates, undefined);
    assert.equal(result.entries[1]?.alternates?.length, 3);

    const xml = buildSitemapXml(result.entries);
    assert.match(xml, /xmlns:xhtml="http:\/\/www\.w3\.org\/1999\/xhtml"/);
    assert.match(
      xml,
      /<xhtml:link rel="alternate" hreflang="en-US" href="https:\/\/example\.com\/articles\/hello-world" \/>/
    );
    assert.match(
      xml,
      /<xhtml:link rel="alternate" hreflang="fr-FR" href="https:\/\/example\.com\/fr-FR\/articles\/bonjour-monde" \/>/
    );
    assert.match(
      xml,
      /<xhtml:link rel="alternate" hreflang="x-default" href="https:\/\/example\.com\/articles\/hello-world" \/>/
    );
  });

  it("integrates with SEO public.head.tags via filter bus without cross-module imports", async () => {
    const bus = createFilterBus();
    const mlCtx = {
      moduleId: "multilang",
      isEnabled: () => true,
      filters: { add: (name: string, fn: (p: unknown) => Promise<unknown>) => bus.add(name, fn) }
    } as unknown as CoreModuleContext;
    const seoCtx = {
      moduleId: "seo",
      isEnabled: () => true,
      filters: { add: (name: string, fn: (p: unknown) => Promise<unknown>) => bus.add(name, fn) },
      logger: { info() {}, warn() {}, error() {} }
    } as unknown as CoreModuleContext;

    const seoStorage = {
      async getGlobalSettings() {
        return DEFAULT_SEO_SETTINGS;
      },
      async getContentSeo() {
        return {};
      },
      async getTermSeo() {
        return {};
      }
    } as unknown as SeoStorage;

    registerMultiLangSeoHooks(mlCtx, makeMockStorage());
    registerSeoSsrHooks(seoCtx, seoStorage, (name, payload) => bus.apply(name, payload));

    const out = await bus.apply<{ tags: HeadTag[]; ctx: UiContext }>("public.head.tags", {
      tags: [],
      ctx: {
        kind: "content",
        canonicalUrl: "https://example.com/articles/hello-world",
        site: { name: "Newsdify", url: "https://example.com" },
        data: { id: "c-en", type: "article", slug: "hello-world" }
      } as UiContext
    });

    const html = out.tags.map((t) => t.html).join("\n");
    assert.match(
      html,
      /<link rel="alternate" hreflang="en-US" href="https:\/\/example\.com\/articles\/hello-world">/
    );
    assert.match(
      html,
      /<link rel="alternate" hreflang="fr-FR" href="https:\/\/example\.com\/fr-FR\/articles\/bonjour-monde">/
    );
    assert.match(
      html,
      /<link rel="alternate" hreflang="x-default" href="https:\/\/example\.com\/articles\/hello-world">/
    );
  });
});
