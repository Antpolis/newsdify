import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createSSRApp, defineComponent, h } from "vue";
import { renderToString } from "vue/server-renderer";
import {
  NEWSDIFY_UI_CONTEXT,
  UseLocale,
  UseLocaleSwitcher,
  UseT,
  type UiContext
} from "../src/ui/index.ts";

function makeCtx(overrides?: Partial<UiContext>): UiContext {
  return {
    kind: "content",
    type: "home",
    statusCode: 200,
    requestUrl: "/fr-FR/",
    canonicalUrl: "https://example.com/fr-FR/",
    site: { name: "Test" },
    seo: {},
    categories: [],
    locale: "fr-FR",
    dir: "ltr",
    locales: [
      { code: "en-US", label: "English", dir: "ltr", url: "/", isCurrent: false },
      { code: "fr-FR", label: "Français", dir: "ltr", url: "/fr-FR/", isCurrent: true }
    ],
    translations: {
      "nav.home": "Accueil",
      "greeting": "Bonjour {{name}}"
    },
    data: null,
    ...overrides
  } as UiContext;
}

describe("SDK locale helpers", () => {
  it("UseLocale, UseLocaleSwitcher, and UseT read from NEWSDIFY_UI_CONTEXT", async () => {
    let localeResult: { locale: string; dir: "ltr" | "rtl" } | null = null;
    let switcherResult: unknown[] = [];
    let tHome = "";
    let tGreeting = "";
    let tFallback = "";

    const app = createSSRApp(
      defineComponent({
        setup() {
          localeResult = UseLocale();
          switcherResult = UseLocaleSwitcher();
          const t = UseT();
          tHome = t("nav.home");
          tGreeting = t("greeting", { name: "Ada" });
          tFallback = t("missing.key");
          return () => h("span", tGreeting);
        }
      })
    );
    app.provide(NEWSDIFY_UI_CONTEXT, makeCtx());

    const html = await renderToString(app);
    assert.match(html, /Bonjour Ada/);
    assert.deepEqual(localeResult, { locale: "fr-FR", dir: "ltr" });
    assert.equal(switcherResult.length, 2);
    assert.equal(tHome, "Accueil");
    assert.equal(tGreeting, "Bonjour Ada");
    assert.equal(tFallback, "missing.key");
  });
});
