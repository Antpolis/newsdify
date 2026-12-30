import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Request, Response } from "express";
import type { CoreModuleContext } from "../src/interfaces/index.js";
import { BUILT_IN_MODULES } from "../src/modules/index.js";
import { registerSeoAdminRoutes } from "../src/modules/seo/admin-routes.js";
import {
  buildRobotsTxt,
  buildSitemapXml,
  registerSeoPublicRoutes
} from "../src/modules/seo/public-routes.js";
import { registerSeoRedirectRoutes } from "../src/modules/seo/redirects-routes.js";
import { registerSeoSsrHooks } from "../src/modules/seo/ssr-hooks.js";
import type { SeoStorage } from "../src/modules/seo/storage.js";
import {
  DEFAULT_SEO_SETTINGS,
  type SeoEntityMeta,
  type SeoGlobalSettings
} from "../src/modules/seo/types.js";
import { seoModule } from "../src/modules/seo/index.js";
import type { RedirectRepository } from "../src/repo/redirect.repo.js";
import type { HeadTag, UiContext, UiSeoMeta } from "../src/theme/index.js";

const CONTENT_ID = "01950f4b-8d5c-7000-8000-000000000001";
const TERM_ID = "01950f4b-8d5c-7000-8000-000000000002";

interface MockRes {
  statusCode: number;
  headers: Map<string, string>;
  body: unknown;
  status(code: number): MockRes;
  set(name: string, value: string): MockRes;
  type(value: string): MockRes;
  json(payload: unknown): MockRes;
  send(payload: unknown): MockRes;
}

