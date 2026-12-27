import type { NextFunction, Request, Response } from "express";

export type EventCallback<T = unknown> = (payload: T) => void | Promise<void>;

export type FilterCallback<TInput = unknown, TOutput = TInput> = (
  value: TInput
) => TOutput | Promise<TOutput>;

export interface PluginLogger {
  info(msg: string, meta?: Record<string, unknown>): void;
  warn(msg: string, meta?: Record<string, unknown>): void;
  error(msg: string, meta?: Record<string, unknown>): void;
}

export interface BaseContext {
  events: {
    on<T = unknown>(event: string, handler: EventCallback<T>): void;
    emit<T = unknown>(event: string, payload: T): Promise<void>;
    list?(event?: string): Array<{ sourceId: string; order: number }>;
    remove?<T = unknown>(event: string, handler: EventCallback<T>, sourceId?: string): boolean;
  };
  filters: {
    register<T = unknown>(hook: string, handler: FilterCallback<T>): void;
    apply<T = unknown>(hook: string, initialValue: T): Promise<T>;
    list?(hook?: string): Array<{ sourceId: string; order: number }>;
    remove?<T = unknown>(hook: string, handler: FilterCallback<T>, sourceId?: string): boolean;
  };
  logger: PluginLogger;
}

export interface RouteRequest {
  params: Record<string, string>;
  query: Record<string, unknown>;
  body: unknown;
}

export type RouteHandler = (req: RouteRequest) => unknown | Promise<unknown>;

export type PublicMiddlewareHandler = (
  req: Request,
  res: Response,
  next: NextFunction
) => void | Promise<void>;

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
  publicMiddlewares?: {
    use(handler: PublicMiddlewareHandler, order?: number): void;
  };
  services: {
    register<T extends Record<string, unknown>>(name: string, service: T): void;
    get<T = unknown>(name: string): T | undefined;
  };
  data: ScopedDataStore;
}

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
