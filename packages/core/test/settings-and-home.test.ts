import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Request, Response } from "express";
import { SettingsController } from "../src/controllers/api/SettingsController.ts";
import type { ContentDto } from "../src/dto/content.dto.ts";
import type { UiContext } from "../src/interfaces/ui-context.ts";
import { createResolveContextMiddleware } from "../src/theme/middleware/resolve-context.middleware.ts";

function makeMockRes() {
  let statusCode = 200;
  let body: unknown = undefined;
  const res = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: unknown) {
      body = payload;
      return res;
    },
    getStatus: () => statusCode,
    getBody: () => body
  } as unknown as Response & { getStatus: () => number; getBody: () => unknown };
  return res;
}

describe("createResolveContextMiddleware home page resolution", () => {
  const baseSite = { name: "Test Site", description: "Test description" };
  const sampleArticle = {
    id: "art-1",
    type: "article",
    slug: "hello-world",
    title: "Hello World",
    status: "published"
  } as unknown as ContentDto;

  it("passes designated home page in ctx.data when findHomePage returns a page", async () => {
    const homePage = {
      id: "page-1",
      type: "page",
      slug: "home",
      title: "Welcome Home",
      excerpt: "Custom welcome excerpt",
      body: "<p>Hello</p>",
      status: "published"
    } as unknown as ContentDto;

    const middleware = createResolveContextMiddleware({
      site: baseSite,
      findHomePage: async () => homePage,
      findContentByTypeAndSlug: async () => null,
      listPublishedContent: async () => ({ items: [sampleArticle], total: 1 }),
      findTermByTaxonomyAndSlug: async () => null,
      listPublishedContentByTerm: async () => ({ items: [], total: 0 })
    });

    const req = { path: "/", query: {} } as unknown as Request & { uiContext?: UiContext };
    const res = makeMockRes();
    let nextErr: unknown;
    await new Promise<void>((resolve) => {
      middleware(req, res, (err?: unknown) => {
        nextErr = err;
        resolve();
      });
    });

    assert.equal(nextErr, undefined);
    assert.ok(req.uiContext);
    assert.equal(req.uiContext.kind, "content");
    assert.equal(req.uiContext.data, homePage);
    assert.equal(req.uiContext.seo.title, "Welcome Home");
    assert.equal(req.uiContext.seo.description, "Custom welcome excerpt");
    assert.deepEqual(
      "items" in req.uiContext ? req.uiContext.items : [],
      [sampleArticle]
    );
  });

  it("degrades gracefully to data: null when findHomePage returns null", async () => {
    const middleware = createResolveContextMiddleware({
      site: baseSite,
      findHomePage: async () => null,
      findContentByTypeAndSlug: async () => null,
      listPublishedContent: async () => ({ items: [sampleArticle], total: 1 }),
      findTermByTaxonomyAndSlug: async () => null,
      listPublishedContentByTerm: async () => ({ items: [], total: 0 })
    });

    const req = { path: "/", query: {} } as unknown as Request & { uiContext?: UiContext };
    const res = makeMockRes();
    let nextErr: unknown;
    await new Promise<void>((resolve) => {
      middleware(req, res, (err?: unknown) => {
        nextErr = err;
        resolve();
      });
    });

    assert.equal(nextErr, undefined);
    assert.ok(req.uiContext);
    assert.equal(req.uiContext.kind, "content");
    assert.equal(req.uiContext.data, null);
    assert.equal(req.uiContext.seo.title, "Test Site");
    assert.equal(req.uiContext.seo.description, "Test description");
  });
});

describe("SettingsController guards", () => {
  it("GET / returns 503 when database is unavailable", async () => {
    const controller = new SettingsController();
    controller.setDependencies({ db: undefined });

    const req = { headers: {}, cookies: {} } as unknown as Request;
    const res = makeMockRes();
    await controller.getSettings(req, res);

    assert.equal(res.getStatus(), 503);
  });

  it("PATCH / returns 403 when CSRF header is missing", async () => {
    const controller = new SettingsController();
    controller.setDependencies({ db: undefined });

    const req = {
      method: "PATCH",
      headers: {},
      cookies: {},
      body: { homePageId: null }
    } as unknown as Request;
    const res = makeMockRes();
    await controller.updateSettings(req, res);

    assert.equal(res.getStatus(), 403);
    assert.deepEqual(res.getBody(), { error: "CSRF validation failed" });
  });
});
