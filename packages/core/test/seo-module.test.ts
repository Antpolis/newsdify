import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Request, Response } from "express";
import type { CoreModuleContext } from "../src/interfaces/index.js";
import { BUILT_IN_MODULES } from "../src/modules/index.js";
import { registerSeoAdminRoutes } from "../src/modules/seo/admin-routes.js";
import {
  DEFAULT_SEO_SETTINGS,
  isSafeSeoUrl,
  mergeSeoGlobalSettings,
  seoModule,
  validateSeoEntityMeta,
  validateSeoGlobalSettings,
  type SeoEntityMeta,
  type SeoGlobalSettings
} from "../src/modules/seo/index.js";
import type { SeoStorage } from "../src/modules/seo/storage.js";

const VALID_UUID = "01950f4b-8d5c-7000-8000-000000000001";
const MISSING_UUID = "01950f4b-8d5c-7000-8000-000000000099";

interface MockRes {
  statusCode: number;
  body: unknown;
  status(code: number): MockRes;
  json(payload: unknown): MockRes;
}

function createMockRes(): MockRes {
  return {
    statusCode: 200,
    body: undefined,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    }
  };
}

function createMockReq(options: {
  role?: string;
  userId?: string;
  params?: Record<string, string>;
  body?: unknown;
}): Request {
  return {
    params: options.params ?? {},
    body: options.body ?? {},
    user: options.role ? { id: options.userId ?? "u-1", role: options.role } : undefined
  } as unknown as Request;
}

type RouteHandler = (req: Request, res: Response) => Promise<void> | void;

function setupRouteHarness(storage: SeoStorage | null) {
  const routes = new Map<string, RouteHandler>();
  const ctx = {
    moduleId: "seo",
    siteConfig: { domain: "example.com" },
    moduleConfig: {},
    isEnabled: () => true,
    events: { on() {} },
    filters: { add() {} },
    publicRoutes: { get() {}, post() {}, use() {} },
    adminRoutes: {
      get: (p: string, h: RouteHandler) => routes.set(`GET ${p}`, h),
      post: (p: string, h: RouteHandler) => routes.set(`POST ${p}`, h),
      put: (p: string, h: RouteHandler) => routes.set(`PUT ${p}`, h),
      patch: (p: string, h: RouteHandler) => routes.set(`PATCH ${p}`, h),
      delete: (p: string, h: RouteHandler) => routes.set(`DELETE ${p}`, h)
    },
    publicMiddlewares: { use() {} },
    services: { register() {}, get: () => undefined },
    logger: { info() {}, warn() {}, error() {}, debug() {} }
  } as unknown as CoreModuleContext;

  registerSeoAdminRoutes(ctx, storage);
  return routes;
}

function createInMemoryStorage(): SeoStorage {
  let globalSettings: SeoGlobalSettings = {
    ...DEFAULT_SEO_SETTINGS,
    titleTemplates: { ...DEFAULT_SEO_SETTINGS.titleTemplates },
    defaultRobots: { ...DEFAULT_SEO_SETTINGS.defaultRobots },
    identity: { ...DEFAULT_SEO_SETTINGS.identity }
  };
  const contentMeta = new Map<string, SeoEntityMeta>();
  const termMeta = new Map<string, SeoEntityMeta>();

  return {
    async getGlobalSettings() {
      return globalSettings;
    },
    async saveGlobalSettings(data: SeoGlobalSettings) {
      globalSettings = data;
      return data;
    },
    async contentExists(id: string) {
      return id === VALID_UUID;
    },
    async getContentSeo(id: string) {
      return contentMeta.get(id) ?? {};
    },
    async saveContentSeo(id: string, data: SeoEntityMeta) {
      contentMeta.set(id, data);
      return data;
    },
    async termExists(id: string) {
      return id === VALID_UUID;
    },
    async getTermSeo(id: string) {
      return termMeta.get(id) ?? {};
    },
    async saveTermSeo(id: string, data: SeoEntityMeta) {
      termMeta.set(id, data);
      return data;
    }
  } as unknown as SeoStorage;
}

