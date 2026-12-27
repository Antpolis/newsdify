import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defineComponent, h, inject, resolveComponent } from "vue";
import {
  NEWSDIFY_PAGE_CONTEXT,
  renderThemePage,
  type CompiledThemeModule,
  type PublicPageContext
} from "../src/theme/ssr.js";

function baseContext(overrides?: Partial<PublicPageContext>): PublicPageContext {
  return {
    site: { name: "Newsdify", description: "News & stories" },
    route: { kind: "article", pathname: "/article/hello", slug: "hello" },
    article: {
      title: "Hello SSR",
      slug: "hello",
      excerpt: "An intro excerpt",
      body: "<p>Article body</p>"
    },
    ...overrides
  };
}

describe("renderThemePage", () => {
  it("renders a zero-<script> template accessing globalProperties and global <NLink>", async () => {
    // Simulates a compiled `<template>`-only SFC (no setup(), no scripts)
    const ZeroScriptTemplate = {
      render(this: { article?: { title: string }; site?: { name: string } }) {
        const NLink = resolveComponent("NLink");
        return h("article", [
          h("h1", this.article?.title),
          h("span", { class: "site" }, this.site?.name),
          h(NLink, { to: "/" }, () => "Back home")
        ]);
      }
    };

    const theme: CompiledThemeModule = {
      templates: { article: ZeroScriptTemplate }
    };

    const NLinkStub = defineComponent({
      name: "NLink",
      props: { to: { type: String, required: true } },
      setup(props, { slots }) {
        return () => h("a", { href: props.to, class: "n-link" }, slots.default?.());
      }
    });

    const result = await renderThemePage({
      theme,
      themeId: "default",
      templateName: "article",
      pageContext: baseContext(),
      uiComponents: { NLink: NLinkStub }
    });

    assert.equal(result.statusCode, 200);
    assert.equal(result.templateName, "article");
    assert.match(result.html, /<h1>Hello SSR<\/h1>/);
    assert.match(result.html, /<span class="site">Newsdify<\/span>/);
    assert.match(result.html, /<a href="\/" class="n-link">Back home<\/a>/);
    assert.match(
      result.html,
      /<link rel="stylesheet" href="\/themes\/default\/theme\.css">/
    );
    assert.doesNotMatch(result.html, /<script\b/i);
  });

  it("wraps matched template in Layout.vue and supports provide/inject", async () => {
    const Layout = defineComponent({
      setup(_props, { slots }) {
        const ctx = inject(NEWSDIFY_PAGE_CONTEXT);
        return () =>
          h("div", { class: "layout" }, [
            h("header", ctx?.site.name ?? ""),
            h("main", slots.default?.())
          ]);
      }
    });
    const Home = defineComponent({
      render() {
        return h("p", "Home content");
      }
    });

    const result = await renderThemePage({
      theme: { layout: Layout, templates: { home: Home } },
      themeId: "editorial",
      templateName: "home",
      pageContext: baseContext({
        route: { kind: "home", pathname: "/" },
        article: null
      })
    });

    assert.equal(result.statusCode, 200);
    assert.match(result.html, /<div class="layout"><header>Newsdify<\/header><main><p>Home content<\/p><\/main><\/div>/);
    assert.match(
      result.html,
      /<link rel="stylesheet" href="\/themes\/editorial\/theme\.css">/
    );
  });

  it("strictly HTML-escapes <title>, <meta>, OG tags, and cssHref", async () => {
    const Simple = { render: () => h("p", "ok") };
    const result = await renderThemePage({
      theme: { templates: { article: Simple } },
      themeId: "default",
      templateName: "article",
      pageContext: baseContext(),
      seo: {
        title: `Title <script>alert("xss")</script> & 'more'`,
        description: `Desc "quoted" <img src=x>`,
        ogTitle: `OG <tag>`
      },
      cssHref: `/themes/default/theme.css" onload="alert(1)`
    });

    assert.equal(result.statusCode, 200);
    assert.doesNotMatch(result.html, /<script>/i);
    assert.match(
      result.html,
      /<title>Title &lt;script&gt;alert\(&quot;xss&quot;\)&lt;\/script&gt; &amp; &#39;more&#39;<\/title>/
    );
    assert.match(
      result.html,
      /<meta name="description" content="Desc &quot;quoted&quot; &lt;img src=x&gt;">/
    );
    assert.match(
      result.html,
      /<meta property="og:title" content="OG &lt;tag&gt;">/
    );
    assert.match(
      result.html,
      /<link rel="stylesheet" href="\/themes\/default\/theme\.css&quot; onload=&quot;alert\(1\)">/
    );
  });

  it("returns default core 404 HTML when not_found template is absent", async () => {
    const result = await renderThemePage({
      theme: { templates: {} },
      themeId: "default",
      templateName: null,
      pageContext: baseContext({
        route: { kind: "not_found", pathname: "/missing" },
        article: null
      })
    });

    assert.equal(result.statusCode, 404);
    assert.equal(result.templateName, null);
    assert.match(result.html, /404 — Page Not Found/);
  });

  it("isolates SSR errors and returns safe 500 HTML without leaking details", async () => {
    const Broken = {
      render() {
        throw new Error("SECRET_INTERNAL_STACK");
      }
    };

    const result = await renderThemePage({
      theme: { templates: { article: Broken } },
      themeId: "default",
      templateName: "article",
      pageContext: baseContext()
    });

    assert.equal(result.statusCode, 500);
    assert.ok(result.error instanceof Error);
    assert.match(result.html, /500 — Internal Server Error/);
    assert.doesNotMatch(result.html, /SECRET_INTERNAL_STACK/);
  });

  it("isolates state per request across concurrent renders", async () => {
    const ZeroScriptTemplate = {
      render(this: { article?: { title: string } }) {
        return h("h1", this.article?.title);
      }
    };
    const theme: CompiledThemeModule = {
      templates: { article: ZeroScriptTemplate }
    };

    const [resA, resB] = await Promise.all([
      renderThemePage({
        theme,
        themeId: "default",
        templateName: "article",
        pageContext: baseContext({
          article: { title: "Article A", slug: "a", body: "" }
        })
      }),
      renderThemePage({
        theme,
        themeId: "default",
        templateName: "article",
        pageContext: baseContext({
          article: { title: "Article B", slug: "b", body: "" }
        })
      })
    ]);

    assert.match(resA.html, /<h1>Article A<\/h1>/);
    assert.doesNotMatch(resA.html, /Article B/);
    assert.match(resB.html, /<h1>Article B<\/h1>/);
    assert.doesNotMatch(resB.html, /Article A/);
  });
});
