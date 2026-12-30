import assert from "node:assert/strict";
import test from "node:test";
import {
  buildRobotsTxt,
  buildSitemapXml,
  escapeXml,
  registerSeoPublicRoutes
} from "../src/modules/seo/public-routes.js";
import { DEFAULT_SEO_SETTINGS } from "../src/modules/seo/types.js";
import type { CoreModuleContext } from "../src/interfaces/index.js";

test("escapeXml escapes XML special characters", () => {
  assert.equal(escapeXml(`a & b < c > d "e" 'f'`), "a &amp; b &lt; c &gt; d &quot;e&quot; &apos;f&apos;");
});

test("buildSitemapXml emits valid Sitemaps 0.9 XML with escaped URLs and alternates", () => {
  const xml = buildSitemapXml([
    { loc: "https://example.com/" },
    {
      loc: "https://example.com/articles/hello?a=1&b=2",
      lastmod: "2026-12-30T12:00:00.000Z",
      alternates: [{ hreflang: "en", href: "https://example.com/en/articles/hello" }]
    }
  ]);
  assert.match(xml, /<\?xml version="1\.0" encoding="UTF-8"\?>/);
  assert.match(xml, /xmlns:xhtml="http:\/\/www\.w3\.org\/1999\/xhtml"/);
  assert.match(xml, /<loc>https:\/\/example\.com\/<\/loc>/);
  assert.match(xml, /<loc>https:\/\/example\.com\/articles\/hello\?a=1&amp;b=2<\/loc>/);
  assert.match(xml, /<lastmod>2026-12-30T12:00:00\.000Z<\/lastmod>/);
  assert.match(xml, /<xhtml:link rel="alternate" hreflang="en" href="https:\/\/example\.com\/en\/articles\/hello" \/>/);
});

test("buildRobotsTxt appends Sitemap directive and strips CRLF", () => {
  const robots = buildRobotsTxt(DEFAULT_SEO_SETTINGS, "https://example.com\r\nEvil: 1");
  assert.match(robots, /User-agent: \*/);
  assert.match(robots, /Disallow: \/admin\//);
  assert.match(robots, /Sitemap: https:\/\/example\.comEvil: 1\/sitemap\.xml/);
  assert.equal(robots.includes("\r"), false);
});

test("buildRobotsTxt preserves existing Sitemap directive", () => {
  const robots = buildRobotsTxt(
    { ...DEFAULT_SEO_SETTINGS, robotsTxt: "User-agent: *\nSitemap: https://custom.test/map.xml" },
    "https://example.com"
  );
  assert.equal(robots, "User-agent: *\nSitemap: https://custom.test/map.xml\n");
});

test("registerSeoPublicRoutes registers /sitemap.xml and /robots.txt handlers", async () => {
  const routes = new Map<string, (req: unknown, res: unknown) => Promise<void> | void>();
  const ctx = {
    moduleId: "seo",
    siteConfig: {} as CoreModuleContext["siteConfig"],
    moduleConfig: {},
    isEnabled: () => true,
    events: { on() {} },
    filters: { add() {} },
    publicRoutes: {
      get(path: string, handler: (req: unknown, res: unknown) => Promise<void> | void) {
        routes.set(path, handler);
      },
      post() {},
      use() {}
    },
    adminRoutes: { get() {}, post() {}, put() {}, patch() {}, delete() {} },
    publicMiddlewares: { use() {} },
    services: { register() {}, get() { return undefined; } },
    logger: { info() {}, warn() {}, error() {} }
  } as unknown as CoreModuleContext;

  registerSeoPublicRoutes(ctx, null);

  assert.equal(routes.has("/sitemap.xml"), true);
  assert.equal(routes.has("/robots.txt"), true);

  const createRes = () => {
    const state = { statusCode: 200, headers: new Map<string, string>(), body: "" };
    return {
      state,
      status(code: number) {
        state.statusCode = code;
        return this;
      },
      set(name: string, value: string) {
        state.headers.set(name.toLowerCase(), value);
        return this;
      },
      type(value: string) {
        state.headers.set("content-type", value);
        return this;
      },
      send(payload: string) {
        state.body = payload;
        return this;
      }
    };
  };

  const req = { protocol: "https", get: (h: string) => (h === "host" ? "news.test" : undefined), headers: {} };

  const sitemapRes = createRes();
  await routes.get("/sitemap.xml")!(req, sitemapRes);
  assert.equal(sitemapRes.state.statusCode, 200);
  assert.equal(sitemapRes.state.headers.get("content-type"), "application/xml; charset=utf-8");
  assert.match(sitemapRes.state.body, /<loc>https:\/\/news\.test\/<\/loc>/);

  const robotsRes = createRes();
  await routes.get("/robots.txt")!(req, robotsRes);
  assert.equal(robotsRes.state.statusCode, 200);
  assert.equal(robotsRes.state.headers.get("content-type"), "text/plain; charset=utf-8");
  assert.match(robotsRes.state.body, /Sitemap: https:\/\/news\.test\/sitemap\.xml/);
});