function createMockRes(): MockRes {
  return {
    statusCode: 200,
    headers: new Map<string, string>(),
    body: undefined,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    set(name: string, value: string) {
      this.headers.set(name.toLowerCase(), value);
      return this;
    },
    type(value: string) {
      this.headers.set("content-type", value);
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
    send(payload: unknown) {
      this.body = payload;
      return this;
    }
  };
}

function createMockReq(options: {
  role?: string;
  userId?: string;
  params?: Record<string, string>;
  query?: Record<string, string>;
  body?: unknown;
  host?: string;
  protocol?: string;
}): Request {
  const host = options.host ?? "news.example.com";
  return {
    params: options.params ?? {},
    query: options.query ?? {},
    body: options.body ?? {},
    headers: { host },
    protocol: options.protocol ?? "https",
    get: (name: string) => (name.toLowerCase() === "host" ? host : undefined),
    user: options.role ? { id: options.userId ?? "u-admin", role: options.role } : undefined
  } as unknown as Request;
}

type RouteHandler = (req: Request, res: Response, next?: () => void) => Promise<void> | void;
type FilterHandler = (payload: unknown) => Promise<unknown>;

function createInMemoryRedirectRepo() {
  let seq = 1;
  const rows = new Map<string, { id: string; fromPath: string; toPath: string; statusCode: number; createdAt: Date }>();

  const repo = {
    async listAll() {
      return [...rows.values()];
    },
    async list(opts: { search?: string; page?: number; perPage?: number } = {}) {
      const search = (opts.search ?? "").toLowerCase();
      const filtered = [...rows.values()].filter(
        (r) => !search || r.fromPath.toLowerCase().includes(search) || r.toPath.toLowerCase().includes(search)
      );
      const page = opts.page ?? 1;
      const perPage = opts.perPage ?? 25;
      const total = filtered.length;
      return {
        items: filtered.slice((page - 1) * perPage, page * perPage),
        pagination: { page, perPage, total, totalPages: Math.max(1, Math.ceil(total / perPage)) }
      };
    },
    async findByFromPath(fromPath: string) {
      return [...rows.values()].find((r) => r.fromPath === fromPath) ?? null;
    },
    async getById(id: string) {
      return rows.get(id) ?? null;
    },
    async create(data: { fromPath: string; toPath: string; statusCode: number }) {
      const id = `01950f4b-8d5c-7000-8000-${String(seq++).padStart(12, "0")}`;
      const row = { id, ...data, createdAt: new Date() };
      rows.set(id, row);
      return row;
    },
    async updateById(id: string, data: Partial<{ fromPath: string; toPath: string; statusCode: number }>) {
      const existing = rows.get(id);
      if (!existing) return null;
      const updated = { ...existing, ...data };
      rows.set(id, updated);
      return updated;
    },
    async deleteById(id: string) {
      return rows.delete(id);
    }
  };

  return repo as unknown as RedirectRepository;
}

function createSeoE2EHarness(initialEnabled = true) {
  let enabled = initialEnabled;
  let globalSettings: SeoGlobalSettings = {
    ...DEFAULT_SEO_SETTINGS,
    titleTemplates: { ...DEFAULT_SEO_SETTINGS.titleTemplates },
    defaultRobots: { ...DEFAULT_SEO_SETTINGS.defaultRobots },
    identity: { ...DEFAULT_SEO_SETTINGS.identity }
  };
  const contentMeta = new Map<string, SeoEntityMeta>();
  const termMeta = new Map<string, SeoEntityMeta>();

  const storage = {
    async getGlobalSettings() {
      return globalSettings;
    },
    async saveGlobalSettings(data: SeoGlobalSettings) {
      globalSettings = data;
      return data;
    },
    async contentExists(id: string) {
      return id === CONTENT_ID;
    },
    async getContentSeo(id: string) {
      return contentMeta.get(id) ?? {};
    },
    async saveContentSeo(id: string, data: SeoEntityMeta) {
      contentMeta.set(id, data);
      return data;
    },
    async termExists(id: string) {
      return id === TERM_ID;
    },
    async getTermSeo(id: string) {
      return termMeta.get(id) ?? {};
    },
    async saveTermSeo(id: string, data: SeoEntityMeta) {
      termMeta.set(id, data);
      return data;
    }
  } as unknown as SeoStorage;

  const redirectRepo = createInMemoryRedirectRepo();
  const adminRoutes = new Map<string, RouteHandler>();
  const publicRoutes = new Map<string, RouteHandler>();
  const filters = new Map<string, FilterHandler>();
  const errors: string[] = [];

  const ctx = {
    moduleId: "seo",
    siteConfig: { domain: "news.example.com" },
    moduleConfig: {},
    isEnabled: () => enabled,
    events: { on() {} },
    filters: {
      add(name: string, handler: FilterHandler) {
        filters.set(name, handler);
      }
    },
    publicRoutes: {
      get: (p: string, h: RouteHandler) => publicRoutes.set(`GET ${p}`, h),
      post() {},
      use() {}
    },
    adminRoutes: {
      get: (p: string, h: RouteHandler) => adminRoutes.set(`GET ${p}`, h),
      post: (p: string, h: RouteHandler) => adminRoutes.set(`POST ${p}`, h),
      put: (p: string, h: RouteHandler) => adminRoutes.set(`PUT ${p}`, h),
      patch: (p: string, h: RouteHandler) => adminRoutes.set(`PATCH ${p}`, h),
      delete: (p: string, h: RouteHandler) => adminRoutes.set(`DELETE ${p}`, h)
    },
    publicMiddlewares: { use() {} },
    services: { register() {}, get: () => undefined },
    logger: {
      info() {},
      warn() {},
      error(msg: string) {
        errors.push(msg);
      },
      debug() {}
    }
  } as unknown as CoreModuleContext;

  registerSeoAdminRoutes(ctx, storage);
  registerSeoRedirectRoutes(ctx, redirectRepo);
  registerSeoSsrHooks(ctx, storage);
  registerSeoPublicRoutes(ctx, storage);

  return {
    setEnabled: (next: boolean) => {
      enabled = next;
    },
    isEnabled: () => enabled,
    adminRoutes,
    publicRoutes,
    filters,
    storage,
    redirectRepo,
    errors,
    async callAdmin(key: string, req: Request) {
      const res = createMockRes();
      if (!enabled) {
        return res.status(404).json({ error: "Module seo is disabled" });
      }
      const handler = adminRoutes.get(key);
      assert.ok(handler, `Missing admin route: ${key}`);
      await handler(req, res as unknown as Response);
      return res;
    },
    async callPublic(key: string, req: Request) {
      const res = createMockRes();
      if (!enabled) {
        return res.status(404).json({ error: "Not found" });
      }
      const handler = publicRoutes.get(key);
      assert.ok(handler, `Missing public route: ${key}`);
      await handler(req, res as unknown as Response);
      return res;
    }
  };
}

describe("SPEC-009 Issue #105: Built-in SEO Module E2E integration", () => {
  it("AC-1/AC-2/AC-3: registers module without defaultEnabled and persists global + entity SEO metadata", async () => {
    const found = BUILT_IN_MODULES.find((m) => m.id === "seo");
    assert.equal(found, seoModule);
    assert.equal("defaultEnabled" in seoModule, false);

    const harness = createSeoE2EHarness(true);

    // Save global SEO settings (admin only)
    const putSettings = await harness.callAdmin(
      "PUT /settings",
      createMockReq({
        role: "admin",
        body: {
          titleSeparator: "—",
          defaultOgImage: "https://news.example.com/default-og.png",
          defaultRobots: { noindex: false, nofollow: false },
          identity: {
            type: "Organization",
            name: "Newsdify Media",
            url: "https://news.example.com",
            logoUrl: "https://news.example.com/logo.png"
          },
          robotsTxt: "User-agent: *\nDisallow: /admin/\nDisallow: /api/"
        }
      })
    );
    assert.equal(putSettings.statusCode, 200);
    assert.equal((putSettings.body as { settings: SeoGlobalSettings }).settings.titleSeparator, "—");

    // Editor cannot write global settings (403)
    const editorPutSettings = await harness.callAdmin(
      "PUT /settings",
      createMockReq({ role: "editor", body: { titleSeparator: "|" } })
    );
    assert.equal(editorPutSettings.statusCode, 403);

    // Save per-content and per-term SEO metadata
    const putContent = await harness.callAdmin(
      "PUT /content/:contentId",
      createMockReq({
        role: "editor",
        params: { contentId: CONTENT_ID },
        body: {
          description: "Deep dive into Newsdify SEO",
          robots: { noindex: true, nofollow: true },
          twitterCard: "summary_large_image",
          twitterTitle: "Newsdify SEO Launch",
          focusKeyword: "newsdify seo"
        }
      })
    );
    assert.equal(putContent.statusCode, 200);

    const putTerm = await harness.callAdmin(
      "PUT /term/:termId",
      createMockReq({
        role: "editor",
        params: { termId: TERM_ID },
        body: { title: "Tech Category SEO" }
      })
    );
    assert.equal(putTerm.statusCode, 200);

    const getContent = await harness.callAdmin(
      "GET /content/:contentId",
      createMockReq({ role: "admin", params: { contentId: CONTENT_ID } })
    );
    assert.equal(getContent.statusCode, 200);
    assert.deepEqual((getContent.body as { seo: SeoEntityMeta }).seo.robots, {
      noindex: true,
      nofollow: true
    });
    assert.equal(harness.errors.length, 0);
  });

  it("AC-4/AC-9: renders SSR title templates, noindex/nofollow robots, OG/Twitter tags, and JSON-LD @graph", async () => {
    const harness = createSeoE2EHarness(true);

    await harness.callAdmin(
      "PUT /settings",
      createMockReq({
        role: "admin",
        body: {
          titleSeparator: "—",
          defaultOgImage: "https://news.example.com/default-og.png",
          identity: {
            type: "Organization",
            name: "Newsdify Media",
            url: "https://news.example.com"
          }
        }
      })
    );

    await harness.callAdmin(
      "PUT /content/:contentId",
      createMockReq({
        role: "editor",
        params: { contentId: CONTENT_ID },
        body: {
          description: "Article SEO description",
          robots: { noindex: true, nofollow: true },
          twitterCard: "summary_large_image",
          twitterTitle: 'Breaking "SEO" <News>'
        }
      })
    );

    const uiCtx = {
      kind: "content",
      site: { name: "Newsdify", description: "Modern CMS", url: "https://news.example.com" },
      canonicalUrl: "https://news.example.com/articles/hello-seo",
      seo: { title: "Baseline", description: "Baseline desc" },
      data: {
        id: CONTENT_ID,
        title: "Hello SEO",
        excerpt: "Excerpt",
        publishedAt: "2026-12-30T00:00:00Z"
      }
    } as UiContext;

    const seoOut = (await harness.filters.get("public.seo.meta")!({
      seo: { title: "Baseline" } as UiSeoMeta,
      ctx: uiCtx
    })) as { seo: UiSeoMeta };
    assert.equal(seoOut.seo.title, "Hello SEO — Newsdify");
    assert.equal(seoOut.seo.description, "Article SEO description");
    assert.equal(seoOut.seo.robots, "noindex, nofollow");
    assert.equal(seoOut.seo.ogImage, "https://news.example.com/default-og.png");

    const headOut = (await harness.filters.get("public.head.tags")!({
      tags: [] as HeadTag[],
      ctx: uiCtx
    })) as { tags: HeadTag[] };
    const headHtml = headOut.tags.map((t) => t.html).join("\n");
    assert.ok(headHtml.includes('property="og:site_name" content="Newsdify"'));
    assert.ok(headHtml.includes('name="twitter:card" content="summary_large_image"'));
    assert.ok(headHtml.includes("&quot;SEO&quot; &lt;News&gt;"));

    const jsonLdOut = (await harness.filters.get("public.json_ld")!({
      jsonLd: null,
      ctx: uiCtx
    })) as { jsonLd: Record<string, unknown> };
    assert.equal(jsonLdOut.jsonLd["@context"], "https://schema.org");
    const graphTypes = (jsonLdOut.jsonLd["@graph"] as Record<string, unknown>[]).map((n) => n["@type"]);
    assert.ok(graphTypes.includes("WebSite"));
    assert.ok(graphTypes.includes("Organization"));
    assert.ok(graphTypes.includes("Article"));
    assert.ok(graphTypes.includes("BreadcrumbList"));
  });

  it("AC-5: serves dynamic /sitemap.xml with XML escaping and /robots.txt", async () => {
    const harness = createSeoE2EHarness(true);

    const sitemapRes = await harness.callPublic("GET /sitemap.xml", createMockReq({}));
    assert.equal(sitemapRes.statusCode, 200);
    assert.equal(sitemapRes.headers.get("content-type"), "application/xml; charset=utf-8");
    assert.match(String(sitemapRes.body), /<loc>https:\/\/news\.example\.com\/<\/loc>/);

    const escapedXml = buildSitemapXml([
      { loc: "https://news.example.com/post?a=1&b=<tag>" }
    ]);
    assert.match(escapedXml, /a=1&amp;b=&lt;tag&gt;/);

    const robotsRes = await harness.callPublic("GET /robots.txt", createMockReq({}));
    assert.equal(robotsRes.statusCode, 200);
    assert.equal(robotsRes.headers.get("content-type"), "text/plain; charset=utf-8");
    assert.match(String(robotsRes.body), /Sitemap: https:\/\/news\.example\.com\/sitemap\.xml/);

    const customRobots = buildRobotsTxt(
      { ...DEFAULT_SEO_SETTINGS, robotsTxt: "User-agent: *\nDisallow: /private/" },
      "https://news.example.com"
    );
    assert.match(customRobots, /Disallow: \/private\//);
  });

  it("AC-6/AC-9: handles redirects CRUD and rejects open redirects and loops", async () => {
    const harness = createSeoE2EHarness(true);

    // Editor cannot mutate redirects (403)
    const editorCreate = await harness.callAdmin(
      "POST /redirects",
      createMockReq({
        role: "editor",
        body: { fromPath: "/old-page", toPath: "/new-page", statusCode: 301 }
      })
    );
    assert.equal(editorCreate.statusCode, 403);

    const created = await harness.callAdmin(
      "POST /redirects",
      createMockReq({
        role: "admin",
        body: { fromPath: "/old-page", toPath: "/new-page", statusCode: 301 }
      })
    );
    assert.equal(created.statusCode, 201);
    const id = (created.body as { redirect: { id: string } }).redirect.id;

    // Duplicate fromPath -> 409
    const dup = await harness.callAdmin(
      "POST /redirects",
      createMockReq({
        role: "admin",
        body: { fromPath: "/old-page", toPath: "/other", statusCode: 302 }
      })
    );
    assert.equal(dup.statusCode, 409);

    // Loop / cycle -> 400
    const loop = await harness.callAdmin(
      "POST /redirects",
      createMockReq({
        role: "admin",
        body: { fromPath: "/new-page", toPath: "/old-page", statusCode: 301 }
      })
    );
    assert.equal(loop.statusCode, 400);

    // Open redirect -> 400
    const open = await harness.callAdmin(
      "POST /redirects",
      createMockReq({
        role: "admin",
        body: { fromPath: "/bad", toPath: "//evil.example/phish", statusCode: 302 }
      })
    );
    assert.equal(open.statusCode, 400);

    // List & Delete
    const list = await harness.callAdmin(
      "GET /redirects",
      createMockReq({ role: "editor", query: { q: "old" } })
    );
    assert.equal(list.statusCode, 200);
    assert.equal((list.body as { items: unknown[] }).items.length, 1);

    const del = await harness.callAdmin(
      "DELETE /redirects/:id",
      createMockReq({ role: "admin", params: { id } })
    );
    assert.equal(del.statusCode, 200);
  });

  it("AC-7: disabling seo module live suppresses SSR hooks and returns 404 on module routes", async () => {
    const harness = createSeoE2EHarness(true);
    harness.setEnabled(false);

    const uiCtx = {
      kind: "content",
      site: { name: "Newsdify", description: "Modern CMS", url: "https://news.example.com" },
      canonicalUrl: "https://news.example.com/articles/hello",
      seo: { title: "Baseline" },
      data: { id: CONTENT_ID, title: "Hello" }
    } as UiContext;

    const baseline = { seo: { title: "Baseline" } as UiSeoMeta, ctx: uiCtx };
    assert.deepEqual(await harness.filters.get("public.seo.meta")!(baseline), baseline);

    assert.equal((await harness.callPublic("GET /sitemap.xml", createMockReq({}))).statusCode, 404);
    assert.equal((await harness.callPublic("GET /robots.txt", createMockReq({}))).statusCode, 404);
    assert.equal(
      (await harness.callAdmin("GET /settings", createMockReq({ role: "admin" }))).statusCode,
      404
    );
    assert.equal(
      (await harness.callAdmin("GET /redirects", createMockReq({ role: "admin" }))).statusCode,
      404
    );
  });
});
