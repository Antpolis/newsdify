import type { NewsdifyDatabase } from "../db/client.js";
import type {
  EventCallback,
  FilterCallback,
  PluginLogger,
  PublicMiddlewareHandler,
  RouteHandler,
  RouteRequest
} from "./plugin.js";
import type { SiteConfig } from "./server.js";

export interface ModuleConfigEntry {
  enabled?: boolean | null;
  [key: string]: unknown;
}

export type ModuleActivationSource = "config" | "settings" | "default";

export interface CoreModuleState {
  id: string;
  name: string;
  description: string;
  version: string;
  enabled: boolean;
  source: ModuleActivationSource;
  lockedByConfig: boolean;
}

export interface CoreModuleErrorRecord {
  moduleId: string;
  phase: "setup" | "event" | "filter" | "route" | "publicMiddleware" | "close";
  target?: string;
  error: string;
  timestamp: string;
}

export class ModuleRouteError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = "ModuleRouteError";
    this.status = status;
    this.code = code;
  }
}

export interface ModuleAdminRouteOptions {
  allowedRoles?: readonly string[];
}

export interface ModuleAdminRouteUser {
  id: string;
  role: string;
}

export interface ModuleAdminRouteRequest extends RouteRequest {
  user: ModuleAdminRouteUser;
}

export type ModuleAdminRouteHandler = (
  req: ModuleAdminRouteRequest
) => unknown | Promise<unknown>;

export interface CoreModuleSecrets {
  get(key: string): string | undefined;
  has(key: string): boolean;
}

export class ModuleLockedError extends Error {
  readonly moduleId: string;
  readonly code = "MODULE_LOCKED_BY_CONFIG";

  constructor(moduleId: string) {
    super(`Module "${moduleId}" activation is locked by newsdify.config.json`);
    this.name = "ModuleLockedError";
    this.moduleId = moduleId;
  }
}

export class ModuleNotFoundError extends Error {
  readonly moduleId: string;

  constructor(moduleId: string) {
    super(`Module "${moduleId}" not found`);
    this.name = "ModuleNotFoundError";
    this.moduleId = moduleId;
  }
}

export interface ContentStatusAuthorizationContext {
  actor: {
    id: string;
    role: string;
  };
  contentType: string;
  existingStatus: string | null;
  nextStatus: string;
  isCreate: boolean;
}

export type ContentStatusAuthorizationGuard = (
  ctx: ContentStatusAuthorizationContext
) => void | Promise<void>;

export interface CoreModuleContext {
  moduleId: string;
  db?: NewsdifyDatabase;
  siteConfig: SiteConfig;
  moduleConfig: Record<string, unknown>;
  isEnabled: () => boolean;
  secrets: CoreModuleSecrets;
  onClose(handler: () => void | Promise<void>): void;
  authorizeContentStatusChange: (guard: ContentStatusAuthorizationGuard) => void;
  events: {
    on(name: string, handler: EventCallback, order?: number): void;
  };
  filters: {
    add<TInput = unknown, TOutput = TInput>(
      name: string,
      handler: FilterCallback<TInput, TOutput>,
      order?: number
    ): void;
  };
  publicRoutes: {
    get(path: string, handler: RouteHandler): void;
    post(path: string, handler: RouteHandler): void;
    use(path: string, handler: PublicMiddlewareHandler): void;
  };
  adminRoutes: {
    get(path: string, handler: ModuleAdminRouteHandler, options?: ModuleAdminRouteOptions): void;
    post(path: string, handler: ModuleAdminRouteHandler, options?: ModuleAdminRouteOptions): void;
    put(path: string, handler: ModuleAdminRouteHandler, options?: ModuleAdminRouteOptions): void;
    patch(path: string, handler: ModuleAdminRouteHandler, options?: ModuleAdminRouteOptions): void;
    delete(path: string, handler: ModuleAdminRouteHandler, options?: ModuleAdminRouteOptions): void;
  };
  publicMiddlewares: {
    use(handler: PublicMiddlewareHandler): void;
  };
  services: {
    register<T = unknown>(key: string, value: T): void;
    get<T = unknown>(key: string): T | undefined;
  };
  logger: PluginLogger;
}

export interface CoreModuleDefinition {
  id: string;
  name: string;
  description: string;
  version: string;
  setup(ctx: CoreModuleContext): void | Promise<void>;
}
