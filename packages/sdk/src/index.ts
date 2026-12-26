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

export interface BaseHook<TInput = unknown, TOutput = null> {
  readonly name: string;
  readonly kind: TOutput extends null ? "event" : "filter";
  readonly _input?: TInput;
  readonly _output?: TOutput;
}

export type HookCallback<TInput = unknown, TOutput = null> =
  TOutput extends null
    ? (payload: TInput) => void | null | Promise<void | null>
    : (value: TInput) => TOutput | Promise<TOutput>;

export type EventHook<TInput = unknown> = BaseHook<TInput, null>;
export type FilterHook<TInput = unknown, TOutput = TInput> = BaseHook<TInput, TOutput>;

export type EventCallback<T = unknown> = (payload: T) => void | Promise<void>;
export type FilterCallback<T = unknown> = (value: T) => T | Promise<T>;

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

export interface PluginLogger {
  info(msg: string, meta?: Record<string, unknown>): void;
  warn(msg: string, meta?: Record<string, unknown>): void;
  error(msg: string, meta?: Record<string, unknown>): void;
}

export interface PluginContext {
  readonly pluginId: string;
  events: {
    on<T = unknown>(event: string, handler: EventCallback<T>): void;
    emit<T = unknown>(event: string, payload: T): Promise<void>;
  };
  filters: {
    register<T = unknown>(hook: string, handler: FilterCallback<T>): void;
    apply<T = unknown>(hook: string, initialValue: T): Promise<T>;
  };
  routes: {
    get(path: string, handler: RouteHandler): void;
    post(path: string, handler: RouteHandler): void;
  };
  services: {
    register<T extends Record<string, unknown>>(name: string, service: T): void;
    get<T = unknown>(name: string): T | undefined;
  };
  data: ScopedDataStore;
  logger: PluginLogger;
}

export interface PluginDefinition {
  id: string;
  setup(ctx: PluginContext): void | Promise<void>;
}

export function definePlugin(definition: PluginDefinition): PluginDefinition {
  return definition;
}
