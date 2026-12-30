import type { CoreModuleContext, CoreModuleDefinition } from "../../interfaces/index.js";
import { registerSeoAdminRoutes } from "./admin-routes.js";
import { registerSeoRedirectRoutes } from "./redirects-routes.js";
import { SeoStorage } from "./storage.js";

export const seoModule: CoreModuleDefinition = {
  id: "seo",
  name: "SEO",
  description:
    "Built-in search engine optimization: meta templates, social cards, JSON-LD, sitemaps, robots.txt, and redirects.",
  version: "1.0.0",
  setup(ctx: CoreModuleContext): void {
    const storage = ctx.db ? new SeoStorage(ctx.db) : null;
    if (storage) {
      ctx.services.register("seo.storage", storage);
    }
    registerSeoAdminRoutes(ctx, storage);
    registerSeoRedirectRoutes(ctx);
  }
};

export * from "./types.js";
export * from "./validation.js";
export { SeoStorage, mergeSeoGlobalSettings } from "./storage.js";
