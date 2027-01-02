import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Request, Response } from "express";
import { SESSION_COOKIE_NAME } from "../src/admin/auth.ts";
import { canPerform, getRolePermissions, type AdminPermission } from "../src/admin/rbac.ts";
import { MenuController } from "../src/controllers/api/MenuController.ts";
import type { NewsdifyDatabase } from "../src/db/client.ts";
import type { MenuDto, MenuItemDto } from "../src/dto/menu.dto.ts";
import { MenuEventHook } from "../src/hooks/event/menu-event.hook.ts";
import { MenuFilterHook } from "../src/hooks/filter/menu-filter.hook.ts";
import type {
  MenuContentLookupRow,
  MenuRepository,
  MenuTermLookupRow
} from "../src/repo/menu.repo.ts";
import { MenuService } from "../src/service/menu.service.ts";

const MENU_PERMISSIONS: readonly AdminPermission[] = [
  "menu:read",
  "menu:create",
  "menu:update",
  "menu:delete"
];

const MENU_ID_1 = "01950000-0000-7000-8000-000000000001";
const MENU_ID_MISSING = "01950000-0000-7000-8000-000000000999";
const CONTENT_PUBLISHED_ID = "01950000-0000-7000-8000-000000000101";
const CONTENT_DRAFT_ID = "01950000-0000-7000-8000-000000000102";
const CONTENT_DELETED_ID = "01950000-0000-7000-8000-000000000103";
const TERM_OK_ID = "01950000-0000-7000-8000-000000000201";

function createMockAuthDb(userRole: string | null) {
  const sessionRow = userRole
    ? {
        sessionId: "sess-1",
        userId: `user-${userRole}`,
        email: `${userRole}@example.com`,
        name: userRole,
        role: userRole
      }
    : undefined;

  return {
    select() {
      return {
        from() {
          return {
            innerJoin() {
              return {
                where() {
                  return {
                    limit: async () => (sessionRow ? [sessionRow] : [])
                  };
                }
              };
            }
          };
        }
      };
    },
    update() {
      return {
        set() {
          return {
            where: async () => undefined
          };
        }
      };
    }
  } as unknown as NewsdifyDatabase;
}

function createMockRes() {
  let statusCode = 200;
  let body: unknown;
  let ended = false;
  const res = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: unknown) {
      body = payload;
      return res;
    },
    end() {
      ended = true;
      return res;
    }
  } as unknown as Response;
  return {
    res,
    getStatus: () => statusCode,
    getBody: () => body,
    isEnded: () => ended
  };
}

function createMockReq(options: {
  method?: string;
  sessionToken?: string;
  csrfValid?: boolean;
  params?: Record<string, string>;
  query?: Record<string, string>;
  body?: Record<string, unknown>;
}): Request {
  const cookies: Record<string, string> = {};
  const headers: Record<string, string> = {};
  if (options.sessionToken) {
    cookies[SESSION_COOKIE_NAME] = options.sessionToken;
  }
  if (options.csrfValid) {
    headers["x-requested-with"] = "newsdify-admin";
  }
  return {
    method: options.method ?? "GET",
    cookies,
    headers,
    params: options.params ?? {},
    query: options.query ?? {},
    body: options.body ?? {},
    header(name: string) {
      return headers[name.toLowerCase()];
    }
  } as unknown as Request;
}

