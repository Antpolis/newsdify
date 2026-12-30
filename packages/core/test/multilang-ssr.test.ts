import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { defineComponent, h } from "vue";
import {
  clearThemeTranslationCache,
  loadThemeTranslations,
  registerMultiLangSsrHooks,
  type PublicContextResolvedPayload,
  type PublicHtmlDirPayload,
  type PublicHtmlLangPayload
} from "../src/modules/multilang/ssr-hooks.js";
import type { MultiLangStorage } from "../src/modules/multilang/storage.js";
import { resolveTemplate } from "../src/theme/ssr.js";
import type { CoreModuleContext, UiContext } from "../src/interfaces/index.js";

function createBaseCtx(overrides?: Partial<UiContext>): UiContext {
  return {
    kind: "content",
    type: "home",
    statusCode: 200,
    requestUrl: "/",
    canonicalUrl: "https://example.com/",
    site: { name: "Test Site" },
    seo: { title: "Home" },
    categories: [],
    data: null,
    ...overrides
  } as UiContext;
}

describe("SSR <html lang dir> emission", () => {
  it("emits escaped lang and dir attributes from public.html.lang and public.html.dir", async () => {
    const template = defineComponent({
      render() {
        return h("p", "Hello");
      }
    });
    const ctx = createBaseCtx({ locale: "ar-SA", dir: "rtl" });
    const result = await resolveTemplate(ctx, {
      theme: { templates: { home: template } },
      themeId: "starter",
      applyFilters: async <T>(hook: string, value: T): Promise<T> => {
        if (hook === "public.html.lang") {
          return { ...(value as object), lang: 'ar"SA' } as T;
        }
        if (hook === "public.html.dir") {
          return { ...(value as object), dir: "rtl" } as T;
        }
        return value;
      }
    });
    assert.equal(result.statusCode, 200);
    assert.match(result.html, /<html lang="ar&quot;SA" dir="rtl">/);
  });

  it("defaults to lang=en and dir=ltr when no locale is set", async () => {
    const template = defineComponent({
      render() {
        return h("p", "Hello");
      }
    });
    const result = await resolveTemplate(createBaseCtx(), {
      theme: { templates: { home: template } },
      themeId: "starter"
    });
    assert.match(result.html, /<html lang="en" dir="ltr">/);
  });

  it("emits lang and dir on default 404 HTML when template is missing", async () => {
    const result = await resolveTemplate(
      createBaseCtx({ kind: "not_found", statusCode: 404, locale: "fr-FR", dir: "ltr" }),
      {
        theme: { templates: {} },
        themeId: "starter"
      }
    );
    assert.equal(result.statusCode, 404);
    assert.match(result.html, /<html lang="fr-FR" dir="ltr">/);
  });
});

describe("multilang SSR hooks", () => {
  it("loads theme translations with fallback to defaultLocale and blocks path traversal", async () => {
    clearThemeTranslationCache();
    const dir = await mkdtemp(path.join(tmpdir(), "newsdify-i18n-"));
    try {
      const localesDir = path.join(dir, "locales");
      await mkdir(localesDir, { recursive: true });
      await writeFile(
        path.join(localesDir, "en-US.json"),
        JSON.stringify({ greeting: "Hello", onlyEn: "English" })
      );
      await writeFile(
        path.join(localesDir, "fr-FR.json"),
        JSON.stringify({ greeting: "Bonjour" })
      );

      const fr = await loadThemeTranslations(dir, "fr-FR", "en-US");
      assert.deepEqual(fr, { greeting: "Bonjour", onlyEn: "English" });

      const traversal = await loadThemeTranslations(dir, "../../etc/passwd", "en-US");
      assert.deepEqual(traversal, { greeting: "Hello", onlyEn: "English" });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("registers public.context.resolved, public.html.lang, and public.html.dir", async () => {
    const handlers = new Map<string, (payload: unknown) => Promise<unknown>>();
    const mockCtx = {
      isEnabled: () => true,
      services: { get: () => undefined },
      filters: {
        add: <T>(name: string, fn: (p: T) => Promise<T>) => {
          handlers.set(name, fn as (payload: unknown) => Promise<unknown>);
        }
      }
    } as unknown as CoreModuleContext;

    const mockStorage = {
      getSettings: async () => ({
        defaultLocale: "en-US",
        prefixDefaultLocale: false,
        locales: [
          { code: "en-US", label: "English", dir: "ltr" as const },
          { code: "ar-SA", label: "العربية", dir: "rtl" as const }
        ]
      }),
      getTranslationsByGroup: async () => [
        { id: "1", locale: "en-US", slug: "hello" },
        { id: "2", locale: "ar-SA", slug: "marhaba" }
      ]
    } as unknown as MultiLangStorage;

    registerMultiLangSsrHooks(mockCtx, mockStorage);

    const resolveHook = handlers.get("public.context.resolved")!;
    const resolved = (await resolveHook({
      locale: "ar-SA",
      ctx: createBaseCtx({
        kind: "content",
        type: "article",
        data: { id: "2", slug: "marhaba", title: "مرحبا", translationGroupId: "grp-1" } as never
      })
    })) as PublicContextResolvedPayload;

    assert.equal(resolved.ctx.locale, "ar-SA");
    assert.equal(resolved.ctx.dir, "rtl");
    assert.equal(resolved.ctx.locales?.length, 2);
    assert.equal(resolved.ctx.locales?.[0]?.url, "/hello");
    assert.equal(resolved.ctx.locales?.[1]?.url, "/ar-SA/marhaba");
    assert.equal(resolved.ctx.locales?.[1]?.isCurrent, true);

    const langHook = handlers.get("public.html.lang")!;
    const langResult = (await langHook({
      lang: "en",
      ctx: resolved.ctx
    })) as PublicHtmlLangPayload;
    assert.equal(langResult.lang, "ar-SA");

    const dirHook = handlers.get("public.html.dir")!;
    const dirResult = (await dirHook({
      dir: "ltr",
      ctx: resolved.ctx
    })) as PublicHtmlDirPayload;
    assert.equal(dirResult.dir, "rtl");
  });
});
