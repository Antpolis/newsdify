import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defineComponent, h, inject, resolveComponent } from "vue";
import {
  resolveTemplate,
  type CompiledThemeModule
} from "../src/theme/ssr.js";
import { getTemplateCandidates } from "../src/theme/hierarchy.js";
import { NEWSDIFY_UI_CONTEXT, type ContentContext, type NotFoundContext, type TermContext } from "../src/interfaces/ui-context.js";

function makeContentContext(
  type: string,
  slug?: string,
  overrides?: Partial<ContentContext>
): ContentContext {
  return {
    kind: "content",
    type,
    statusCode: 200,
    requestUrl: type === "home" ? "/" : `/${type}/${slug ?? ""}`,
    canonicalUrl: type === "home" ? "/" : `/${type}/${slug ?? ""}`,
    site: { name: "Newsdify", description: "News & stories" },
    seo: { title: `${type} title`, description: `${type} desc` },
    categories: [],
    data: slug
      ? {
          id: "c1",
          type,
          title: `${type} ${slug}`,
          slug,
          status: "published",
          content: "<p>Body</p>"
        }
      : null,
    ...overrides
  };
}

function makeTermContext(taxonomy: string, slug: string): TermContext {
  return {
    kind: "term",
    taxonomy,
    statusCode: 200,
    requestUrl: `/${taxonomy}/${slug}`,
    canonicalUrl: `/${taxonomy}/${slug}`,
    site: { name: "Newsdify", description: "News & stories" },
    seo: { title: `${taxonomy} ${slug}` },
    categories: [],
    data: { id: "t1", taxonomy, name: slug, slug },
    items: [],
    pagination: { page: 1, perPage: 10, total: 0, totalPages: 0 }
  };
}

function makeNotFoundContext(): NotFoundContext {
  return {
    kind: "not_found",
    statusCode: 404,
    requestUrl: "/missing",
    canonicalUrl: "/missing",
    site: { name: "Newsdify", description: "News & stories" },
    seo: { title: "Not Found | Newsdify" },
    categories: [],
    data: null
  };
}

describe("getTemplateCandidates (UiContext)", () => {
  it("builds candidates for home, content types, terms, and not_found", () => {
    assert.deepEqual(getTemplateCandidates(makeContentContext("home")), ["home", "index"]);
    assert.deepEqual(getTemplateCandidates(makeContentContext("article", "hello")), [
      "article-hello",
      "article",
      "index"
    ]);
    assert.deepEqual(getTemplateCandidates(makeContentContext("page", "about")), [
      "page-about",
      "page",
      "index"
    ]);
    assert.deepEqual(getTemplateCandidates(makeContentContext("review", "iphone")), [
      "review-iphone",
      "review",
      "index"
    ]);
    assert.deepEqual(getTemplateCandidates(makeContentContext("review")), [
      "review",
      "index"
    ]);
    assert.deepEqual(getTemplateCandidates(makeTermContext("category", "tech")), [
      "category-tech",
      "category",
      "archive",
      "index"
    ]);
    assert.deepEqual(getTemplateCandidates(makeTermContext("tag", "vue")), [
      "tag-vue",
      "tag",
      "archive",
      "index"
    ]);
    assert.deepEqual(getTemplateCandidates(makeTermContext("series", "deep-dives")), [
      "series-deep-dives",
      "series",
      "archive",
      "index"
    ]);
    assert.deepEqual(getTemplateCandidates(makeNotFoundContext()), ["404"]);
  });
});

describe("resolveTemplate", () => {
  const simple = (label: string) =>
    defineComponent({
      setup() {
        const ctx = inject(NEWSDIFY_UI_CONTEXT);
        return () => h("div", { class: label }, ctx?.seo.title ?? label);
      }
    });

  it("renders home, article, page, custom content type, category, tag, and custom taxonomy", async () => {
    const theme: CompiledThemeModule = {
      templates: {
        home: simple("tpl-home"),
        article: simple("tpl-article"),
        page: simple("tpl-page"),
        review: simple("tpl-review"),
        category: simple("tpl-category"),
        tag: simple("tpl-tag"),
        series: simple("tpl-series"),
        index: simple("tpl-index")
      }
    };

    const cases: Array<[ContentContext | TermContext, string]> = [
      [makeContentContext("home"), "home"],
      [makeContentContext("article", "hello"), "article"],
      [makeContentContext("page", "about"), "page"],
      [makeContentContext("review", "iphone"), "review"],
      [makeTermContext("category", "tech"), "category"],
      [makeTermContext("tag", "vue"), "tag"],
      [makeTermContext("series", "deep-dives"), "series"]
    ];

    for (const [ctx, expected] of cases) {
      const result = await resolveTemplate(ctx, { theme, themeId: "default" });
      assert.equal(result.statusCode, 200);
      assert.equal(result.templateName, expected);
      assert.match(result.html, new RegExp(`class="tpl-${expected}"`));
    }
  });

  it("returns safe 404 HTML when 404 template is absent", async () => {
    const result = await resolveTemplate(makeNotFoundContext(), {
      theme: { templates: { index: simple("tpl-index") } },
      themeId: "default"
    });
    assert.equal(result.statusCode, 404);
    assert.equal(result.templateName, null);
    assert.match(result.html, /404 — Page Not Found/);
  });

  it("returns safe 500 HTML on render error", async () => {
    const Broken = defineComponent({
      render() {
        throw new Error("BOOM_SECRET");
      }
    });
    const result = await resolveTemplate(makeContentContext("article", "boom"), {
      theme: { templates: { article: Broken } },
      themeId: "default"
    });
    assert.equal(result.statusCode, 500);
    assert.equal(result.templateName, "article");
    assert.ok(result.error instanceof Error);
    assert.match(result.html, /500 — Internal Server Error/);
    assert.doesNotMatch(result.html, /BOOM_SECRET/);
  });
});
