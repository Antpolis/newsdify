import type { CoreModuleContext } from "../interfaces/index.js";
import { registerMultiLangAdminRoutes } from "./admin-routes.js";
import { registerMultiLangMenuHooks } from "./menu-hooks.js";
import { resolveLocaleFromPath, type LocaleRoutePayload } from "./routing.js";
import { registerMultiLangSeoHooks } from "./seo-hooks.js";
import { registerMultiLangSsrHooks } from "./ssr-hooks.js";
import { MultiLangStorage } from "./storage.js";

/**
 * Registers Multi-Language as an always-on core feature:
 * - Admin routes under `/api/admin/multilang/*` (CSRF + auth + role guarded)
 * - Public routing, SSR, SEO, and menu coordination hooks (unconditional)
 */
export function registerCoreMultiLang(ctx: CoreModuleContext): MultiLangStorage | null {
  const storage = ctx.db ? new MultiLangStorage(ctx.db) : null;
  if (storage) {
    ctx.services.register("multilang.storage", storage);
  }
  registerMultiLangAdminRoutes(ctx, storage);
  registerMultiLangSsrHooks(ctx, storage);
  registerMultiLangSeoHooks(ctx, storage);
  registerMultiLangMenuHooks(ctx, storage);

  ctx.filters.add<LocaleRoutePayload>(
    "public.route.resolve_locale",
    async (payload) => {
      if (!ctx.isEnabled() || !storage) {
        return payload;
      }
      const settings = await storage.getSettings();
      const resolved = resolveLocaleFromPath(payload.pathname, settings);
      return {
        ...payload,
        strippedPathname: resolved.strippedPathname,
        locale: resolved.locale,
        dir: resolved.dir,
        localePrefix: resolved.localePrefix,
        redirect: resolved.redirect
      };
    }
  );

  return storage;
}

export { registerMultiLangAdminRoutes } from "./admin-routes.js";
export * from "./types.js";
export * from "./validation.js";
export * from "./routing.js";
export * from "./ssr-hooks.js";
export * from "./seo-hooks.js";
export * from "./menu-hooks.js";
export { MultiLangStorage, mergeMultiLangSettings } from "./storage.js";
