import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, it } from "node:test";
import type { Request, Response } from "express";
import { v7 as uuidv7 } from "uuid";
import { defineComponent, h } from "vue";
import { contents, terms } from "../src/db/schema/index.ts";
import type { CoreModuleContext, UiContext } from "../src/interfaces/index.ts";
import { BUILT_IN_MODULES } from "../src/modules/index.ts";
import { registerMultiLangAdminRoutes } from "../src/multilang/admin-routes.ts";
import {
  DEFAULT_MULTILANG_SETTINGS,
  detectLocaleDir,
  isValidBcp47Locale,
  registerCoreMultiLang,
  type MultiLangSettings,
  type MultiLangStorage
} from "../src/multilang/index.ts";
import {
  buildLocalizedPath,
  hasUnsafePathSegment,
  isReservedPrefix,
  resolveLocaleFromPath
} from "../src/multilang/routing.ts";
import {
  registerMultiLangSeoHooks,
  type SeoAlternateLinksPayload,
  type SeoSitemapEntriesPayload
} from "../src/multilang/seo-hooks.ts";
import {
  clearThemeTranslationCache,
  loadThemeTranslations,
  registerMultiLangSsrHooks,
  type PublicContextResolvedPayload,
  type PublicHtmlDirPayload,
  type PublicHtmlLangPayload
} from "../src/multilang/ssr-hooks.ts";
import { buildSitemapXml } from "../src/modules/seo/public-routes.ts";
import { resolveTemplate } from "../src/theme/ssr.ts";
import {
  ADMIN_LOCALE_STORAGE_KEY,
  getCatalog,
  locale,
  setLocale,
  t
} from "../src/ui/i18n/index.ts";

type RouteHandler = (req: Request, res: Response) => Promise<void> | void;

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

function createMockRes() {
  let statusCode = 200;
  let body: unknown = undefined;
  const res = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(data: unknown) {
      body = data;
      return res;
    }
  } as unknown as Response;
  return {
    res,
    getStatus: () => statusCode,
    getBody: () => body
  };
}

function createInMemoryStorage() {
  let settings: MultiLangSettings = {
    defaultLocale: "en-US",
    prefixDefaultLocale: false,
    locales: [
      { code: "en-US", label: "English (US)", dir: "ltr" },
      { code: "th-TH", label: "Thai (Thailand)", dir: "ltr" },
      { code: "ar-SA", label: "Arabic", dir: "rtl" }
    ]
  };

  const contentRows = new Map<
    string,
    {
      id: string;
      type: string;
      locale: string;
      slug: string;
      title: string;
      status: string;
      translationGroupId: string | null;
    }
  >();

  const seedContent = (row: {
    id: string;
    type: string;
    locale: string;
    slug: string;
    title: string;
    status: string;
    translationGroupId: string | null;
  }) => {
    contentRows.set(row.id, { ...row });
  };

  const storage: MultiLangStorage = {
    async getSettings() {
      return settings;
    },
    async saveSettings(next: MultiLangSettings) {
      settings = next;
      return settings;
    },
    async getContentTranslations(id: string) {
      const source = contentRows.get(id);
      if (!source) return null;
      const group = source.translationGroupId
        ? [...contentRows.values()].filter((r) => r.translationGroupId === source.translationGroupId)
        : [source];
      const present = new Set(group.map((r) => r.locale));
      return {
        entityId: source.id,
        locale: source.locale,
        translationGroupId: source.translationGroupId,
        translations: group.map((r) => ({
          id: r.id,
          locale: r.locale,
          slug: r.slug,
          title: r.title,
          status: r.status
        })),
        missingLocales: settings.locales.map((l) => l.code).filter((c) => !present.has(c))
      };
    },
    async getTermTranslations() {
      return null;
    },
    async createContentTranslation(id: string, input: { locale: string; title?: string; slug?: string }) {
      const source = contentRows.get(id);
      if (!source) return { ok: false, status: 404, error: "Content not found" };
      const groupId = source.translationGroupId ?? uuidv7();
      const existingInGroup = [...contentRows.values()].some(
        (r) => r.translationGroupId === groupId && r.locale === input.locale
      );
      if (existingInGroup) {
        return { ok: false, status: 409, error: "A translation for this locale already exists in the group" };
      }
      source.translationGroupId = groupId;
      const created = {
        id: uuidv7(),
        type: source.type,
        locale: input.locale,
        slug: input.slug ?? source.slug,
        title: input.title ?? source.title,
        status: "draft",
        translationGroupId: groupId
      };
      contentRows.set(created.id, created);
      return { ok: true, data: created };
    },
    async createTermTranslation() {
      return { ok: false, status: 404, error: "Term not found" };
    },
    async linkContentTranslation(sourceId: string, targetId: string) {
      const source = contentRows.get(sourceId);
      const target = contentRows.get(targetId);
      if (!source || !target) return { ok: false, status: 404, error: "Content not found" };
      if (source.type !== target.type) {
        return { ok: false, status: 400, error: "Cannot link records of different types" };
      }
      if (source.locale === target.locale) {
        return { ok: false, status: 409, error: "Cannot link records with the same locale" };
      }
      const groupId = source.translationGroupId ?? target.translationGroupId ?? uuidv7();
      source.translationGroupId = groupId;
      target.translationGroupId = groupId;
      return { ok: true, data: { sourceId, targetId, translationGroupId: groupId } };
    },
    async linkTermTranslation() {
      return { ok: false, status: 404, error: "Term not found" };
    },
    async unlinkContentTranslation(id: string) {
      const row = contentRows.get(id);
      if (!row) return { ok: false, status: 404, error: "Content not found" };
      row.translationGroupId = null;
      return { ok: true, data: { id, translationGroupId: null } };
    },
    async unlinkTermTranslation() {
      return { ok: false, status: 404, error: "Term not found" };
    }
  } as unknown as MultiLangStorage;

  return { storage, seedContent, getSettings: () => settings, contentRows };
}

