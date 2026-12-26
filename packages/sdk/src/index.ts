import type { PluginContext } from "./context/index.ts";

export * from "./hooks/index.ts";
export * from "./context/index.ts";

export interface PluginPermissions {
  collections?: string[];
  routesPrefix?: string;
}

export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  entry: string;
  permissions: PluginPermissions;
}

export interface PluginDefinition {
  id: string;
  setup(ctx: PluginContext): void | Promise<void>;
}

export function definePlugin(definition: PluginDefinition): PluginDefinition {
  return definition;
}
