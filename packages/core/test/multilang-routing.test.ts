import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Request, Response } from "express";
import type { UiContext, UiSiteInfo } from "../src/interfaces/ui-context.ts";
import {
  buildLocalizedPath,
  hasUnsafePathSegment,
  isReservedPrefix,
  resolveLocaleFromPath
} from "../src/modules/multilang/routing.ts";
import type { MultiLangSettings } from "../src/modules/multilang/types.ts";
import {
  createResolveContextMiddleware,
  type ResolvedLocalePayload
} from "../src/theme/middleware/resolve-context.middleware.ts";

const settingsUnprefixed: MultiLangSettings = {
  defaultLocale: "en-US",
  prefixDefaultLocale: false,
  locales: [
    { code: "en-US", label: "English (US)", dir: "ltr" },
    { code: "th-TH", label: "Thai (Thailand)", dir: "ltr" },
    { code: "ar-SA", label: "Arabic", dir: "rtl" }
  ]
};

const settingsPrefixed: MultiLangSettings = {
  ...settingsUnprefixed,
  prefixDefaultLocale: true
};

const sampleSite: UiSiteInfo = {
  name: "Test Site",
  domain: "example.com"
};

describe("multilang/routing", () => {
  it("identifies reserved core prefixes", () => {
    assert.equal(isReservedPrefix("/api"), true);
    assert.equal(isReservedPrefix("/api/admin/contents"), true);
    assert.equal(isReservedPrefix("/admin"), true);
    assert.equal(isReservedPrefix("/themes/default/style.css"), true);
    assert.equal(isReservedPrefix("/uploads/photo.jpg"), true);
    assert.equal(isReservedPrefix("/ready"), true);
    assert.equal(isReservedPrefix("/health"), true);
    assert.equal(isReservedPrefix("/th-TH/article/hello"), false);
    assert.equal(isReservedPrefix("/api-docs"), false);
  });

  it("rejects unsafe path segments", () => {
    assert.equal(hasUnsafePathSegment("//evil.com"), true);
    assert.equal(hasUnsafePathSegment("/en-US/../../etc/passwd"), true);
    assert.equal(hasUnsafePathSegment("/en-US\\foo"), true);
    assert.equal(hasUnsafePathSegment("relative/path"), true);
    assert.equal(hasUnsafePathSegment("/th-TH/article/hello"), false);
  });

  it("resolves unprefixed default locale when prefixDefaultLocale is false", () => {
    const res = resolveLocaleFromPath("/article/hello", settingsUnprefixed);
    assert.equal(res.locale, "en-US");
    assert.equal(res.dir, "ltr");
    assert.equal(res.localePrefix, "");
    assert.equal(res.strippedPathname, "/article/hello");
    assert.equal(res.redirect, undefined);
  });

  it("301 redirects /<defaultLocale>/... when prefixDefaultLocale is false", () => {
    const res = resolveLocaleFromPath("/en-US/article/hello", settingsUnprefixed);
    assert.equal(res.redirect?.statusCode, 301);
    assert.equal(res.redirect?.to, "/article/hello");
    assert.equal(res.strippedPathname, "/article/hello");
  });

  it("strips non-default locale prefix and sets RTL dir", () => {
    const th = resolveLocaleFromPath("/th-TH/article/hello", settingsUnprefixed);
    assert.equal(th.locale, "th-TH");
    assert.equal(th.dir, "ltr");
    assert.equal(th.localePrefix, "/th-TH");
    assert.equal(th.strippedPathname, "/article/hello");
    assert.equal(th.redirect, undefined);

    const ar = resolveLocaleFromPath("/ar-SA", settingsUnprefixed);
    assert.equal(ar.locale, "ar-SA");
    assert.equal(ar.dir, "rtl");
    assert.equal(ar.localePrefix, "/ar-SA");
    assert.equal(ar.strippedPathname, "/");
  });

  it("302 redirects unprefixed paths when prefixDefaultLocale is true", () => {
    const res = resolveLocaleFromPath("/article/hello", settingsPrefixed);
    assert.equal(res.redirect?.statusCode, 302);
    assert.equal(res.redirect?.to, "/en-US/article/hello");

    const prefixed = resolveLocaleFromPath("/en-US/article/hello", settingsPrefixed);
    assert.equal(prefixed.redirect, undefined);
    assert.equal(prefixed.locale, "en-US");
    assert.equal(prefixed.localePrefix, "/en-US");
    assert.equal(prefixed.strippedPathname, "/article/hello");
  });

  it("never intercepts reserved core prefixes", () => {
    const res = resolveLocaleFromPath("/api/admin/contents", settingsPrefixed);
    assert.equal(res.redirect, undefined);
    assert.equal(res.locale, undefined);
    assert.equal(res.strippedPathname, "/api/admin/contents");
  });

  it("builds localized paths safely", () => {
    assert.equal(buildLocalizedPath("/article/hi", "en-US", settingsUnprefixed), "/article/hi");
    assert.equal(buildLocalizedPath("/article/hi", "th-TH", settingsUnprefixed), "/th-TH/article/hi");
    assert.equal(buildLocalizedPath("/", "th-TH", settingsUnprefixed), "/th-TH/");
    assert.equal(buildLocalizedPath("/article/hi", "en-US", settingsPrefixed), "/en-US/article/hi");
    assert.equal(buildLocalizedPath("https://example.com", "th-TH", settingsUnprefixed), "https://example.com");
    assert.equal(buildLocalizedPath("#top", "th-TH", settingsUnprefixed), "#top");
    assert.equal(buildLocalizedPath("/api/test", "th-TH", settingsUnprefixed), "/api/test");
  });
});

