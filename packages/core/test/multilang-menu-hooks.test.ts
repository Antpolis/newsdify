import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ResolvedMenuDto } from "../src/dto/menu.dto.js";
import {
  MENU_BEFORE_SAVE_FILTER,
  MENU_RESOLVE_FILTER,
  type MenuResolvePayload,
  type MenuSavePayload
} from "../src/hooks/filter/menu-filter.hook.js";
import type { CoreModuleContext } from "../src/interfaces/index.js";
import { registerMultiLangMenuHooks } from "../src/multilang/menu-hooks.js";
import type { MultiLangStorage } from "../src/multilang/storage.js";
import type { MultiLangSettings } from "../src/multilang/types.js";

type FilterFn<T = unknown> = (payload: T) => T | Promise<T>;

function createMockContext(enabled = true) {
  const filters = new Map<string, FilterFn[]>();
  const ctx = {
    moduleId: "multilang",
    isEnabled: () => enabled,
    filters: {
      add<T>(hook: string, handler: FilterFn<T>) {
        const list = filters.get(hook) ?? [];
        list.push(handler as FilterFn);
        filters.set(hook, list);
      }
    }
  } as unknown as CoreModuleContext;

  async function apply<T>(hook: string, initial: T): Promise<T> {
    let value = initial;
    for (const fn of filters.get(hook) ?? []) {
      value = (await fn(value)) as T;
    }
    return value;
  }

  return { ctx, apply };
}

function createMockStorage(settings?: Partial<MultiLangSettings>): MultiLangStorage {
  const full: MultiLangSettings = {
    defaultLocale: "en-US",
    prefixDefaultLocale: false,
    locales: [
      { code: "en-US", label: "English", dir: "ltr" },
      { code: "th-TH", label: "ไทย", dir: "ltr" }
    ],
    ...settings
  };
  return {
    getSettings: async () => full
  } as unknown as MultiLangStorage;
}

function makeMenu(slug: string, name: string, lang: string | null = null): ResolvedMenuDto {
  return {
    id: `menu-${slug}`,
    slug,
    name,
    description: "",
    lang,
    items: [
      {
        id: `item-${slug}`,
        label: name,
        url: "/",
        target: "_self",
        children: []
      }
    ]
  };
}

describe("registerMultiLangMenuHooks — menu.beforeSave", () => {
  it("allows null lang when enabled", async () => {
    const { ctx, apply } = createMockContext(true);
    registerMultiLangMenuHooks(ctx, createMockStorage());

    const payload: MenuSavePayload = {
      slug: "main",
      name: "Main",
      description: "",
      lang: null,
      items: [],
      metadata: {}
    };

    const result = await apply(MENU_BEFORE_SAVE_FILTER, payload);
    assert.equal(result.lang, null);
  });

  it("allows a configured locale when enabled", async () => {
    const { ctx, apply } = createMockContext(true);
    registerMultiLangMenuHooks(ctx, createMockStorage());

    const payload: MenuSavePayload = {
      slug: "main-th-th",
      name: "Main TH",
      description: "",
      lang: "th-TH",
      items: [],
      metadata: {}
    };

    const result = await apply(MENU_BEFORE_SAVE_FILTER, payload);
    assert.equal(result.lang, "th-TH");
  });

  it("rejects an unknown locale with 400 when enabled", async () => {
    const { ctx, apply } = createMockContext(true);
    registerMultiLangMenuHooks(ctx, createMockStorage());

    const payload: MenuSavePayload = {
      slug: "main-fr-fr",
      name: "Main FR",
      description: "",
      lang: "fr-FR",
      items: [],
      metadata: {}
    };

    await assert.rejects(
      () => apply(MENU_BEFORE_SAVE_FILTER, payload),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.equal((err as { statusCode?: number }).statusCode, 400);
        assert.match(err.message, /fr-FR/);
        return true;
      }
    );
  });

  it("is a no-op when disabled or storage is null", async () => {
    const disabled = createMockContext(false);
    registerMultiLangMenuHooks(disabled.ctx, createMockStorage());

    const payload: MenuSavePayload = {
      slug: "main-fr-fr",
      name: "Main FR",
      description: "",
      lang: "fr-FR",
      items: [],
      metadata: {}
    };

    const resDisabled = await disabled.apply(MENU_BEFORE_SAVE_FILTER, payload);
    assert.equal(resDisabled.lang, "fr-FR");

    const noStorage = createMockContext(true);
    registerMultiLangMenuHooks(noStorage.ctx, null);
    const resNoStorage = await noStorage.apply(MENU_BEFORE_SAVE_FILTER, payload);
    assert.equal(resNoStorage.lang, "fr-FR");
  });
});

describe("registerMultiLangMenuHooks — menu.resolve", () => {
  it("aliases <base>-<locale.toLowerCase()> under <base> when activeLocale matches", async () => {
    const { ctx, apply } = createMockContext(true);
    registerMultiLangMenuHooks(ctx, createMockStorage());

    const mainEn = makeMenu("main", "Main EN", "en-US");
    const mainTh = makeMenu("main-th-th", "Main TH", "th-TH");
    const footerTh = makeMenu("footer-th-th", "Footer TH", "th-TH");

    const payload: MenuResolvePayload = {
      menus: {
        main: mainEn,
        "main-th-th": mainTh,
        "footer-th-th": footerTh
      },
      locale: "th-TH",
      requestUrl: "/th-TH/"
    };

    const result = await apply(MENU_RESOLVE_FILTER, payload);
    assert.equal(result.menus.main.id, mainTh.id);
    assert.equal(result.menus["main-th-th"].id, mainTh.id);
    assert.equal(result.menus.footer.id, footerTh.id);
    assert.equal(result.menus["footer-th-th"].id, footerTh.id);
  });

  it("falls back gracefully to base slug when no suffixed menu exists", async () => {
    const { ctx, apply } = createMockContext(true);
    registerMultiLangMenuHooks(ctx, createMockStorage());

    const mainEn = makeMenu("main", "Main EN", "en-US");
    const payload: MenuResolvePayload = {
      menus: { main: mainEn },
      locale: "th-TH",
      requestUrl: "/th-TH/"
    };

    const result = await apply(MENU_RESOLVE_FILTER, payload);
    assert.equal(result.menus.main.id, mainEn.id);
  });

  it("is a no-op when disabled, storage is null, or locale is absent", async () => {
    const mainEn = makeMenu("main", "Main EN", "en-US");
    const mainTh = makeMenu("main-th-th", "Main TH", "th-TH");

    const disabled = createMockContext(false);
    registerMultiLangMenuHooks(disabled.ctx, createMockStorage());
    const resDisabled = await disabled.apply(MENU_RESOLVE_FILTER, {
      menus: { main: mainEn, "main-th-th": mainTh },
      locale: "th-TH",
      requestUrl: "/th-TH/"
    });
    assert.equal(resDisabled.menus.main.id, mainEn.id);

    const enabled = createMockContext(true);
    registerMultiLangMenuHooks(enabled.ctx, createMockStorage());
    const resNoLocale = await enabled.apply(MENU_RESOLVE_FILTER, {
      menus: { main: mainEn, "main-th-th": mainTh },
      requestUrl: "/"
    });
    assert.equal(resNoLocale.menus.main.id, mainEn.id);
  });
});
