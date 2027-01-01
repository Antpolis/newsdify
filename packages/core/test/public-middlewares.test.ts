import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { NextFunction, Request, Response } from "express";
import type { ContentContext, NotFoundContext, UiContext } from "../src/interfaces/ui-context.ts";
import {
  createPluginPublicMiddlewareRunner,
  createPrivateRouteGuardMiddleware,
  createRedirectMiddleware,
  type RegisteredPluginPublicMiddleware
} from "../src/theme/index.ts";

const TEST_SITE = {
  name: "Test Site",
  description: "Test description",
  url: "https://example.com"
};

function makeContentContext(overrides: Partial<ContentContext> = {}): ContentContext {
  return {
    kind: "content",
    type: "article",
    statusCode: 200,
    requestUrl: "/article/hello",
    canonicalUrl: "/article/hello",
    site: TEST_SITE,
    seo: {
      title: "Hello",
      canonicalUrl: "/article/hello",
      ogType: "article"
    },
    categories: [],
    data: {
      id: "content-1",
      type: "article",
      slug: "hello",
      title: "Hello",
      excerpt: "Summary",
      body: "<p>Body</p>",
      status: "published"
    },
    ...overrides
  };
}

function makeNotFoundContext(overrides: Partial<NotFoundContext> = {}): NotFoundContext {
  return {
    kind: "not_found",
    statusCode: 404,
    requestUrl: "/missing",
    canonicalUrl: "/missing",
    site: TEST_SITE,
    seo: {
      title: "Not Found | Test Site",
      canonicalUrl: "/missing",
      ogType: "website"
    },
    categories: [],
    data: null,
    ...overrides
  };
}

function makeMockReq(overrides: Partial<Request> & { uiContext?: UiContext } = {}): Request {
  return {
    path: "/article/hello",
    originalUrl: "/article/hello",
    ...overrides
  } as Request;
}

interface MockRes extends Response {
  redirectedTo?: { status: number; url: string };
  setHeadersMap: Record<string, string>;
  headersSent: boolean;
}

function makeMockRes(): MockRes {
  const setHeadersMap: Record<string, string> = {};
  const res: Partial<MockRes> = {
    setHeadersMap,
    headersSent: false,
    redirect(statusOrUrl: number | string, maybeUrl?: string) {
      if (typeof statusOrUrl === "number") {
        res.redirectedTo = { status: statusOrUrl, url: maybeUrl ?? "" };
      } else {
        res.redirectedTo = { status: 302, url: statusOrUrl };
      }
      res.headersSent = true;
    },
    setHeader(name: string, value: string | number | readonly string[]) {
      setHeadersMap[name.toLowerCase()] = Array.isArray(value) ? value.join(", ") : String(value);
      return res as Response;
    }
  };
  return res as MockRes;
}

function invokeMiddleware(
  mw: (req: Request, res: Response, next: NextFunction) => unknown,
  req: Request,
  res: MockRes
): Promise<{ nextCalled: boolean; nextErr?: unknown }> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (nextCalled: boolean, nextErr?: unknown) => {
      if (!settled) {
        settled = true;
        resolve({ nextCalled, nextErr });
      }
    };
    const next: NextFunction = (err?: unknown) => {
      finish(true, err);
    };
    Promise.resolve(mw(req, res, next)).then(
      () => {
        if (!settled) {
          finish(false);
        }
      },
      (err) => finish(false, err)
    );
  });
}

