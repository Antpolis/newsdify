import type { CoreModuleDefinition } from "../interfaces/index.js";
import { multilangModule } from "./multilang/index.js";
import { seoModule } from "./seo/index.js";
import { workflowModule } from "./workflow/index.js";

export const BUILT_IN_MODULES: readonly CoreModuleDefinition[] = [
  seoModule,
  multilangModule,
  workflowModule
];

export {
  ModuleManager,
  MODULES_SETTINGS_NAMESPACE,
  type ModuleManagerOptions,
  type ModuleSettingsStore
} from "./module-manager.js";
