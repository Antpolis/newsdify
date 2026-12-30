import type { CoreModuleContext, CoreModuleDefinition } from "../../interfaces/index.js";
import { registerMultiLangAdminRoutes } from "./admin-routes.js";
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
  }
};

export * from "./types.js";
export * from "./validation.js";
export { MultiLangStorage, mergeMultiLangSettings } from "./storage.js";