describe("createRedirectMiddleware", () => {
  const mw = createRedirectMiddleware();

  it("calls next when req.uiContext is missing", async () => {
    const req = makeMockReq();
    const res = makeMockRes();
    const result = await invokeMiddleware(mw, req, res);
    assert.equal(result.nextCalled, true);
    assert.equal(res.redirectedTo, undefined);
  });

  it("executes DB redirect when target is safe relative path", async () => {
    const req = makeMockReq({
      uiContext: makeNotFoundContext({
        requestUrl: "/old-slug",
        canonicalUrl: "/old-slug",
        redirect: { to: "/article/new-slug", statusCode: 301 }
      })
    });
    const res = makeMockRes();
    const result = await invokeMiddleware(mw, req, res);
    assert.equal(result.nextCalled, false);
    assert.deepEqual(res.redirectedTo, { status: 301, url: "/article/new-slug" });
  });

  it("redirects trailing slash to canonicalUrl while preserving query string", async () => {
    const req = makeMockReq({
      path: "/article/hello/",
      originalUrl: "/article/hello/?page=2",
      uiContext: makeContentContext({
        requestUrl: "/article/hello/",
        canonicalUrl: "/article/hello"
      })
    });
    const res = makeMockRes();
    const result = await invokeMiddleware(mw, req, res);
    assert.equal(result.nextCalled, false);
    assert.deepEqual(res.redirectedTo, { status: 301, url: "/article/hello?page=2" });
  });

  it("blocks unsafe redirect targets (external, protocol-relative, javascript, control chars)", async () => {
    const unsafeTargets = [
      "//evil.com/phish",
      "http://evil.com/path",
      "https://evil.com/path",
      "javascript:alert(1)",
      "/ok\r\nSet-Cookie: bad=1"
    ];

    for (const target of unsafeTargets) {
      const req = makeMockReq({
        uiContext: makeNotFoundContext({
          requestUrl: "/old",
          canonicalUrl: "/old",
          redirect: { to: target, statusCode: 302 }
        })
      });
      const res = makeMockRes();
      const result = await invokeMiddleware(mw, req, res);
      assert.equal(result.nextCalled, true, `Expected unsafe target to be blocked: ${target}`);
      assert.equal(res.redirectedTo, undefined);
    }
  });

  it("prevents redirect loop when target equals requestUrl", async () => {
    const req = makeMockReq({
      uiContext: makeNotFoundContext({
        requestUrl: "/same",
        canonicalUrl: "/same",
        redirect: { to: "/same", statusCode: 301 }
      })
    });
    const res = makeMockRes();
    const result = await invokeMiddleware(mw, req, res);
    assert.equal(result.nextCalled, true);
    assert.equal(res.redirectedTo, undefined);
  });

  it("passes through normal canonical request", async () => {
    const req = makeMockReq({
      uiContext: makeContentContext({
        requestUrl: "/article/hello",
        canonicalUrl: "/article/hello"
      })
    });
    const res = makeMockRes();
    const result = await invokeMiddleware(mw, req, res);
    assert.equal(result.nextCalled, true);
    assert.equal(res.redirectedTo, undefined);
  });
});

