import type { CoreModuleContext, CoreModuleDefinition } from "../../interfaces/index.js";
import { registerMultiLangAdminRoutes } from "./admin-routes.js";
import { resolveLocaleFromPath, type LocaleRoutePayload } from "./routing.js";
import { registerMultiLangSeoHooks } from "./seo-hooks.js";
import { registerMultiLangSsrHooks } from "./ssr-hooks.js";
import { MultiLangStorage } from "./storage.js";

export const multilangModule: CoreModuleDefinition = {
  id: "multilang",
  name: "Multi-Lang",
  description:
    "Built-in multi-language publishing: locale configuration, translation linking, path-prefix routing, and hreflang coordination.",
  version: "1.0.0",
  setup(ctx: CoreModuleContext): void {
    const storage = ctx.db ? new MultiLangStorage(ctx.db) : null;
    if (storage) {
      ctx.services.register("multilang.storage", storage);
    }
    registerMultiLangAdminRoutes(ctx, storage);
    registerMultiLangSsrHooks(ctx, storage);
    registerMultiLangSeoHooks(ctx, storage);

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
  }
};

export * from "./types.js";
export * from "./validation.js";
export * from "./routing.js";
export * from "./ssr-hooks.js";
export * from "./seo-hooks.js";
export { MultiLangStorage, mergeMultiLangSettings } from "./storage.js";
