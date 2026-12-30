import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { v7 as uuidv7 } from "uuid";
import type { CoreModuleContext } from "../src/interfaces/index.js";
import {
  detectRedirectLoop,
  registerSeoRedirectRoutes,
  validateRedirectInput
} from "../src/modules/seo/redirects-routes.js";
import type { RedirectRecord, RedirectRepository } from "../src/repo/redirect.repo.js";

type RouteHandler = (req: Record<string, unknown>, res: MockRes) => Promise<void> | void;

class MockRes {
  statusCode = 200;
  body: unknown;

  status(code: number): this {
    this.statusCode = code;
    return this;
  }

  json(payload: unknown): this {
    this.body = payload;
    return this;
  }
}

function createInMemoryRepo(seed: RedirectRecord[] = []): RedirectRepository {
  const rows = [...seed];
  return {
    async list(options?: { search?: string; page?: number; perPage?: number }) {
      const search = options?.search?.trim().toLowerCase();
      const filtered = search
        ? rows.filter(
            (r) =>
              r.fromPath.toLowerCase().includes(search) || r.toPath.toLowerCase().includes(search)
          )
        : rows;
      const page = options?.page ?? 1;
      const perPage = options?.perPage ?? 25;
      const start = (page - 1) * perPage;
      return {
        items: filtered.slice(start, start + perPage),
        pagination: {
          page,
          perPage,
          total: filtered.length,
          totalPages: Math.max(1, Math.ceil(filtered.length / perPage))
        }
      };
    },
    async listAll() {
      return [...rows];
    },
    async findByFromPath(fromPath: string) {
      return rows.find((r) => r.fromPath === fromPath) ?? null;
    },
    async getById(id: string) {
      return rows.find((r) => r.id === id) ?? null;
    },
    async create(input: Partial<RedirectRecord>) {
      const row: RedirectRecord = {
        id: uuidv7(),
        fromPath: input.fromPath!,
        toPath: input.toPath!,
        statusCode: input.statusCode!,
        createdAt: new Date()
      };
      rows.push(row);
      return row;
    },
    async updateById(id: string, input: Partial<RedirectRecord>) {
      const row = rows.find((r) => r.id === id);
      if (!row) return null;
      if (input.fromPath !== undefined) row.fromPath = input.fromPath;
      if (input.toPath !== undefined) row.toPath = input.toPath;
      if (input.statusCode !== undefined) row.statusCode = input.statusCode;
      return row;
    },
    async deleteById(id: string) {
      const idx = rows.findIndex((r) => r.id === id);
      if (idx === -1) return false;
      rows.splice(idx, 1);
      return true;
    }
  } as unknown as RedirectRepository;
}

function createMockCtx() {
  const routes = new Map<string, RouteHandler>();
  const adminRoutes = {
    get: (path: string, handler: RouteHandler) => routes.set(`GET ${path}`, handler),
    post: (path: string, handler: RouteHandler) => routes.set(`POST ${path}`, handler),
    put: (path: string, handler: RouteHandler) => routes.set(`PUT ${path}`, handler),
    delete: (path: string, handler: RouteHandler) => routes.set(`DELETE ${path}`, handler)
  };
  const ctx = {
    moduleId: "seo",
    adminRoutes,
    logger: {
      info: () => {},
      warn: () => {},
      error: () => {},
      debug: () => {}
    }
  } as unknown as CoreModuleContext;
  return { ctx, routes };
}

describe("validateRedirectInput", () => {
  it("accepts valid relative and https targets and normalizes fromPath", () => {
    const res1 = validateRedirectInput({ fromPath: "/old-post/", toPath: "/new-post" });
    assert.equal(res1.ok, true);
    if (res1.ok) {
      assert.equal(res1.data.fromPath, "/old-post");
      assert.equal(res1.data.toPath, "/new-post");
      assert.equal(res1.data.statusCode, 301);
    }

    const res2 = validateRedirectInput({
      fromPath: "/external",
      toPath: "https://example.com/target",
      statusCode: 302
    });
    assert.equal(res2.ok, true);
  });

  it("rejects reserved prefixes", () => {
    for (const prefix of ["/api/users", "/admin", "/health", "/ready", "/themes/x", "/uploads/a"]) {
      const res = validateRedirectInput({ fromPath: prefix, toPath: "/home" });
      assert.equal(res.ok, false);
      if (!res.ok) assert.equal(res.code, "RESERVED_PATH");
    }
  });

  it("rejects open redirects and unsafe schemes", () => {
    for (const bad of ["javascript:alert(1)", "data:text/html,hi", "//evil.com/x", "ftp://a.com"]) {
      const res = validateRedirectInput({ fromPath: "/from", toPath: bad });
      assert.equal(res.ok, false);
      if (!res.ok) assert.equal(res.code, "INVALID_REDIRECT_TARGET");
    }
  });

  it("rejects invalid status codes", () => {
    const res = validateRedirectInput({ fromPath: "/a", toPath: "/b", statusCode: 200 });
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.code, "INVALID_STATUS_CODE");
  });
});