describe("createPrivateRouteGuardMiddleware", () => {
  it("bypasses authenticate for published content (fast path)", async () => {
    let authCalled = false;
    const mw = createPrivateRouteGuardMiddleware({
      authenticate: async () => {
        authCalled = true;
        return null;
      }
    });
    const req = makeMockReq({ uiContext: makeContentContext() });
    const res = makeMockRes();
    const result = await invokeMiddleware(mw, req, res);
    assert.equal(result.nextCalled, true);
    assert.equal(authCalled, false);
    assert.equal(req.uiContext?.kind, "content");
    assert.equal(req.uiContext?.statusCode, 200);
  });

  it("replaces unauthenticated draft with NotFoundContext (404, never 403)", async () => {
    const mw = createPrivateRouteGuardMiddleware({
      authenticate: async () => null
    });
    const req = makeMockReq({
      uiContext: makeContentContext({
        data: {
          id: "draft-1",
          type: "article",
          slug: "secret-draft",
          title: "Secret Draft",
          excerpt: "",
          body: "",
          status: "draft"
        }
      })
    });
    const res = makeMockRes();
    const result = await invokeMiddleware(mw, req, res);
    assert.equal(result.nextCalled, true);
    assert.equal(req.uiContext?.kind, "not_found");
    assert.equal(req.uiContext?.statusCode, 404);
    assert.equal(req.uiContext?.data, null);
    assert.equal(req.uiContext?.requestUrl, "/article/hello");
    assert.equal(req.uiContext?.canonicalUrl, "/article/hello");
    assert.equal(req.uiContext?.seo.title, `Not Found | ${TEST_SITE.name}`);
  });

  it("allows authorized draft and sets Cache-Control: private, no-store", async () => {
    const mw = createPrivateRouteGuardMiddleware({
      authenticate: async () => ({
        sessionId: "sess-1",
        user: { id: "u-1", email: "admin@example.com", name: "Admin", role: "admin" }
      })
    });
    const req = makeMockReq({
      uiContext: makeContentContext({
        data: {
          id: "draft-1",
          type: "article",
          slug: "secret-draft",
          title: "Secret Draft",
          excerpt: "",
          body: "",
          status: "draft"
        }
      })
    });
    const res = makeMockRes();
    const result = await invokeMiddleware(mw, req, res);
    assert.equal(result.nextCalled, true);
    assert.equal(req.uiContext?.kind, "content");
    assert.equal(res.setHeadersMap["cache-control"], "private, no-store");
  });

  it("bypasses authenticate for published content with past or null publishedAt", async () => {
    for (const publishedAt of [null, "2020-01-01T00:00:00.000Z"]) {
      let authCalled = false;
      const mw = createPrivateRouteGuardMiddleware({
        authenticate: async () => {
          authCalled = true;
          return null;
        }
      });
      const req = makeMockReq({
        uiContext: makeContentContext({
          data: {
            id: "pub-1",
            type: "article",
            slug: "pub",
            title: "Published",
            excerpt: "",
            body: "",
            status: "published",
            publishedAt
          }
        })
      });
      const res = makeMockRes();
      const result = await invokeMiddleware(mw, req, res);
      assert.equal(result.nextCalled, true);
      assert.equal(authCalled, false);
      assert.equal(req.uiContext?.kind, "content");
      assert.equal(req.uiContext?.statusCode, 200);
    }
  });

  it("returns 404 to unauthenticated visitors for future-dated published and scheduled content", async () => {
    const futureIso = new Date(Date.now() + 86_400_000).toISOString();
    const cases = [
      { status: "published", publishedAt: futureIso },
      { status: "scheduled", publishedAt: futureIso },
      { status: "scheduled", publishedAt: null }
    ];

    for (const c of cases) {
      const mw = createPrivateRouteGuardMiddleware({
        authenticate: async () => null
      });
      const req = makeMockReq({
        uiContext: makeContentContext({
          data: {
            id: "future-1",
            type: "article",
            slug: "future",
            title: "Future",
            excerpt: "",
            body: "",
            status: c.status,
            publishedAt: c.publishedAt
          }
        })
      });
      const res = makeMockRes();
      const result = await invokeMiddleware(mw, req, res);
      assert.equal(result.nextCalled, true);
      assert.equal(req.uiContext?.kind, "not_found");
      assert.equal(req.uiContext?.statusCode, 404);
      assert.equal(req.uiContext?.data, null);
    }
  });

  it("allows authenticated preview for future-dated published and scheduled content with private, no-store", async () => {
    const futureIso = new Date(Date.now() + 86_400_000).toISOString();
    for (const status of ["published", "scheduled"]) {
      const mw = createPrivateRouteGuardMiddleware({
        authenticate: async () => ({
          sessionId: "sess-1",
          user: { id: "u-1", email: "editor@example.com", name: "Editor", role: "editor" }
        })
      });
      const req = makeMockReq({
        uiContext: makeContentContext({
          data: {
            id: "future-1",
            type: "article",
            slug: "future",
            title: "Future",
            excerpt: "",
            body: "",
            status,
            publishedAt: futureIso
          }
        })
      });
      const res = makeMockRes();
      const result = await invokeMiddleware(mw, req, res);
      assert.equal(result.nextCalled, true);
      assert.equal(req.uiContext?.kind, "content");
      assert.equal(req.uiContext?.statusCode, 200);
      assert.equal(res.setHeadersMap["cache-control"], "private, no-store");
    }
  });
});

