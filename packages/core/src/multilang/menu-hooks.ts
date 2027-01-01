import type { ResolvedMenuDto } from "../dto/menu.dto.js";
import {
  MENU_BEFORE_SAVE_FILTER,
  MENU_RESOLVE_FILTER,
  type MenuResolvePayload,
  type MenuSavePayload
} from "../hooks/filter/menu-filter.hook.js";
import type { CoreModuleContext } from "../interfaces/index.js";
import { createMenuServiceError } from "../service/menu.service.js";
import type { MultiLangStorage } from "./storage.js";

/**
 * Registers Multi-Lang menu filter hooks:
 * - `menu.beforeSave`: validates non-null `lang` against configured site locales.
 * - `menu.resolve`: aliases `<base>-<activeLocale.toLowerCase()>` under `<base>`
 *   while preserving graceful fallback to `<base>` when no suffixed menu exists.
 */
export function registerMultiLangMenuHooks(
  ctx: CoreModuleContext,
  storage: MultiLangStorage | null
): void {
  ctx.filters.add<MenuSavePayload>(MENU_BEFORE_SAVE_FILTER, async (payload) => {
    if (!ctx.isEnabled() || !storage || !payload) {
      return payload;
    }

    if (payload.lang === null || payload.lang === undefined || payload.lang === "") {
      return payload;
    }

    const settings = await storage.getSettings();
    const allowed = new Set(settings.locales.map((entry) => entry.code));
    if (!allowed.has(payload.lang)) {
      throw createMenuServiceError(
        `Unknown menu language "${payload.lang}". Configured locales: ${Array.from(allowed).join(", ")}`,
        400
      );
    }

    return payload;
  });

  ctx.filters.add<MenuResolvePayload>(MENU_RESOLVE_FILTER, async (payload) => {
    if (!ctx.isEnabled() || !storage || !payload?.menus) {
      return payload;
    }

    const activeLocale = payload.locale?.trim();
    if (!activeLocale) {
      return payload;
    }

    const suffix = `-${activeLocale.toLowerCase()}`;
    const nextMenus: Record<string, ResolvedMenuDto> = { ...payload.menus };

    for (const [slug, menu] of Object.entries(payload.menus)) {
      if (slug.endsWith(suffix) && slug.length > suffix.length) {
        const baseSlug = slug.slice(0, -suffix.length);
        nextMenus[baseSlug] = menu;
      }
    }

    return {
      ...payload,
      menus: nextMenus
    };
  });
}