describe("resolveContextMiddleware pre-resolution locale hook", () => {
  it("attaches resolvedLocale, res.locals.locale, strips prefix, and scopes queries", async () => {
    let seenLocale: string | undefined;
    let seenSlug: string | undefined;

    const middleware = createResolveContextMiddleware({
      site: sampleSite,
      applyFilters: async <T>(hook: string, value: T): Promise<T> => {
        if (hook === "public.route.resolve_locale") {
          const payload = value as unknown as ResolvedLocalePayload;
          const resolved = resolveLocaleFromPath(payload.pathname, settingsUnprefixed);
          return { ...payload, ...resolved } as unknown as T;
        }
        return value;
      },
      findContentByTypeAndSlug: async (_type, slug, locale) => {
        seenSlug = slug;
        seenLocale = locale;
        return null;
      },
      listPublishedContent: async () => ({ items: [], total: 0 }),
      findTermByTaxonomyAndSlug: async () => null,
      listPublishedContentByTerm: async () => ({ items: [], total: 0 })
    });

    const req = { path: "/th-TH/article/hello-world", query: {} } as unknown as Request;
    const res = { locals: {} as Record<string, unknown> } as unknown as Response;

    await new Promise<void>((resolve, reject) => {
      middleware(req, res, (err?: unknown) => (err ? reject(err) : resolve()));
    });

    assert.equal(seenSlug, "hello-world");
    assert.equal(seenLocale, "th-TH");
    assert.equal(res.locals.locale, "th-TH");
    assert.deepEqual((req as unknown as Record<string, unknown>).resolvedLocale, {
      locale: "th-TH",
      dir: "ltr",
      localePrefix: "/th-TH"
    });
  });

  it("short-circuits to redirect context on normalized locale redirect", async () => {
    const middleware = createResolveContextMiddleware({
      site: sampleSite,
      applyFilters: async <T>(hook: string, value: T): Promise<T> => {
        if (hook === "public.route.resolve_locale") {
          const payload = value as unknown as ResolvedLocalePayload;
          const resolved = resolveLocaleFromPath(payload.pathname, settingsUnprefixed);
          return { ...payload, ...resolved } as unknown as T;
        }
        return value;
      },
      findContentByTypeAndSlug: async () => {
        throw new Error("Should not query DB when redirecting");
      },
      listPublishedContent: async () => ({ items: [], total: 0 }),
      findTermByTaxonomyAndSlug: async () => null,
      listPublishedContentByTerm: async () => ({ items: [], total: 0 })
    });

    const req = { path: "/en-US/article/hello", query: {} } as unknown as Request;
    const res = { locals: {} as Record<string, unknown> } as unknown as Response;

    await new Promise<void>((resolve, reject) => {
      middleware(req, res, (err?: unknown) => (err ? reject(err) : resolve()));
    });

    const ctx = req.uiContext as UiContext & { redirect?: { to: string; statusCode: number } };
    assert.equal(ctx.redirect?.to, "/article/hello");
    assert.equal(ctx.redirect?.statusCode, 301);
  });
});