describe("createPluginPublicMiddlewareRunner", () => {
  it("runs middlewares in ascending order and allows mutating req.uiContext", async () => {
    const calls: string[] = [];
    const middlewares: RegisteredPluginPublicMiddleware[] = [
      {
        pluginId: "plugin-b",
        order: 20,
        handler: (req, _res, next) => {
          calls.push("b");
          if (req.uiContext) {
            req.uiContext.seo.title += " [B]";
          }
          next();
        }
      },
      {
        pluginId: "plugin-a",
        order: 5,
        handler: (req, _res, next) => {
          calls.push("a");
          if (req.uiContext) {
            req.uiContext.seo.title += " [A]";
          }
          next();
        }
      },
      {
        pluginId: "plugin-default",
        handler: (req, _res, next) => {
          calls.push("default");
          if (req.uiContext) {
            req.uiContext.seo.title += " [D]";
          }
          next();
        }
      }
    ];

    const runner = createPluginPublicMiddlewareRunner(() => middlewares);
    const req = makeMockReq({ uiContext: makeContentContext() });
    const res = makeMockRes();
    const result = await invokeMiddleware(runner, req, res);

    assert.equal(result.nextCalled, true);
    assert.deepEqual(calls, ["a", "default", "b"]);
    assert.equal(req.uiContext?.seo.title, "Hello [A] [D] [B]");
  });

  it("stops when a middleware short-circuits the response", async () => {
    const calls: string[] = [];
    const middlewares: RegisteredPluginPublicMiddleware[] = [
      {
        pluginId: "plugin-first",
        order: 1,
        handler: (_req, res) => {
          calls.push("first");
          res.redirect(302, "/login");
        }
      },
      {
        pluginId: "plugin-second",
        order: 2,
        handler: (_req, _res, next) => {
          calls.push("second");
          next();
        }
      }
    ];

    const runner = createPluginPublicMiddlewareRunner(() => middlewares);
    const req = makeMockReq({ uiContext: makeContentContext() });
    const res = makeMockRes();
    const result = await invokeMiddleware(runner, req, res);

    assert.equal(result.nextCalled, false);
    assert.deepEqual(calls, ["first"]);
    assert.deepEqual(res.redirectedTo, { status: 302, url: "/login" });
  });

  it("isolates sync and async errors, calls onError, and continues", async () => {
    const errors: Array<{ pluginId: string; message: string }> = [];
    const calls: string[] = [];

    const middlewares: RegisteredPluginPublicMiddleware[] = [
      {
        pluginId: "plugin-sync-err",
        order: 1,
        handler: () => {
          calls.push("sync-err");
          throw new Error("boom sync");
        }
      },
      {
        pluginId: "plugin-async-err",
        order: 2,
        handler: async () => {
          calls.push("async-err");
          throw new Error("boom async");
        }
      },
      {
        pluginId: "plugin-ok",
        order: 3,
        handler: (_req, _res, next) => {
          calls.push("ok");
          next();
        }
      }
    ];

    const runner = createPluginPublicMiddlewareRunner(
      () => middlewares,
      (pluginId, err) => {
        errors.push({ pluginId, message: err instanceof Error ? err.message : String(err) });
      }
    );
    const req = makeMockReq({ uiContext: makeContentContext() });
    const res = makeMockRes();
    const result = await invokeMiddleware(runner, req, res);

    assert.equal(result.nextCalled, true);
    assert.deepEqual(calls, ["sync-err", "async-err", "ok"]);
    assert.deepEqual(errors, [
      { pluginId: "plugin-sync-err", message: "boom sync" },
      { pluginId: "plugin-async-err", message: "boom async" }
    ]);
  });
});
