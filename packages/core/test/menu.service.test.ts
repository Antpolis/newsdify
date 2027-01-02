import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MenuDto, MenuItemDto } from "../src/dto/menu.dto.ts";
import { MenuEventHook } from "../src/hooks/event/menu-event.hook.ts";
import { MenuFilterHook } from "../src/hooks/filter/menu-filter.hook.ts";
import type {
  MenuContentLookupRow,
  MenuRepository,
  MenuTermLookupRow
} from "../src/repo/menu.repo.ts";
import {
  MENU_MAX_DEPTH,
  MenuService,
  isSafeMenuUrl,
  resolveCanonicalEntityUrl
} from "../src/service/menu.service.ts";

function makeMenuRepoMock(seed: {
  menus?: MenuDto[];
  contents?: MenuContentLookupRow[];
  terms?: MenuTermLookupRow[];
}) {
  const menus = new Map<string, MenuDto>((seed.menus ?? []).map((m) => [m.id, m]));
  const contents = seed.contents ?? [];
  const terms = seed.terms ?? [];
  const calls = {
    listAll: 0,
    findContentsByIds: 0,
    findTermsByIds: 0
  };

  const repo = {
    calls,
    async create(input: Partial<MenuDto>) {
      const now = new Date();
      const created: MenuDto = {
        id: input.id ?? "01950000-0000-7000-8000-000000000001",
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
    async list() {
      return {
        items: [...menus.values()],
        total: menus.size,
        page: 1,
        perPage: 25
      };
    },
    async listAll() {
      calls.listAll += 1;
      return [...menus.values()];
    },
    async findContentsByIds(ids: string[]) {
      calls.findContentsByIds += 1;
      return contents.filter((c) => ids.includes(c.id));
    },
    async findTermsByIds(ids: string[]) {
      calls.findTermsByIds += 1;
      return terms.filter((t) => ids.includes(t.id));
    }
  };

  return repo as unknown as MenuRepository & { calls: typeof calls };
}

function buildNestedItems(depth: number): MenuItemDto {
  const node: MenuItemDto = {
    id: `01950000-0000-7000-8000-0000000000${String(depth).padStart(2, "0")}`,
    label: `Level ${depth}`,
    type: "custom",
    url: `/level-${depth}`,
    children: []
  };
  let current = node;
  for (let d = depth - 1; d >= 1; d -= 1) {
    const child: MenuItemDto = {
      id: `01950000-0000-7000-8000-0000000000${String(d).padStart(2, "0")}`,
      label: `Level ${d}`,
      type: "custom",
      url: `/level-${d}`,
      children: []
    };
    current.children = [child];
    current = child;
  }
  return node;
}

describe("resolveCanonicalEntityUrl", () => {
  it("returns unprefixed canonical URLs for pages, articles, categories, and tags", () => {
    assert.equal(resolveCanonicalEntityUrl("content", "page", "about-us"), "/about-us");
    assert.equal(
      resolveCanonicalEntityUrl("content", "article", "hello-world"),
      "/article/hello-world"
    );
    assert.equal(resolveCanonicalEntityUrl("term", "category", "tech"), "/category/tech");
    assert.equal(resolveCanonicalEntityUrl("term", "tag", "news"), "/tag/news");
  });
});

describe("isSafeMenuUrl", () => {
  it("accepts internal paths, anchors, http/https, mailto, tel", () => {
    assert.equal(isSafeMenuUrl("/about"), true);
    assert.equal(isSafeMenuUrl("#section"), true);
    assert.equal(isSafeMenuUrl("https://example.com"), true);
    assert.equal(isSafeMenuUrl("http://example.com"), true);
    assert.equal(isSafeMenuUrl("mailto:test@example.com"), true);
    assert.equal(isSafeMenuUrl("tel:+123456789"), true);
  });

  it("rejects javascript:, data:, vbscript:, and empty URLs", () => {
    assert.equal(isSafeMenuUrl("javascript:alert(1)"), false);
    assert.equal(isSafeMenuUrl("DATA:text/html,hi"), false);
    assert.equal(isSafeMenuUrl("vbscript:msgbox(1)"), false);
    assert.equal(isSafeMenuUrl(""), false);
  });
});

describe("MenuService", () => {
  const PAGE_ID = "01950000-0000-7000-8000-100000000001";
  const DRAFT_ID = "01950000-0000-7000-8000-100000000002";
  const DELETED_ID = "01950000-0000-7000-8000-100000000003";
  const CAT_ID = "01950000-0000-7000-8000-200000000001";

  it("creates menus and enforces slug format, uniqueness (409), safe URLs, and cssClass", async () => {
    const repo = makeMenuRepoMock({});
    const events = new MenuEventHook();
    const filters = new MenuFilterHook();
    let createdCount = 0;
    events.registerCreated(() => {
      createdCount += 1;
    }, "test");

    const service = new MenuService(repo, events, filters);

    const created = await service.createMenu(
      {
        slug: "main",
        name: "Main Menu",
        items: [
          {
            id: "01950000-0000-7000-8000-000000000010",
            label: "Home",
            type: "custom",
            url: "/",
            target: "_self",
            cssClass: "nav-home primary",
            children: []
          }
        ]
      },
      "user-1"
    );

    assert.equal(created.slug, "main");
    assert.equal(created.lang, null);
    assert.equal(createdCount, 1);

    await assert.rejects(
      () => service.createMenu({ slug: "main", name: "Dup" }, "user-1"),
      (err: Error & { statusCode?: number }) => err.statusCode === 409
    );

    await assert.rejects(
      () => service.createMenu({ slug: "Bad Slug!", name: "Bad" }, "user-1"),
      (err: Error & { statusCode?: number }) => err.statusCode === 400
    );

    await assert.rejects(
      () =>
        service.createMenu(
          {
            slug: "xss",
            name: "XSS",
            items: [
              {
                id: "01950000-0000-7000-8000-000000000011",
                label: "Bad",
                type: "custom",
                url: "javascript:alert(1)",
                children: []
              }
            ]
          },
          "user-1"
        ),
      (err: Error & { statusCode?: number }) => err.statusCode === 400
    );

    await assert.rejects(
      () =>
        service.createMenu(
          {
            slug: "bad-css",
            name: "Bad CSS",
            items: [
              {
                id: "01950000-0000-7000-8000-000000000012",
                label: "Bad",
                type: "custom",
                url: "/",
                cssClass: 'foo" onclick="alert(1)',
                children: []
              }
            ]
          },
          "user-1"
        ),
      (err: Error & { statusCode?: number }) => err.statusCode === 400
    );
  });

  it("accepts nesting up to depth 5 and rejects depth 6", async () => {
    const repo = makeMenuRepoMock({});
    const service = new MenuService(repo, new MenuEventHook(), new MenuFilterHook());

    const depth5 = await service.createMenu(
      { slug: "deep-ok", name: "Deep OK", items: [buildNestedItems(MENU_MAX_DEPTH)] },
      "user-1"
    );
    assert.equal(depth5.items.length, 1);

    await assert.rejects(
      () =>
        service.createMenu(
          { slug: "deep-bad", name: "Deep Bad", items: [buildNestedItems(MENU_MAX_DEPTH + 1)] },
          "user-1"
        ),
      (err: Error & { statusCode?: number }) => err.statusCode === 400
    );
  });

  it("rejects duplicate item IDs", async () => {
    const repo = makeMenuRepoMock({});
    const service = new MenuService(repo, new MenuEventHook(), new MenuFilterHook());
    const dupId = "01950000-0000-7000-8000-000000000099";

    await assert.rejects(
      () =>
        service.createMenu(
          {
            slug: "dup-ids",
            name: "Dup IDs",
            items: [
              { id: dupId, label: "A", type: "custom", url: "/a", children: [] },
              { id: dupId, label: "B", type: "custom", url: "/b", children: [] }
            ]
          },
          "user-1"
        ),
      (err: Error & { statusCode?: number }) => err.statusCode === 400
    );
  });

  it("resolves public menus in <= 3 batch queries, omits stale/unpublished subtrees, and annotates admin status", async () => {
    const menu: MenuDto = {
      id: "01950000-0000-7000-8000-000000000001",
      slug: "main",
      name: "Main",
      description: "",
      lang: null,
      metadata: {},
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [
        { id: "i1", label: "About", type: "content", entityId: PAGE_ID, children: [] },
        {
          id: "i2",
          label: "Draft Parent",
          type: "content",
          entityId: DRAFT_ID,
          children: [
            { id: "i2c", label: "Hidden Child", type: "custom", url: "/child", children: [] }
          ]
        },
        {
          id: "i3",
          label: "Deleted Parent",
          type: "content",
          entityId: DELETED_ID,
          children: [
            { id: "i3c", label: "Hidden Child 2", type: "custom", url: "/child-2", children: [] }
          ]
        },
        { id: "i4", label: "Tech", type: "term", entityId: CAT_ID, children: [] }
      ]
    };

    const repo = makeMenuRepoMock({
      menus: [menu],
      contents: [
        { id: PAGE_ID, type: "page", slug: "about-us-new", title: "About", status: "published" },
        { id: DRAFT_ID, type: "page", slug: "secret-draft", title: "Secret", status: "draft" }
      ],
      terms: [{ id: CAT_ID, taxonomy: "category", slug: "technology", name: "Technology" }]
    });

    const filters = new MenuFilterHook();
    filters.registerResolve(
      (payload) => ({
        ...payload,
        menus: {
          ...payload.menus,
          "hook-touched": payload.menus.main
        }
      }),
      "test"
    );

    const service = new MenuService(repo, new MenuEventHook(), filters);

    const resolved = await service.resolvePublicMenus({ requestUrl: "/" });
    assert.equal(repo.calls.listAll, 1);
    assert.equal(repo.calls.findContentsByIds, 1);
    assert.equal(repo.calls.findTermsByIds, 1);

    assert.deepEqual(
      resolved.main.items.map((i) => ({ id: i.id, url: i.url })),
      [
        { id: "i1", url: "/about-us-new" },
        { id: "i4", url: "/category/technology" }
      ]
    );
    assert.ok(resolved["hook-touched"]);

    const adminMenu = await service.getAdminMenuById(menu.id);
    assert.deepEqual(
      adminMenu?.items.map((i) => i.entityStatus),
      ["ok", "unpublished", "deleted", "ok"]
    );
  });

  it("fires menu.beforeSave, menu.updated, and menu.deleted hooks", async () => {
    const repo = makeMenuRepoMock({});
    const events = new MenuEventHook();
    const filters = new MenuFilterHook();
    let updatedCount = 0;
    let deletedCount = 0;
    filters.registerBeforeSave((p) => ({ ...p, name: `${p.name} (filtered)` }), "test");
    events.registerUpdated(() => {
      updatedCount += 1;
    }, "test");
    events.registerDeleted(() => {
      deletedCount += 1;
    }, "test");

    const service = new MenuService(repo, events, filters);
    const created = await service.createMenu({ slug: "footer", name: "Footer" }, "u1");
    assert.equal(created.name, "Footer (filtered)");

    await service.updateMenu(created.id, { description: "Updated" }, "u1");
    assert.equal(updatedCount, 1);

    const deleted = await service.deleteMenu(created.id, "u1");
    assert.equal(deleted, true);
    assert.equal(deletedCount, 1);
  });
});