function createInMemoryMenuService(seed?: {
  menus?: MenuDto[];
  contents?: MenuContentLookupRow[];
  terms?: MenuTermLookupRow[];
}) {
  const menus = new Map<string, MenuDto>((seed?.menus ?? []).map((m) => [m.id, m]));
  const contents = seed?.contents ?? [];
  const terms = seed?.terms ?? [];
  let seq = 10;

  const repo = {
    async create(input: Partial<MenuDto>) {
      seq += 1;
      const now = new Date();
      const created: MenuDto = {
        id: input.id ?? `01950000-0000-7000-8000-0000000000${seq}`,
        slug: input.slug!,
        name: input.name!,
        description: input.description ?? "",
        lang: input.lang ?? null,
        items: input.items ?? [],
        metadata: input.metadata ?? {},
        createdAt: now,
        updatedAt: now
      };
      menus.set(created.id, created);
      return created;
    },
    async getById(id: string) {
      return menus.get(id) ?? null;
    },
    async updateById(id: string, input: Partial<MenuDto>) {
      const existing = menus.get(id);
      if (!existing) return null;
      const updated: MenuDto = { ...existing, ...input, updatedAt: new Date() };
      menus.set(id, updated);
      return updated;
    },
    async deleteById(id: string) {
      return menus.delete(id);
    },
    async findBySlug(slug: string) {
      for (const m of menus.values()) {
        if (m.slug === slug) return m;
      }
      return null;
    },
    async list(opts?: { q?: string; lang?: string; page?: number; perPage?: number }) {
      let list = [...menus.values()].sort(
        (a, b) => b.updatedAt.getTime() - a.updatedAt.getTime()
      );
      if (opts?.lang) {
        list = list.filter((m) => m.lang === opts.lang);
      }
      if (opts?.q) {
        const q = opts.q.toLowerCase();
        list = list.filter(
          (m) => m.name.toLowerCase().includes(q) || m.slug.toLowerCase().includes(q)
        );
      }
      const page = opts?.page && opts.page > 0 ? opts.page : 1;
      const perPage = opts?.perPage && opts.perPage > 0 ? opts.perPage : 25;
      const start = (page - 1) * perPage;
      return {
        items: list.slice(start, start + perPage),
        total: list.length,
        page,
        perPage
      };
    },
    async listAll() {
      return [...menus.values()];
    },
    async findContentsByIds(ids: string[]) {
      return contents.filter((c) => ids.includes(c.id));
    },
    async findTermsByIds(ids: string[]) {
      return terms.filter((t) => ids.includes(t.id));
    }
  } as unknown as MenuRepository;

  return new MenuService(repo, new MenuEventHook(), new MenuFilterHook());
}

function buildNestedItems(depth: number): MenuItemDto {
  const node: MenuItemDto = {
    id: `01950000-0000-7000-8000-0000000005${String(depth).padStart(2, "0")}`,
    label: `Level ${depth}`,
    type: "custom",
    url: `/level-${depth}`,
    children: []
  };
  if (depth > 1) {
    node.children = [buildNestedItems(depth - 1)];
  }
  return node;
}

describe("Menu RBAC permissions", () => {
  it("grants menu:read/create/update/delete to admin and editor only", () => {
    for (const perm of MENU_PERMISSIONS) {
      assert.equal(canPerform({ id: "u1", role: "admin" }, perm), true);
      assert.equal(canPerform({ id: "u2", role: "editor" }, perm), true);
      assert.equal(canPerform({ id: "u3", role: "author" }, perm), false);
      assert.equal(canPerform({ id: "u4", role: "webmaster" }, perm), false);
    }

    assert.equal(getRolePermissions("webmaster").length, 0);
  });
});

