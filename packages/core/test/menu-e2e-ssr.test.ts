import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { createSSRApp, defineComponent, h, inject } from "vue";
import { renderToString } from "vue/server-renderer";
import type { MenuDto, ResolvedMenuDto, ResolvedMenuItemDto } from "../src/dto/menu.dto.ts";
import { MenuEventHook } from "../src/hooks/event/menu-event.hook.ts";
import { MenuFilterHook } from "../src/hooks/filter/menu-filter.hook.ts";
import type { CoreModuleContext } from "../src/interfaces/index.ts";
import { NEWSDIFY_UI_CONTEXT, type UiContext } from "../src/interfaces/ui-context.ts";
import { registerMultiLangMenuHooks } from "../src/multilang/menu-hooks.ts";
import type { MultiLangStorage } from "../src/multilang/storage.ts";
import type { MultiLangSettings } from "../src/multilang/types.ts";
import type {
  MenuContentLookupRow,
  MenuRepository,
  MenuTermLookupRow
} from "../src/repo/menu.repo.ts";
import { MenuService } from "../src/service/menu.service.ts";
import { createResolveContextMiddleware } from "../src/theme/middleware/resolve-context.middleware.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../../..");
const defaultLayoutPath = path.join(repoRoot, "site/themes/default/Layout.vue");