describe("SPEC-009 Issue #99: SEO module scaffold, validation, and Admin APIs", () => {
  it("registers seoModule in BUILT_IN_MODULES without defaultEnabled", () => {
    const found = BUILT_IN_MODULES.find((m) => m.id === "seo");
    assert.ok(found);
    assert.equal(found, seoModule);
    assert.equal("defaultEnabled" in seoModule, false);
  });

  it("validates safe SEO URLs and rejects dangerous schemes", () => {
    assert.equal(isSafeSeoUrl("https://example.com/post"), true);
    assert.equal(isSafeSeoUrl("http://example.com/img.png"), true);
    assert.equal(isSafeSeoUrl("/uploads/og.png"), true);
    assert.equal(isSafeSeoUrl(""), true);

    assert.equal(isSafeSeoUrl("javascript:alert(1)"), false);
    assert.equal(isSafeSeoUrl("data:text/html,<script>alert(1)</script>"), false);
    assert.equal(isSafeSeoUrl("vbscript:msgbox(1)"), false);
    assert.equal(isSafeSeoUrl("//evil.example/path"), false);
    assert.equal(isSafeSeoUrl("https://example.com/\nfoo"), false);
  });

  it("validates SeoGlobalSettings payloads", () => {
    const ok = validateSeoGlobalSettings({
      titleSeparator: "—",
      defaultOgImage: "/og.png",
      defaultRobots: { noindex: false, nofollow: true },
      identity: { type: "Person", name: "Jane Doe", url: "https://example.com" }
    });
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(ok.data.titleSeparator, "—");
      assert.equal(ok.data.identity.type, "Person");
    }

    const bad = validateSeoGlobalSettings({
      defaultOgImage: "javascript:alert(1)",
      identity: { type: "Invalid" }
    });
    assert.equal(bad.ok, false);
    if (!bad.ok) {
      assert.ok(bad.details?.defaultOgImage);
      assert.ok(bad.details?.["identity.type"]);
    }
  });

  it("validates SeoEntityMeta payloads", () => {
    const ok = validateSeoEntityMeta({
      title: "Custom Title",
      description: "Meta description",
      canonicalUrl: "https://example.com/canonical",
      robots: { noindex: true, nofollow: false },
      twitterCard: "summary_large_image",
      focusKeyword: "newsdify"
    });
    assert.equal(ok.ok, true);

    const bad = validateSeoEntityMeta({
      canonicalUrl: "data:text/html,hi",
      twitterImage: "javascript:void(0)",
      twitterCard: "app"
    });
    assert.equal(bad.ok, false);
    if (!bad.ok) {
      assert.ok(bad.details?.canonicalUrl);
      assert.ok(bad.details?.twitterImage);
      assert.ok(bad.details?.twitterCard);
    }
  });

  it("merges partial stored global settings with defaults", () => {
    const merged = mergeSeoGlobalSettings({ titleSeparator: "·" });
    assert.equal(merged.titleSeparator, "·");
    assert.equal(merged.titleTemplates.article, DEFAULT_SEO_SETTINGS.titleTemplates.article);
    assert.deepEqual(merged.defaultRobots, { noindex: false, nofollow: false });
  });

  it("enforces RBAC on GET/PUT /settings", async () => {
    const routes = setupRouteHarness(createInMemoryStorage());

    const getEditor = createMockRes();
    await routes.get("GET /settings")!(createMockReq({ role: "editor" }), getEditor as unknown as Response);
    assert.equal(getEditor.statusCode, 200);

    const getAuthor = createMockRes();
    await routes.get("GET /settings")!(createMockReq({ role: "author" }), getAuthor as unknown as Response);
    assert.equal(getAuthor.statusCode, 403);

    const putEditor = createMockRes();
    await routes.get("PUT /settings")!(
      createMockReq({ role: "editor", body: { titleSeparator: "-" } }),
      putEditor as unknown as Response
    );
    assert.equal(putEditor.statusCode, 403);

    const putAdminBad = createMockRes();
    await routes.get("PUT /settings")!(
      createMockReq({ role: "admin", body: { defaultOgImage: "javascript:alert(1)" } }),
      putAdminBad as unknown as Response
    );
    assert.equal(putAdminBad.statusCode, 400);

    const putAdminOk = createMockRes();
    await routes.get("PUT /settings")!(
      createMockReq({ role: "admin", body: { titleSeparator: "-" } }),
      putAdminOk as unknown as Response
    );
    assert.equal(putAdminOk.statusCode, 200);
    assert.equal((putAdminOk.body as { settings: SeoGlobalSettings }).settings.titleSeparator, "-");
  });

  it("validates UUID, RBAC, and 404 on content & term SEO routes", async () => {
    const routes = setupRouteHarness(createInMemoryStorage());

    const badUuid = createMockRes();
    await routes.get("GET /content/:contentId")!(
      createMockReq({ role: "editor", params: { contentId: "not-a-uuid" } }),
      badUuid as unknown as Response
    );
    assert.equal(badUuid.statusCode, 400);

    const missingContent = createMockRes();
    await routes.get("GET /content/:contentId")!(
      createMockReq({ role: "editor", params: { contentId: MISSING_UUID } }),
      missingContent as unknown as Response
    );
    assert.equal(missingContent.statusCode, 404);

    const putContent = createMockRes();
    await routes.get("PUT /content/:contentId")!(
      createMockReq({
        role: "editor",
        params: { contentId: VALID_UUID },
        body: { title: "Hello SEO", focusKeyword: "seo" }
      }),
      putContent as unknown as Response
    );
    assert.equal(putContent.statusCode, 200);

    const getContent = createMockRes();
    await routes.get("GET /content/:contentId")!(
      createMockReq({ role: "admin", params: { contentId: VALID_UUID } }),
      getContent as unknown as Response
    );
    assert.equal(getContent.statusCode, 200);
    assert.equal((getContent.body as { seo: SeoEntityMeta }).seo.title, "Hello SEO");

    const missingTerm = createMockRes();
    await routes.get("PUT /term/:termId")!(
      createMockReq({ role: "editor", params: { termId: MISSING_UUID }, body: { title: "T" } }),
      missingTerm as unknown as Response
    );
    assert.equal(missingTerm.statusCode, 404);

    const putTerm = createMockRes();
    await routes.get("PUT /term/:termId")!(
      createMockReq({ role: "editor", params: { termId: VALID_UUID }, body: { title: "Term SEO" } }),
      putTerm as unknown as Response
    );
    assert.equal(putTerm.statusCode, 200);
  });
});