describe("SPEC-010 #110 End-to-End Multi-Lang Integration Suite", () => {
  it("AC-1 & AC-2: verifies module registration, schema contract, and 0001_multilang_locale.sql migration", async () => {
    const registered = BUILT_IN_MODULES.find((m) => m.id === "multilang");
    assert.equal(registered, undefined);
    assert.equal(typeof registerCoreMultiLang, "function");
    assert.equal(registered?.defaultEnabled, undefined);
    assert.equal(DEFAULT_MULTILANG_SETTINGS.defaultLocale, "en-US");
    assert.equal(DEFAULT_MULTILANG_SETTINGS.prefixDefaultLocale, false);

    assert.equal(contents.locale.notNull, true);
    assert.equal(contents.locale.hasDefault, false);
    assert.equal(contents.translationGroupId.notNull, false);
    assert.equal(terms.locale.notNull, true);
    assert.equal(terms.locale.hasDefault, false);
    assert.equal(terms.translationGroupId.notNull, false);

    const migrationPath = path.resolve(import.meta.dirname, "../drizzle/0001_multilang_locale.sql");
    assert.equal(existsSync(migrationPath), true);
    const sql = await readFile(migrationPath, "utf8");
    assert.doesNotMatch(sql, /\bENUM\s*\(/i);
    assert.doesNotMatch(sql, /\bDEFAULT\b/i);
    assert.match(sql, /ADD CONSTRAINT "contents_type_locale_slug_unique" UNIQUE\("type","locale","slug"\)/i);
    assert.match(sql, /ADD CONSTRAINT "terms_taxonomy_locale_slug_unique" UNIQUE\("taxonomy","locale","slug"\)/i);
  });

  it("AC-7 & AC-8: enforces RBAC on settings and manages translation group lifecycle", async () => {
    const { storage, seedContent } = createInMemoryStorage();
    const routes = new Map<string, RouteHandler>();
    const register = (method: string) => (routePath: string, handler: RouteHandler) => {
      routes.set(`${method} ${routePath}`, handler);
    };
    const ctx = {
      moduleId: "multilang",
      isEnabled: () => true,
      db: null,
      logger: { info: () => {}, warn: () => {}, error: () => {} },
      adminRoutes: {
        get: register("GET"),
        post: register("POST"),
        put: register("PUT"),
        delete: register("DELETE")
      },
      services: { register: () => {}, get: () => undefined }
    } as unknown as CoreModuleContext;

    registerMultiLangAdminRoutes(ctx, storage);

    const enId = uuidv7();
    const thId = uuidv7();
    seedContent({
      id: enId,
      type: "article",
      locale: "en-US",
      slug: "hello-world",
      title: "Hello World",
      status: "published",
      translationGroupId: null
    });
    seedContent({
      id: thId,
      type: "article",
      locale: "th-TH",
      slug: "hello-world",
      title: "สวัสดีชาวโลก",
      status: "published",
      translationGroupId: null
    });

    // Editor cannot update settings (403)
    const putSettings = routes.get("PUT /settings")!;
    const editorRes = createMockRes();
    await putSettings(
      {
        body: { defaultLocale: "en-US", prefixDefaultLocale: true, locales: [{ code: "en-US", label: "EN" }] },
        user: { id: "u-editor", role: "editor" }
      } as unknown as Request,
      editorRes.res
    );
    assert.equal(editorRes.getStatus(), 403);

    // Admin can update settings (200)
    const adminRes = createMockRes();
    await putSettings(
      {
        body: {
          defaultLocale: "en-US",
          prefixDefaultLocale: false,
          locales: [
            { code: "en-US", label: "English (US)" },
            { code: "th-TH", label: "Thai (Thailand)" },
            { code: "ar-SA", label: "Arabic" }
          ]
        },
        user: { id: "u-admin", role: "admin" }
      } as unknown as Request,
      adminRes.res
    );
    assert.equal(adminRes.getStatus(), 200);

    // Link existing en-US and th-TH records
    const linkHandler = routes.get("POST /translations/content/:id/link")!;
    const linkRes = createMockRes();
    await linkHandler(
      {
        params: { id: enId },
        body: { targetId: thId },
        user: { id: "u-editor", role: "editor" }
      } as unknown as Request,
      linkRes.res
    );
    assert.equal(linkRes.getStatus(), 200);

    // Unlink th-TH record
    const unlinkHandler = routes.get("DELETE /translations/content/:id/link")!;
    const unlinkRes = createMockRes();
    await unlinkHandler(
      {
        params: { id: thId },
        user: { id: "u-editor", role: "editor" }
      } as unknown as Request,
      unlinkRes.res
    );
    assert.equal(unlinkRes.getStatus(), 200);

    assert.equal(isValidBcp47Locale("en-US"), true);
    assert.equal(isValidBcp47Locale("../bad"), false);
    assert.equal(detectLocaleDir("ar-SA"), "rtl");
  });

  it("AC-3 & AC-8: handles path-prefix routing, redirects, reserved prefixes, and unsafe paths", () => {
    const unprefixed: MultiLangSettings = {
      defaultLocale: "en-US",
      prefixDefaultLocale: false,
      locales: [
        { code: "en-US", label: "English", dir: "ltr" },
        { code: "th-TH", label: "Thai", dir: "ltr" },
        { code: "ar-SA", label: "Arabic", dir: "rtl" }
      ]
    };
    const prefixed: MultiLangSettings = { ...unprefixed, prefixDefaultLocale: true };

    assert.equal(resolveLocaleFromPath("/article/hello", unprefixed).locale, "en-US");
    assert.equal(resolveLocaleFromPath("/en-US/article/hello", unprefixed).redirect?.statusCode, 301);
    assert.equal(resolveLocaleFromPath("/en-US/article/hello", unprefixed).redirect?.to, "/article/hello");

    assert.equal(resolveLocaleFromPath("/article/hello", prefixed).redirect?.statusCode, 302);
    assert.equal(resolveLocaleFromPath("/article/hello", prefixed).redirect?.to, "/en-US/article/hello");
    assert.equal(resolveLocaleFromPath("/en-US/article/hello", prefixed).strippedPathname, "/article/hello");

    const rtlRes = resolveLocaleFromPath("/ar-SA/news", unprefixed);
    assert.equal(rtlRes.locale, "ar-SA");
    assert.equal(rtlRes.dir, "rtl");
    assert.equal(rtlRes.strippedPathname, "/news");

    assert.equal(isReservedPrefix("/api/admin/contents"), true);
    assert.equal(isReservedPrefix("/admin"), true);
    assert.equal(isReservedPrefix("/health"), true);
    assert.equal(hasUnsafePathSegment("//evil.com"), true);
    assert.equal(hasUnsafePathSegment("/en-US/../../etc/passwd"), true);

    assert.equal(buildLocalizedPath("/article/hi", "th-TH", unprefixed), "/th-TH/article/hi");
    assert.equal(buildLocalizedPath("/api/test", "th-TH", unprefixed), "/api/test");
  });

  it("AC-4: renders SSR <html lang dir> and resolves theme translations with fallback", async () => {
    clearThemeTranslationCache();
    const dir = await mkdtemp(path.join(tmpdir(), "newsdify-ml-e2e-"));
    try {
      const localesDir = path.join(dir, "locales");
      await mkdir(localesDir, { recursive: true });
      await writeFile(path.join(localesDir, "en-US.json"), JSON.stringify({ hello: "Hello", fallback: "EN" }));
      await writeFile(path.join(localesDir, "ar-SA.json"), JSON.stringify({ hello: "مرحبا" }));

      const translations = await loadThemeTranslations(dir, "ar-SA", "en-US");
      assert.deepEqual(translations, { hello: "مرحبا", fallback: "EN" });

      const bus = createFilterBus();
      const { storage } = createInMemoryStorage();
      const mockCtx = {
        moduleId: "multilang",
        isEnabled: () => true,
        services: { get: () => undefined },
        filters: { add: (name: string, fn: (p: unknown) => Promise<unknown>) => bus.add(name, fn) }
      } as unknown as CoreModuleContext;
      registerMultiLangSsrHooks(mockCtx, storage);

      const uiCtx: UiContext = {
        kind: "content",
        type: "home",
        statusCode: 200,
        requestUrl: "/ar-SA/",
        canonicalUrl: "https://example.com/ar-SA/",
        site: { name: "Test Site" },
        seo: { title: "Home" },
        categories: [],
        data: null,
        locale: "ar-SA",
        dir: "rtl",
        translations
      };

      const resolved = await bus.apply<PublicContextResolvedPayload>("public.context.resolved", {
        ctx: uiCtx,
        themeDir: dir
      });
      assert.equal(resolved.ctx.locale, "ar-SA");
      assert.equal(resolved.ctx.dir, "rtl");

      const template = defineComponent({ render: () => h("p", translations.hello) });
      const ssrResult = await resolveTemplate(resolved.ctx, {
        theme: { templates: { home: template } },
        themeId: "starter",
        applyFilters: async <T>(hook: string, value: T): Promise<T> => bus.apply(hook, value)
      });
      assert.match(ssrResult.html, /<html lang="ar-SA" dir="rtl">/);

      const langPayload = await bus.apply<PublicHtmlLangPayload>("public.html.lang", {
        lang: "en",
        ctx: resolved.ctx
      });
      const dirPayload = await bus.apply<PublicHtmlDirPayload>("public.html.dir", {
        dir: "ltr",
        ctx: resolved.ctx
      });
      assert.equal(langPayload.lang, "ar-SA");
      assert.equal(dirPayload.dir, "rtl");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("AC-9 & AC-1: emits hreflang + x-default, localized sitemap XML, and gates live when disabled", async () => {
    let enabled = true;
    const bus = createFilterBus();
    const { storage, seedContent } = createInMemoryStorage();
    const groupId = uuidv7();
    const enId = uuidv7();
    const thId = uuidv7();
    const arId = uuidv7();

    seedContent({
      id: enId,
      type: "article",
      locale: "en-US",
      slug: "launch",
      title: "Launch",
      status: "published",
      translationGroupId: groupId
    });
    seedContent({
      id: thId,
      type: "article",
      locale: "th-TH",
      slug: "launch-th",
      title: "เปิดตัว",
      status: "published",
      translationGroupId: groupId
    });
    seedContent({
      id: arId,
      type: "article",
      locale: "ar-SA",
      slug: "launch-draft",
      title: "Draft AR",
      status: "draft",
      translationGroupId: groupId
    });

    const ctx = {
      moduleId: "multilang",
      isEnabled: () => enabled,
      filters: { add: (name: string, fn: (p: unknown) => Promise<unknown>) => bus.add(name, fn) }
    } as unknown as CoreModuleContext;
    registerMultiLangSeoHooks(ctx, storage);

    const uiCtx = {
      kind: "content",
      canonicalUrl: "https://example.com/articles/launch",
      site: { name: "Newsdify", url: "https://example.com" },
      data: { id: enId, type: "article", slug: "launch" }
    } as UiContext;

    const altResult = await bus.apply<SeoAlternateLinksPayload>("seo.alternate_links", {
      links: [],
      ctx: uiCtx
    });
    assert.deepEqual(altResult.links, [
      { hreflang: "en-US", href: "https://example.com/articles/launch" },
      { hreflang: "th-TH", href: "https://example.com/th-TH/articles/launch-th" },
      { hreflang: "x-default", href: "https://example.com/articles/launch" }
    ]);

    const sitemapPayload = await bus.apply<SeoSitemapEntriesPayload>("seo.sitemap.entries", {
      origin: "https://example.com",
      entries: [
        {
          loc: "https://example.com/articles/launch",
          locale: "en-US",
          translationGroupId: groupId
        },
        {
          loc: "https://example.com/th-TH/articles/launch-th",
          locale: "th-TH",
          translationGroupId: groupId
        }
      ]
    });
    const xml = buildSitemapXml(sitemapPayload.entries);
    assert.match(xml, /hreflang="en-US"/);
    assert.match(xml, /hreflang="th-TH"/);
    assert.match(xml, /hreflang="x-default"/);
    assert.doesNotMatch(xml, /launch-draft/);

    // Live disable gating
    enabled = false;
    const disabledAlt = await bus.apply<SeoAlternateLinksPayload>("seo.alternate_links", {
      links: [],
      ctx: uiCtx
    });
    assert.deepEqual(disabledAlt.links, []);
  });

  describe("AC-5: Admin UI i18n", () => {
    const store = new Map<string, string>();
    const docEl = { lang: "", dir: "" };

    beforeEach(() => {
      store.clear();
      docEl.lang = "";
      docEl.dir = "";
      Object.defineProperty(globalThis, "localStorage", {
        configurable: true,
        value: {
          getItem: (k: string) => store.get(k) ?? null,
          setItem: (k: string, v: string) => store.set(k, v),
          removeItem: (k: string) => store.delete(k)
        }
      });
      Object.defineProperty(globalThis, "document", {
        configurable: true,
        value: { documentElement: docEl }
      });
      setLocale("en-US");
    });

    it("switches locales, interpolates, falls back, persists, and maintains key parity", () => {
      assert.deepEqual(Object.keys(getCatalog("th-TH")).sort(), Object.keys(getCatalog("en-US")).sort());
      assert.equal(t("nav.dashboard"), "Dashboard");
      assert.equal(
        t("common.greeting", { email: "admin@example.com", role: "admin" }),
        "Signed in as admin@example.com (admin)"
      );
      assert.equal(t("missing.key.xyz"), "missing.key.xyz");

      setLocale("th-TH");
      assert.equal(locale.value, "th-TH");
      assert.equal(t("nav.dashboard"), "แดชบอร์ด");
      assert.equal(store.get(ADMIN_LOCALE_STORAGE_KEY), "th-TH");
      assert.equal(docEl.lang, "th-TH");
    });
  });
});
