import type { CoreModuleDefinition } from "../interfaces/index.js";

export const BUILT_IN_MODULES: readonly CoreModuleDefinition[] = [];

export {
  ModuleManager,
  MODULES_SETTINGS_NAMESPACE,
  type ModuleManagerOptions,
  type ModuleSettingsStore
} from "./module-manager.js";