describe("detectRedirectLoop", () => {
  it("rejects self-redirects", () => {
    const res = detectRedirectLoop("/same", "/same/", []);
    assert.equal(res.loop, true);
  });

  it("rejects multi-hop loops", () => {
    const existing: RedirectRecord[] = [
      { id: "1", fromPath: "/b", toPath: "/c", statusCode: 301, createdAt: new Date() },
      { id: "2", fromPath: "/c", toPath: "/a", statusCode: 301, createdAt: new Date() }
    ];
    const res = detectRedirectLoop("/a", "/b", existing);
    assert.equal(res.loop, true);
  });

  it("allows valid non-looping redirects and external targets", () => {
    const existing: RedirectRecord[] = [
      { id: "1", fromPath: "/b", toPath: "/c", statusCode: 301, createdAt: new Date() }
    ];
    assert.equal(detectRedirectLoop("/a", "/b", existing).loop, false);
    assert.equal(detectRedirectLoop("/a", "https://example.com", existing).loop, false);
  });
});

describe("registerSeoRedirectRoutes", () => {
  it("enforces RBAC: GET allows admin|editor, mutating allows admin only", async () => {
    const { ctx, routes } = createMockCtx();
    registerSeoRedirectRoutes(ctx, createInMemoryRepo());

    const resEditorGet = new MockRes();
    await routes.get("GET /redirects")!({ query: {}, user: { role: "editor" } }, resEditorGet);
    assert.equal(resEditorGet.statusCode, 200);

    const resAuthorGet = new MockRes();
    await routes.get("GET /redirects")!({ query: {}, user: { role: "author" } }, resAuthorGet);
    assert.equal(resAuthorGet.statusCode, 403);

    const resEditorPost = new MockRes();
    await routes.get("POST /redirects")!(
      { body: { fromPath: "/a", toPath: "/b" }, user: { role: "editor" } },
      resEditorPost
    );
    assert.equal(resEditorPost.statusCode, 403);
  });

  it("supports CRUD, duplicate 409, loop 400, and invalid UUID 400", async () => {
    const { ctx, routes } = createMockCtx();
    registerSeoRedirectRoutes(ctx, createInMemoryRepo());
    const admin = { id: "u1", role: "admin" };

    const createRes = new MockRes();
    await routes.get("POST /redirects")!(
      { body: { fromPath: "/old", toPath: "/new", statusCode: 301 }, user: admin },
      createRes
    );
    assert.equal(createRes.statusCode, 201);
    const createdId = (createRes.body as { redirect: RedirectRecord }).redirect.id;

    const dupRes = new MockRes();
    await routes.get("POST /redirects")!(
      { body: { fromPath: "/old/", toPath: "/other" }, user: admin },
      dupRes
    );
    assert.equal(dupRes.statusCode, 409);

    const loopRes = new MockRes();
    await routes.get("POST /redirects")!(
      { body: { fromPath: "/new", toPath: "/old" }, user: admin },
      loopRes
    );
    assert.equal(loopRes.statusCode, 400);

    const badIdRes = new MockRes();
    await routes.get("PUT /redirects/:id")!(
      { params: { id: "not-a-uuid" }, body: { fromPath: "/x", toPath: "/y" }, user: admin },
      badIdRes
    );
    assert.equal(badIdRes.statusCode, 400);

    const updateRes = new MockRes();
    await routes.get("PUT /redirects/:id")!(
      {
        params: { id: createdId },
        body: { fromPath: "/old", toPath: "/newer", statusCode: 308 },
        user: admin
      },
      updateRes
    );
    assert.equal(updateRes.statusCode, 200);
    assert.equal((updateRes.body as { redirect: RedirectRecord }).redirect.toPath, "/newer");

    const delRes = new MockRes();
    await routes.get("DELETE /redirects/:id")!(
      { params: { id: createdId }, user: admin },
      delRes
    );
    assert.equal(delRes.statusCode, 200);
  });
});
