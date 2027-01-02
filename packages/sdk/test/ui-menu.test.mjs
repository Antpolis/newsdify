import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createSSRApp, defineComponent, h } from "vue";
import { renderToString } from "vue/server-renderer";
import {
  NLink,
  NMenu,
  NEWSDIFY_UI_COMPONENTS,
  N_UI_CONTEXT,
  N_FILTER_RUNNER,
  UseMenu
} from "../dist/ui/index.js";

function makeMenuContext(overrides = {}) {
  return {
    kind: "content",
    type: "page",
    statusCode: 200,
    requestUrl: "/about",
    canonicalUrl: "/about",
    site: { name: "Test Site" },
    seo: { title: "About" },
    categories: [],
    menus: {
      main: {
        slug: "main",
        name: "Main Navigation",
        lang: null,
        items: [
          {
            id: "i-1",
            label: "Home",
            url: "/",
            type: "custom",
            target: "_self",
            children: []
          },
          {
            id: "i-2",
            label: "Company",
            url: "/company",
            type: "content",
            target: "_self",
            cssClass: "nav-company",
            children: [
              {
                id: "i-2-1",
                label: "About Us",
                url: "/about",
                type: "content",
                target: "_self",
                children: []
              },
              {
                id: "i-2-2",
                label: "Careers",
                url: "/careers",
                type: "custom",
                target: "_blank",
                cssClass: "nav-careers",
                children: []
              }
            ]
          }
        ]
      },
      "main-th-TH": {
        slug: "main-th-TH",
        name: "เมนูหลัก",
        lang: "th-TH",
        items: [
          {
            id: "th-1",
            label: "หน้าแรก",
            url: "/",
            type: "custom",
            target: "_self",
            children: []
          }
        ]
      },
      empty: {
        slug: "empty",
        name: "Empty Menu",
        lang: null,
        items: []
      }
    },
    data: null,
    ...overrides
  };
}

