import type { BaseContext } from "./base.context.ts";

export interface RouteRequest {
  params: Record<string, string>;
  query: Record<string, unknown>;
  body: unknown;
}

export type RouteHandler = (req: RouteRequest) => unknown | Promise<unknown>;

export interface DataRecord {
  id: string;
  [key: string]: unknown;
}

export interface ScopedDataStore {
  find(collection: string): Promise<DataRecord[]>;
  insert(collection: string, record: Omit<DataRecord, "id">): Promise<DataRecord>;
}

export interface PluginContext extends BaseContext {
  readonly pluginId: string;
  routes: {
    get(path: string, handler: RouteHandler): void;
    post(path: string, handler: RouteHandler): void;
  };
  services: {
    register<T extends Record<string, unknown>>(name: string, service: T): void;
    get<T = unknown>(name: string): T | undefined;
  };
  data: ScopedDataStore;
}