describe("MenuController (/api/admin/menus)", () => {
  it("returns 401 when unauthenticated", async () => {
    const controller = new MenuController();
    controller.setDependencies({
      db: createMockAuthDb(null),
      menuService: createInMemoryMenuService()
    });

    const listRes = createMockRes();
    await controller.listMenus(createMockReq({}), listRes.res);
    assert.equal(listRes.getStatus(), 401);

    const createRes = createMockRes();
    await controller.createMenu(
      createMockReq({ method: "POST", csrfValid: true, body: { slug: "main", name: "Main" } }),
      createRes.res
    );
    assert.equal(createRes.getStatus(), 401);
  });

  it("returns 403 for author on all menu endpoints", async () => {
    const controller = new MenuController();
    controller.setDependencies({
      db: createMockAuthDb("author"),
      menuService: createInMemoryMenuService()
    });

    const listRes = createMockRes();
    await controller.listMenus(createMockReq({ sessionToken: "tok" }), listRes.res);
    assert.equal(listRes.getStatus(), 403);

    const getRes = createMockRes();
    await controller.getMenu(
      createMockReq({ sessionToken: "tok", params: { id: MENU_ID_1 } }),
      getRes.res
    );
    assert.equal(getRes.getStatus(), 403);

    const createRes = createMockRes();
    await controller.createMenu(
      createMockReq({
        method: "POST",
        sessionToken: "tok",
        csrfValid: true,
        body: { slug: "main", name: "Main" }
      }),
      createRes.res
    );
    assert.equal(createRes.getStatus(), 403);

    const patchRes = createMockRes();
    await controller.updateMenu(
      createMockReq({
        method: "PATCH",
        sessionToken: "tok",
        csrfValid: true,
        params: { id: MENU_ID_1 },
        body: { name: "Updated" }
      }),
      patchRes.res
    );
    assert.equal(patchRes.getStatus(), 403);

    const deleteRes = createMockRes();
    await controller.deleteMenu(
      createMockReq({
        method: "DELETE",
        sessionToken: "tok",
        csrfValid: true,
        params: { id: MENU_ID_1 }
      }),
      deleteRes.res
    );
    assert.equal(deleteRes.getStatus(), 403);
  });

  it("enforces CSRF on POST, PATCH, and DELETE", async () => {
    const controller = new MenuController();
    controller.setDependencies({
      db: createMockAuthDb("admin"),
      menuService: createInMemoryMenuService()
    });

    const postRes = createMockRes();
    await controller.createMenu(
      createMockReq({ method: "POST", sessionToken: "tok", csrfValid: false }),
      postRes.res
    );
    assert.equal(postRes.getStatus(), 403);

    const patchRes = createMockRes();
    await controller.updateMenu(
      createMockReq({
        method: "PATCH",
        sessionToken: "tok",
        csrfValid: false,
        params: { id: MENU_ID_1 }
      }),
      patchRes.res
    );
    assert.equal(patchRes.getStatus(), 403);

    const delRes = createMockRes();
    await controller.deleteMenu(
      createMockReq({
        method: "DELETE",
        sessionToken: "tok",
        csrfValid: false,
        params: { id: MENU_ID_1 }
      }),
      delRes.res
    );
    assert.equal(delRes.getStatus(), 403);
  });

  it("supports full CRUD for editor and returns entityStatus annotations on GET /:id", async () => {
    const now = new Date();
    const seededMenu: MenuDto = {
      id: MENU_ID_1,
      slug: "main",
      name: "Main Menu",
      description: "Primary nav",
      lang: "en",
      items: [
        {
          id: "01950000-0000-7000-8000-000000000301",
          label: "About",
          type: "content",
          entityId: CONTENT_PUBLISHED_ID,
          children: []
        },
        {
          id: "01950000-0000-7000-8000-000000000302",
          label: "Draft Page",
          type: "content",
          entityId: CONTENT_DRAFT_ID,
          children: []
        },
        {
          id: "01950000-0000-7000-8000-000000000303",
          label: "Deleted Page",
          type: "content",
          entityId: CONTENT_DELETED_ID,
          children: []
        },
        {
          id: "01950000-0000-7000-8000-000000000304",
          label: "Tech",
          type: "term",
          entityId: TERM_OK_ID,
          children: []
        }
      ],
      metadata: {},
      createdAt: now,
      updatedAt: now
    };

    const service = createInMemoryMenuService({
      menus: [seededMenu],
      contents: [
        { id: CONTENT_PUBLISHED_ID, type: "page", slug: "about", title: "About Us", status: "published" },
        { id: CONTENT_DRAFT_ID, type: "page", slug: "draft", title: "Draft", status: "draft" }
      ],
      terms: [{ id: TERM_OK_ID, taxonomy: "category", slug: "tech", name: "Technology" }]
    });

    const controller = new MenuController();
    controller.setDependencies({ db: createMockAuthDb("editor"), menuService: service });

    // GET /api/admin/menus
    const listRes = createMockRes();
    await controller.listMenus(
      createMockReq({ sessionToken: "tok", query: { lang: "en", page: "1", perPage: "10" } }),
      listRes.res
    );
    assert.equal(listRes.getStatus(), 200);
    const listBody = listRes.getBody() as { items: Array<{ slug: string }>; total: number; page: number; perPage: number };
    assert.equal(listBody.total, 1);
    assert.equal(listBody.items[0].slug, "main");

    // GET /api/admin/menus/:id
    const getRes = createMockRes();
    await controller.getMenu(
      createMockReq({ sessionToken: "tok", params: { id: MENU_ID_1 } }),
      getRes.res
    );
    assert.equal(getRes.getStatus(), 200);
    const getBody = getRes.getBody() as {
      menu: { items: Array<{ label: string; entityStatus?: string }> };
    };
    assert.deepEqual(
      getBody.menu.items.map((i) => [i.label, i.entityStatus]),
      [
        ["About", "ok"],
        ["Draft Page", "unpublished"],
        ["Deleted Page", "deleted"],
        ["Tech", "ok"]
      ]
    );

    // POST /api/admin/menus
    const createRes = createMockRes();
    await controller.createMenu(
      createMockReq({
        method: "POST",
        sessionToken: "tok",
        csrfValid: true,
        body: {
          slug: "footer",
          name: "Footer Menu",
          items: [{ id: "01950000-0000-7000-8000-000000000401", label: "Home", type: "custom", url: "/", children: [] }]
        }
      }),
      createRes.res
    );
    assert.equal(createRes.getStatus(), 201);
    const createdId = (createRes.getBody() as { menu: { id: string } }).menu.id;

    // PATCH /api/admin/menus/:id
    const patchRes = createMockRes();
    await controller.updateMenu(
      createMockReq({
        method: "PATCH",
        sessionToken: "tok",
        csrfValid: true,
        params: { id: createdId },
        body: { name: "Footer Updated" }
      }),
      patchRes.res
    );
    assert.equal(patchRes.getStatus(), 200);
    assert.equal((patchRes.getBody() as { menu: { name: string } }).menu.name, "Footer Updated");

    // DELETE /api/admin/menus/:id
    const delRes = createMockRes();
    await controller.deleteMenu(
      createMockReq({
        method: "DELETE",
        sessionToken: "tok",
        csrfValid: true,
        params: { id: createdId }
      }),
      delRes.res
    );
    assert.equal(delRes.getStatus(), 204);
    assert.equal(delRes.isEnded(), true);
  });

  it("maps validation (400), invalid UUID (400), not found (404), and duplicate slug (409)", async () => {
    const now = new Date();
    const service = createInMemoryMenuService({
      menus: [
        {
          id: MENU_ID_1,
          slug: "main",
          name: "Main",
          description: "",
          lang: null,
          items: [],
          metadata: {},
          createdAt: now,
          updatedAt: now
        }
      ]
    });

    const controller = new MenuController();
    controller.setDependencies({ db: createMockAuthDb("admin"), menuService: service });

    // Invalid UUID -> 400
    const badIdRes = createMockRes();
    await controller.getMenu(
      createMockReq({ sessionToken: "tok", params: { id: "not-a-uuid" } }),
      badIdRes.res
    );
    assert.equal(badIdRes.getStatus(), 400);

    // Unknown valid UUID -> 404
    const notFoundRes = createMockRes();
    await controller.getMenu(
      createMockReq({ sessionToken: "tok", params: { id: MENU_ID_MISSING } }),
      notFoundRes.res
    );
    assert.equal(notFoundRes.getStatus(), 404);

    // Duplicate slug -> 409
    const dupRes = createMockRes();
    await controller.createMenu(
      createMockReq({
        method: "POST",
        sessionToken: "tok",
        csrfValid: true,
        body: { slug: "main", name: "Duplicate" }
      }),
      dupRes.res
    );
    assert.equal(dupRes.getStatus(), 409);

    // Nesting depth > 5 -> 400
    const deepRes = createMockRes();
    await controller.createMenu(
      createMockReq({
        method: "POST",
        sessionToken: "tok",
        csrfValid: true,
        body: { slug: "deep", name: "Deep", items: [buildNestedItems(6)] }
      }),
      deepRes.res
    );
    assert.equal(deepRes.getStatus(), 400);

    // Unsafe URL -> 400
    const xssRes = createMockRes();
    await controller.createMenu(
      createMockReq({
        method: "POST",
        sessionToken: "tok",
        csrfValid: true,
        body: {
          slug: "xss",
          name: "XSS",
          items: [
            {
              id: "01950000-0000-7000-8000-000000000601",
              label: "Bad",
              type: "custom",
              url: "javascript:alert(1)",
              children: []
            }
          ]
        }
      }),
      xssRes.res
    );
    assert.equal(xssRes.getStatus(), 400);
  });
});