describe("SDK Menu & NLink target", () => {
  it("registers NMenu in NEWSDIFY_UI_COMPONENTS", () => {
    assert.ok(NEWSDIFY_UI_COMPONENTS.NMenu);
    assert.equal(NEWSDIFY_UI_COMPONENTS.NMenu, NMenu);
  });

  it("NLink supports target='_blank' with rel='noopener noreferrer' on internal paths", async () => {
    const app = createSSRApp(() =>
      h(NLink, { to: "/careers", target: "_blank" }, () => "Careers")
    );
    const html = await renderToString(app);
    assert.match(html, /href="\/careers"/);
    assert.match(html, /target="_blank"/);
    assert.match(html, /rel="noopener noreferrer"/);

    const selfApp = createSSRApp(() =>
      h(NLink, { to: "/about", target: "_self" }, () => "About")
    );
    const selfHtml = await renderToString(selfApp);
    assert.match(selfHtml, /href="\/about"/);
    assert.match(selfHtml, /target="_self"/);
    assert.doesNotMatch(selfHtml, /rel="noopener noreferrer"/);
  });

  it("UseMenu returns resolved menu, supports N_FILTER_RUNNER 'menu.resolve_slug', and falls back to base slug", async () => {
    let directResult = null;
    const DirectProbe = defineComponent({
      setup() {
        directResult = UseMenu("main");
        return () => h("div");
      }
    });
    const app1 = createSSRApp(DirectProbe);
    app1.provide(N_UI_CONTEXT, makeMenuContext());
    await renderToString(app1);
    assert.equal(directResult?.slug, "main");
    assert.equal(directResult?.items.length, 2);

    let filteredResult = null;
    const FilteredProbe = defineComponent({
      setup() {
        filteredResult = UseMenu("main");
        return () => h("div");
      }
    });
    const app2 = createSSRApp(FilteredProbe);
    app2.provide(N_UI_CONTEXT, makeMenuContext({ locale: "th-TH" }));
    app2.provide(N_FILTER_RUNNER, (name, value) => {
      if (name === "menu.resolve_slug" && value.locale) {
        return `${value.slug}-${value.locale}`;
      }
      return value.slug;
    });
    await renderToString(app2);
    assert.equal(filteredResult?.slug, "main-th-TH");

    let fallbackResult = null;
    const FallbackProbe = defineComponent({
      setup() {
        fallbackResult = UseMenu("main");
        return () => h("div");
      }
    });
    const app3 = createSSRApp(FallbackProbe);
    app3.provide(N_UI_CONTEXT, makeMenuContext({ locale: "fr-FR" }));
    app3.provide(N_FILTER_RUNNER, (name, value) => {
      if (name === "menu.resolve_slug" && value.locale) {
        return `${value.slug}-${value.locale}`;
      }
      return value.slug;
    });
    await renderToString(app3);
    assert.equal(fallbackResult?.slug, "main");

    let missingResult = "sentinel";
    const MissingProbe = defineComponent({
      setup() {
        missingResult = UseMenu("does-not-exist");
        return () => h("div");
      }
    });
    const app4 = createSSRApp(MissingProbe);
    app4.provide(N_UI_CONTEXT, makeMenuContext());
    await renderToString(app4);
    assert.equal(missingResult, null);
  });

  it("NMenu renders semantic nav/ul/li/NLink with active, active-ancestor, cssClass, and target='_blank'", async () => {
    const app = createSSRApp(() => h(NMenu, { slug: "main" }));
    app.provide(N_UI_CONTEXT, makeMenuContext({ requestUrl: "/about" }));
    const html = await renderToString(app);

    assert.match(html, /<nav class="n-menu" aria-label="Main Navigation">/);
    assert.match(html, /<ul class="n-menu__list n-menu__list--depth-1">/);
    assert.match(html, /<ul class="n-menu__list n-menu__list--depth-2">/);
    assert.match(html, /class="n-menu__item nav-company is-active-ancestor has-children"/);
    assert.match(html, /class="n-menu__item is-active"/);
    assert.match(html, /aria-current="page"/);
    assert.match(html, /class="n-menu__item nav-careers"/);
    assert.match(html, /href="\/careers"[^>]*target="_blank"[^>]*rel="noopener noreferrer"/);
  });

  it("NMenu strips active locale prefix from requestUrl for active-state detection", async () => {
    const app = createSSRApp(() => h(NMenu, { slug: "main" }));
    app.provide(
      N_UI_CONTEXT,
      makeMenuContext({
        locale: "th-TH",
        requestUrl: "/th-TH/about?ref=nav#top"
      })
    );
    const html = await renderToString(app);
    assert.match(html, /class="n-menu__item nav-company is-active-ancestor has-children"/);
    assert.match(html, /class="n-menu__item is-active"/);
    assert.match(html, /aria-current="page"/);
  });

  it("NMenu renders nothing silently for missing or empty slugs", async () => {
    const missingApp = createSSRApp(() => h(NMenu, { slug: "unknown" }));
    missingApp.provide(N_UI_CONTEXT, makeMenuContext());
    const missingHtml = await renderToString(missingApp);
    assert.equal(missingHtml, "<!---->");

    const emptyApp = createSSRApp(() => h(NMenu, { slug: "empty" }));
    emptyApp.provide(N_UI_CONTEXT, makeMenuContext());
    const emptyHtml = await renderToString(emptyApp);
    assert.equal(emptyHtml, "<!---->");
  });

  it("NMenu supports #default and #item scoped slots", async () => {
    const itemSlotApp = createSSRApp(() =>
      h(
        NMenu,
        { slug: "main" },
        {
          item: ({ item, depth, isActive }) =>
            h("span", { "data-depth": depth, "data-active": String(isActive) }, item.label)
        }
      )
    );
    itemSlotApp.provide(N_UI_CONTEXT, makeMenuContext({ requestUrl: "/about" }));
    const itemSlotHtml = await renderToString(itemSlotApp);
    assert.match(itemSlotHtml, /<span data-depth="1" data-active="false">Home<\/span>/);
    assert.match(itemSlotHtml, /<span data-depth="2" data-active="true">About Us<\/span>/);

    const defaultSlotApp = createSSRApp(() =>
      h(
        NMenu,
        { slug: "main" },
        {
          default: ({ menu, items }) =>
            h("div", { class: "custom-menu" }, `${menu.slug}:${items.length}`)
        }
      )
    );
    defaultSlotApp.provide(N_UI_CONTEXT, makeMenuContext());
    const defaultSlotHtml = await renderToString(defaultSlotApp);
    assert.match(defaultSlotHtml, /<div class="custom-menu">main:2<\/div>/);
  });
});
