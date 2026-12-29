import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  getTemplateCandidates,
  isSafeRedirectTarget,
  matchTemplateName as resolveTemplate
} from "../src/theme/hierarchy.js";
import { createDefaultUrlPatternRegistry } from "../src/theme/url-pattern-registry.js";

describe("getTemplateCandidates / resolveTemplate", () => {
  it("resolves home hierarchy: home -> index", () => {
    const route = { kind: "home" as const, pathname: "/" };
    assert.deepEqual(getTemplateCandidates(route), ["home", "index"]);
    assert.equal(resolveTemplate(["home", "index"], route), "home");
    assert.equal(resolveTemplate(["index"], route), "index");
    assert.equal(resolveTemplate(["article"], route), null);
  });

  it("resolves category hierarchy: category-<slug> -> category -> archive -> index", () => {
    const route = {
      kind: "category" as const,
      taxonomy: "category",
      slug: "tech",
      pathname: "/category/tech"
    };
    assert.deepEqual(getTemplateCandidates(route), [
      "category-tech",
      "category",
      "archive",
      "index"
    ]);
    assert.equal(
      resolveTemplate(["category-tech", "category", "archive", "index"], route),
      "category-tech"
    );
    assert.equal(
      resolveTemplate(["category", "archive", "index"], route),
      "category"
    );
    assert.equal(resolveTemplate(["archive", "index"], route), "archive");
    assert.equal(resolveTemplate(["index"], route), "index");
  });

  it("generalizes taxonomy hierarchy for non-category taxonomies", () => {
    const route = {
      kind: "category" as const,
      taxonomy: "tag",
      slug: "vue",
      pathname: "/tag/vue"
    };
    assert.deepEqual(getTemplateCandidates(route), [
      "tag-vue",
      "tag",
      "archive",
      "index"
    ]);
  });

  it("resolves article hierarchy without single- prefix: article-<slug> -> article -> index", () => {
    const route = {
      kind: "article" as const,
      type: "article",
      slug: "hello-world",
      pathname: "/article/hello-world"
    };
    assert.deepEqual(getTemplateCandidates(route), [
      "article-hello-world",
      "article",
      "index"
    ]);
    assert.equal(
      resolveTemplate(["single-article", "article", "index"], route),
      "article"
    );
    assert.equal(
      resolveTemplate(["article-hello-world", "article", "index"], route),
      "article-hello-world"
    );
    assert.equal(resolveTemplate(["index"], route), "index");
  });

  it("resolves page hierarchy and generalizes custom content types", () => {
    const pageRoute = {
      kind: "page" as const,
      type: "page",
      slug: "about",
      pathname: "/about"
    };
    assert.deepEqual(getTemplateCandidates(pageRoute), [
      "page-about",
      "page",
      "index"
    ]);
    assert.equal(
      resolveTemplate(["page-about", "page", "index"], pageRoute),
      "page-about"
    );
    assert.equal(resolveTemplate(["page", "index"], pageRoute), "page");

    const eventRoute = {
      kind: "article" as const,
      type: "event",
      slug: "launch",
      pathname: "/event/launch"
    };
    assert.deepEqual(getTemplateCandidates(eventRoute), [
      "event-launch",
      "event",
      "index"
    ]);
  });

  it("resolves not_found to 404 or null when absent", () => {
    const route = { kind: "not_found" as const, pathname: "/a/b/c" };
    assert.deepEqual(getTemplateCandidates(route), ["404"]);
    assert.equal(resolveTemplate(["404", "index"], route), "404");
    assert.equal(resolveTemplate(["index"], route), null);
  });

  it("applies theme.template_hierarchy filter dynamically", () => {
    const route = {
      kind: "article" as const,
      type: "article",
      slug: "breaking",
      pathname: "/article/breaking"
    };
    const resolved = resolveTemplate(
      ["article", "special-breaking", "index"],
      route,
      ({ candidates, route: r }) => ({
        candidates: ["special-breaking", ...candidates],
        route: r
      })
    );
    assert.equal(resolved, "special-breaking");
  });
});

describe("createDefaultUrlPatternRegistry", () => {
  it("matches /, /category/:slug, /article/:slug, /:slug, and null for unknown", () => {
    const registry = createDefaultUrlPatternRegistry();
    assert.deepEqual(registry.match("/"), {
      kind: "content",
      type: "home",
      pattern: "/",
      params: {}
    });
    assert.deepEqual(registry.match("/?page=2"), {
      kind: "content",
      type: "home",
      pattern: "/",
      params: {}
    });
    assert.deepEqual(registry.match("/category/tech/"), {
      kind: "term",
      taxonomy: "category",
      pattern: "/category/:slug",
      params: { slug: "tech" }
    });
    assert.deepEqual(registry.match("/article/hello-world"), {
      kind: "content",
      type: "article",
      pattern: "/article/:slug",
      params: { slug: "hello-world" }
    });
    assert.deepEqual(registry.match("/about-us"), {
      kind: "content",
      type: "page",
      pattern: "/:slug",
      params: { slug: "about-us" }
    });
    assert.equal(registry.match("/deep/nested/unknown"), null);
  });
});

describe("isSafeRedirectTarget", () => {
  it("allows relative single-slash paths and explicit http(s) URLs", () => {
    assert.equal(isSafeRedirectTarget("/new-path"), true);
    assert.equal(isSafeRedirectTarget("/article/hello?ref=1"), true);
    assert.equal(isSafeRedirectTarget("https://example.com/page"), true);
    assert.equal(isSafeRedirectTarget("http://example.com/page"), true);
  });

  it("rejects open redirects, unsafe schemes, control chars, and malformed targets", () => {
    assert.equal(isSafeRedirectTarget("//evil.com"), false);
    assert.equal(isSafeRedirectTarget("/\\evil.com"), false);
    assert.equal(isSafeRedirectTarget("javascript:alert(1)"), false);
    assert.equal(isSafeRedirectTarget("JaVaScRiPt:alert(1)"), false);
    assert.equal(isSafeRedirectTarget("  javascript:alert(1)"), false);
    assert.equal(isSafeRedirectTarget("data:text/html,<script>alert(1)</script>"), false);
    assert.equal(isSafeRedirectTarget("vbscript:msgbox(1)"), false);
    assert.equal(isSafeRedirectTarget("/ok\r\nSet-Cookie: evil=1"), false);
    assert.equal(isSafeRedirectTarget(""), false);
    assert.equal(isSafeRedirectTarget("   "), false);
  });
});