function createInMemoryMenuStore() {
  const menus = new Map<string, MenuDto>();
  const contents = new Map<string, MenuContentLookupRow>();
  const terms = new Map<string, MenuTermLookupRow>();
  let seq = 1;

  const repo = {
    async create(input: Partial<MenuDto>) {
      const now = new Date();
      const id =
        input.id ?? `01950000-0000-7000-8000-${String(seq++).padStart(12, "0")}`;
      const created: MenuDto = {
        id,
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
      return { items: [...menus.values()], total: menus.size, page: 1, perPage: 25 };
    },
    async listAll() {
      return [...menus.values()];
    },
    async findContentsByIds(ids: string[]) {
      return ids.map((id) => contents.get(id)).filter((c): c is MenuContentLookupRow => Boolean(c));
    },
    async findTermsByIds(ids: string[]) {
      return ids.map((id) => terms.get(id)).filter((t): t is MenuTermLookupRow => Boolean(t));
    }
  };

  return {
    menus,
    contents,
    terms,
    repo: repo as unknown as MenuRepository
  };
}

function createMultiLangContext(menuFilterHook: MenuFilterHook, enabled = true): CoreModuleContext {
  return {
    moduleId: "multilang",
    isEnabled: () => enabled,
    filters: {
      add<T>(hook: string, handler: (payload: T) => T | Promise<T>) {
        if (hook === "menu.beforeSave") {
          menuFilterHook.registerBeforeSave(handler as never, "multilang");
        } else if (hook === "menu.resolve") {
          menuFilterHook.registerResolve(handler as never, "multilang");
        } else if (hook === "menu.items.resolved") {
          menuFilterHook.registerItemsResolved(handler as never, "multilang");
        }
      }
    }
  } as unknown as CoreModuleContext;
}

function createMultiLangStorage(): MultiLangStorage {
  const settings: MultiLangSettings = {
    defaultLocale: "en-US",
    prefixDefaultLocale: false,
    locales: [
      { code: "en-US", label: "English", dir: "ltr" },
      { code: "th-TH", label: "ไทย", dir: "ltr" }
    ]
  };
  return {
    getSettings: async () => settings
  } as unknown as MultiLangStorage;
}

async function resolvePublicContext(
  menuService: MenuService,
  opts: { url?: string; locale?: string } = {}
): Promise<UiContext> {
  const middleware = createResolveContextMiddleware({
    site: { name: "Test Site", description: "Test" },
    listCategories: async () => [
      { id: "cat-1", taxonomy: "category", slug: "news", name: "News" }
    ],
    listPublishedContent: async () => ({ items: [], total: 0 }),
    findContentByTypeAndSlug: async () => null,
    findTermByTaxonomyAndSlug: async () => null,
    listPublishedContentByTerm: async () => ({ items: [], total: 0 }),
    applyFilters: opts.locale
      ? async <T>(hook: string, value: T): Promise<T> => {
          if (hook === "public.route.resolve_locale") {
            return {
              ...(value as Record<string, unknown>),
              locale: opts.locale!,
              dir: "ltr",
              localePrefix: `/${opts.locale!}`,
              strippedPathname: "/"
            } as T;
          }
          return value;
        }
      : undefined,
    resolveMenus: (menuOpts) => menuService.resolvePublicMenus(menuOpts)
  });

  const req = {
    path: opts.url ?? "/",
    originalUrl: opts.url ?? "/",
    query: {},
    method: "GET"
  } as unknown as Parameters<typeof middleware>[0];

  const res = {
    locals: {}
  } as unknown as Parameters<typeof middleware>[1];

  await new Promise<void>((resolve, reject) => {
    middleware(req, res, (err?: unknown) => (err ? reject(err) : resolve()));
  });

  return (
    (req as { uiContext?: UiContext }).uiContext ??
    (res.locals as { uiContext?: UiContext }).uiContext!
  );
}

function renderMenuItems(items: ResolvedMenuItemDto[]): ReturnType<typeof h> {
  return h(
    "ul",
    { class: "n-menu__list" },
    items.map((item) =>
      h("li", { key: item.id, class: "n-menu__item" }, [
        h("a", { href: item.url, target: item.target, class: "n-menu__link" }, item.label),
        item.children.length > 0 ? renderMenuItems(item.children) : null
      ])
    )
  );
}

async function renderHeaderWithFallback(ctx: UiContext): Promise<string> {
  const HeaderNav = defineComponent({
    setup() {
      const uiCtx = inject<UiContext>(NEWSDIFY_UI_CONTEXT)!;
      const mainMenu: ResolvedMenuDto | null = uiCtx.menus?.main ?? null;
      return () =>
        h("nav", { "aria-label": "Primary navigation", class: "header-navbar" }, [
          mainMenu && mainMenu.items.length > 0
            ? h("nav", { class: "n-menu nd-nav-menu", "aria-label": mainMenu.name }, [
                renderMenuItems(mainMenu.items)
              ])
            : h("div", { class: "fallback-nav" }, [
                h("a", { href: "/", class: "nav-link" }, "Home"),
                h(
                  "ul",
                  { class: "nd-nav-cats" },
                  (uiCtx.categories ?? []).map((c) =>
                    h("li", { key: c.slug }, [h("a", { href: `/category/${c.slug}` }, c.name)])
                  )
                )
              ])
        ]);
    }
  });

  const app = createSSRApp(HeaderNav);
  app.provide(NEWSDIFY_UI_CONTEXT, ctx);
  return renderToString(app);
}

describe("SPEC-013 E2E SSR Menu Integration", () => {
  it("default theme Layout.vue uses UseMenu('main') from @newsdify/sdk/ui with Home + NCategoryList fallback", () => {
    const source = fs.readFileSync(defaultLayoutPath, "utf8");
    assert.equal(source.includes("@newsdify/core"), false);
    assert.match(source, /import\s+\{[^}]*UseMenu[^}]*\}\s+from\s+"@newsdify\/sdk\/ui"/);
    assert.match(source, /UseMenu\("main"\)/);
    assert.match(source, /<NMenu[\s\S]*slug="main"/);
    assert.match(source, /<NCategoryList/);
  });

  it("renders default fallback when no main menu exists and switches to NMenu when main menu is populated", async () => {
    const store = createInMemoryMenuStore();
    const menuService = new MenuService(store.repo, new MenuEventHook(), new MenuFilterHook());

    // 1. No main menu -> fallback to Home + NCategoryList
    const emptyCtx = await resolvePublicContext(menuService);
    const fallbackHtml = await renderHeaderWithFallback(emptyCtx);
    assert.match(fallbackHtml, /class="fallback-nav"/);
    assert.match(fallbackHtml, />Home</);
    assert.match(fallbackHtml, /\/category\/news/);
    assert.doesNotMatch(fallbackHtml, /class="n-menu/);

    // 2. Create populated main menu -> renders NMenu instead of fallback
    await menuService.createMenu({
      slug: "main",
      name: "Primary Menu",
      items: [
        {
          id: "01950000-0000-7000-8000-000000000010",
          label: "Custom Home",
          type: "custom",
          url: "/",
          children: []
        }
      ]
    });

    const menuCtx = await resolvePublicContext(menuService);
    const menuHtml = await renderHeaderWithFallback(menuCtx);
    assert.match(menuHtml, /class="n-menu nd-nav-menu"/);
    assert.match(menuHtml, />Custom Home</);
    assert.doesNotMatch(menuHtml, /class="fallback-nav"/);
  });

  it("syncs linked Content & Term slugs live on SSR and omits unpublished/deleted items with their subtrees", async () => {
    const store = createInMemoryMenuStore();
    const contentId = "01950000-0000-7000-8000-000000000101";
    const termId = "01950000-0000-7000-8000-000000000201";

    store.contents.set(contentId, {
      id: contentId,
      type: "article",
      slug: "initial-story",
      title: "Initial Story",
      status: "published"
    });
    store.terms.set(termId, {
      id: termId,
      taxonomy: "category",
      slug: "tech-v1",
      name: "Tech"
    });

    const menuService = new MenuService(store.repo, new MenuEventHook(), new MenuFilterHook());
    await menuService.createMenu({
      slug: "main",
      name: "Main",
      items: [
        {
          id: "01950000-0000-7000-8000-000000000011",
          label: "Featured Story",
          type: "content",
          entityId: contentId,
          children: [
            {
              id: "01950000-0000-7000-8000-000000000012",
              label: "Nested Child",
              type: "custom",
              url: "/nested-child",
              children: []
            }
          ]
        },
        {
          id: "01950000-0000-7000-8000-000000000013",
          label: "Tech News",
          type: "term",
          entityId: termId,
          children: []
        }
      ]
    });

    // Initial SSR render
    const ctx1 = await resolvePublicContext(menuService);
    const html1 = await renderHeaderWithFallback(ctx1);
    assert.match(html1, /href="\/article\/initial-story"/);
    assert.match(html1, /href="\/nested-child"/);
    assert.match(html1, /href="\/category\/tech-v1"/);

    // Update linked slugs -> SSR reflects immediately
    store.contents.set(contentId, {
      ...store.contents.get(contentId)!,
      slug: "renamed-story"
    });
    store.terms.set(termId, {
      ...store.terms.get(termId)!,
      slug: "tech-v2"
    });

    const ctx2 = await resolvePublicContext(menuService);
    const html2 = await renderHeaderWithFallback(ctx2);
    assert.match(html2, /href="\/article\/renamed-story"/);
    assert.match(html2, /href="\/category\/tech-v2"/);
    assert.doesNotMatch(html2, /initial-story|tech-v1/);

    // Unpublish linked content & delete linked term -> both + subtree omitted on SSR
    store.contents.set(contentId, {
      ...store.contents.get(contentId)!,
      status: "draft"
    });
    store.terms.delete(termId);

    const ctx3 = await resolvePublicContext(menuService);
    assert.equal(ctx3.menus?.main?.items.length, 0);
    const html3 = await renderHeaderWithFallback(ctx3);
    assert.doesNotMatch(html3, /Featured Story|Nested Child|Tech News/);
    assert.match(html3, /class="fallback-nav"/);
  });

  it("resolves main-th-th under activeLocale th-TH via multilang hook and falls back to main when absent", async () => {
    const store = createInMemoryMenuStore();
    const filterHook = new MenuFilterHook();
    registerMultiLangMenuHooks(createMultiLangContext(filterHook, true), createMultiLangStorage());

    const menuService = new MenuService(store.repo, new MenuEventHook(), filterHook);

    await menuService.createMenu({
      slug: "main",
      name: "Main EN",
      lang: "en-US",
      items: [
        {
          id: "01950000-0000-7000-8000-000000000021",
          label: "English Home",
          type: "custom",
          url: "/",
          children: []
        }
      ]
    });

    const thMenu = await menuService.createMenu({
      slug: "main-th-th",
      name: "Main TH",
      lang: "th-TH",
      items: [
        {
          id: "01950000-0000-7000-8000-000000000022",
          label: "หน้าแรก",
          type: "custom",
          url: "/",
          children: []
        }
      ]
    });

    // th-TH resolves main-th-th
    const thCtx = await resolvePublicContext(menuService, { url: "/th-TH/", locale: "th-TH" });
    const thHtml = await renderHeaderWithFallback(thCtx);
    assert.match(thHtml, /หน้าแรก/);
    assert.doesNotMatch(thHtml, /English Home/);

    // en-US resolves base main
    const enCtx = await resolvePublicContext(menuService, { url: "/", locale: "en-US" });
    const enHtml = await renderHeaderWithFallback(enCtx);
    assert.match(enHtml, /English Home/);

    // Delete main-th-th -> th-TH gracefully falls back to base main
    await menuService.deleteMenu(thMenu.id);
    const fallbackThCtx = await resolvePublicContext(menuService, {
      url: "/th-TH/",
      locale: "th-TH"
    });
    const fallbackThHtml = await renderHeaderWithFallback(fallbackThCtx);
    assert.match(fallbackThHtml, /English Home/);
  });
});
