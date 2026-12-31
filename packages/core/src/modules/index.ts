import type { CoreModuleDefinition } from "../interfaces/index.js";
import { multilangModule } from "./multilang/index.js";
import { seoModule } from "./seo/index.js";

export const BUILT_IN_MODULES: readonly CoreModuleDefinition[] = [seoModule, multilangModule];

export {
  ModuleManager,
  MODULES_SETTINGS_NAMESPACE,
  type ModuleManagerOptions,
  type ModuleSettingsStore
} from "./module-manager.js";
