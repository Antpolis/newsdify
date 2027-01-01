import "reflect-metadata";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import cookieParser from "cookie-parser";
import express, { type Express } from "express";
import { PlatformExpress } from "@tsed/platform-express";
import { PlatformBuilder } from "@tsed/platform-http";
import type { Component } from "vue";
import {
  ModuleRouteError,
  type ContentStatusAuthorizationContext,
  type ContentStatusAuthorizationGuard,
  type CoreModuleContext,
  type CoreModuleDefinition,
  type CoreModuleErrorRecord,
  type EventCallback,
  type FilterCallback,
  type ModuleAdminRouteHandler,
  type ModuleAdminRouteOptions,
  type PluginContext,
  type PluginDefinition,
  type PluginManifest,
  type PublicMiddlewareHandler,
  type RouteHandler
} from "./interfaces/index.js";
import { requireAdminAuth, verifyCsrfRequest } from "./admin/auth.js";
import { BUILT_IN_MODULES, ModuleManager } from "./modules/index.js";
import { registerCoreMultiLang } from "./multilang/index.js";
import { InMemoryDataStore, PermissionError, type PluginDataStore } from "./data.js";
import type { DatabaseConnection } from "./db/client.js";
import type { DevThemeLoader, SiteConfig } from "./interfaces/index.js";
import {
  createPluginPublicMiddlewareRunner,
  createPrivateRouteGuardMiddleware,
  createRedirectMiddleware,
  createResolveContextMiddleware,
  createResolveTemplateMiddleware,
  isValidThemeId,
  loadThemeFromDir,
  type LoadedTheme,
  type RegisteredPluginPublicMiddleware
} from "./theme/index.js";
import { and, desc, eq, sql } from "drizzle-orm";
import { contents } from "./db/schema/index.js";
import type { ContentDto } from "./dto/content.dto.js";
import {
  findContentByTypeAndSlug,
  findRedirect,
  findTermByTaxonomyAndSlug,
  listCategories,
  listPublishedArticles,
  listPublishedArticlesByTerm
} from "./theme/public-queries.js";
import { TsedServer } from "./TsedServer.js";
import { AuthController } from "./controllers/api/AuthController.js";
import { ContentController } from "./controllers/api/ContentController.js";
import { HealthController } from "./controllers/api/HealthController.js";
import { MediaController } from "./controllers/api/MediaController.js";
import { MenuController } from "./controllers/api/MenuController.js";
import { MetaController } from "./controllers/api/MetaController.js";
import { TermController } from "./controllers/api/TermController.js";
import { ModulesController } from "./controllers/api/ModulesController.js";
import { SettingsController } from "./controllers/api/SettingsController.js";
import { UserController } from "./controllers/api/UserController.js";
import { SettingsRepository } from "./repo/settings.repo.js";
import { MenuRepository } from "./repo/menu.repo.js";
import { MenuEventHook } from "./hooks/event/menu-event.hook.js";
import { MenuFilterHook } from "./hooks/filter/menu-filter.hook.js";
import { MenuService } from "./service/menu.service.js";
import type { ResolvedMenuDto } from "./dto/menu.dto.js";

export const RESERVED_CORE_PREFIXES = [
  "/health",
  "/ready",
  "/api/admin",
  "/api/auth",
  "/admin",
  "/uploads",
  "/themes"
] as const;

function isReservedCorePath(candidatePath: string): boolean {
  const normalized = candidatePath.startsWith("/") ? candidatePath : `/${candidatePath}`;
  return RESERVED_CORE_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`)
  );
}

const RESERVED_MODULE_PUBLIC_PREFIXES = [
  "/api",
  "/admin",
  "/themes",
  "/uploads",
  "/ready",
  "/health"
] as const;

function isReservedModulePublicPath(candidatePath: string): boolean {
  const normalized = candidatePath.startsWith("/") ? candidatePath : `/${candidatePath}`;
  return RESERVED_MODULE_PUBLIC_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`)
  );
}

export interface PluginErrorRecord {
  pluginId: string;
  phase: "event" | "filter" | "route";
  target: string;
  error: Error;
}

export interface WebsiteRuntimeOptions {
  logger?: boolean;
  db?: DatabaseConnection;
  dataStore?: PluginDataStore;
  uploadsDir?: string;
  themesDir?: string;
  publicDir?: string;
  devThemeLoader?: DevThemeLoader;
  siteConfig?: SiteConfig;
  adminDistDir?: string;
  uiComponents?: Record<string, Component>;
  extraModules?: readonly CoreModuleDefinition[];
  secrets?: ReadonlyMap<string, string>;
}

function resolveDefaultAdminDistDir(): string | undefined {
  const candidates = [
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), "ui"),
    path.resolve(process.cwd(), "packages/core/dist/ui")
  ];
  for (const distDir of candidates) {
    if (existsSync(path.join(distDir, "index.html"))) {
      return distDir;
    }
  }
  return undefined;
}

export interface WebsiteRuntime {
  app: Express;
  data: PluginDataStore;
  loadedPlugins: Map<string, PluginManifest>;
  loadedTheme: LoadedTheme | undefined;
  pluginErrors: PluginErrorRecord[];
  moduleManager: ModuleManager;
  moduleErrors: CoreModuleErrorRecord[];
  loadPluginFromDir(pluginDir: string): Promise<PluginManifest>;
  loadTheme(themeId: string): Promise<LoadedTheme | undefined>;
  markReady(): void;
  emitEvent<T = unknown>(event: string, payload: T): Promise<void>;
  applyFilters<T = unknown>(hook: string, initialValue: T): Promise<T>;
  authorizeContentStatusChange(context: ContentStatusAuthorizationContext): Promise<void>;
  getService<T = unknown>(name: string): T | undefined;
  listen(port: number, host?: string): Promise<Server>;
  close(): Promise<void>;
}

export function createWebsiteRuntime(options?: WebsiteRuntimeOptions): WebsiteRuntime {
  const app = express();
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ extended: true, limit: "50mb" }));
  app.use(cookieParser());
  const pluginRouter = express.Router();
  const modulePublicRouter = express.Router();
  const moduleAdminRouter = express.Router();
  const multilangAdminRouter = express.Router();

  const enableLog = options?.logger ?? false;
  const log = (level: "info" | "warn" | "error", msg: string, meta?: Record<string, unknown>) => {
    if (!enableLog) return;
    const entry = JSON.stringify({ level, msg, ...meta });
    console[level](entry);
  };

  const data: PluginDataStore = options?.dataStore ?? new InMemoryDataStore();
  let db: DatabaseConnection | undefined = options?.db;
  const loadedPlugins = new Map<string, PluginManifest>();
  const pluginErrors: PluginErrorRecord[] = [];
  const moduleErrors: CoreModuleErrorRecord[] = [];
  let loadedTheme: LoadedTheme | undefined;

  const allModules: CoreModuleDefinition[] = [
    ...BUILT_IN_MODULES,
    ...(options?.extraModules ?? [])
  ];
  const moduleManager = new ModuleManager({
    modules: allModules,
    siteConfig: options?.siteConfig ?? {},
    settingsRepo: db ? new SettingsRepository(db.db) : undefined,
    logger: {
      warn: (msg, meta) => log("warn", msg, meta),
      error: (msg, meta) => log("error", msg, meta)
    }
  });
  let modulesBooted = false;

  const recordModuleError = (
    moduleId: string,
    phase: CoreModuleErrorRecord["phase"],
    target: string | undefined,
    err: unknown
  ) => {
    const message = err instanceof Error ? err.message : String(err);
    moduleErrors.push({
      moduleId,
      phase,
      target,
      error: message,
      timestamp: new Date().toISOString()
    });
    log("error", "Core module error", { moduleId, phase, target, error: message });
  };

  interface RegisteredEventListener {
    pluginId: string;
    handler: EventCallback;
    isModule?: boolean;
    isEnabled?: () => boolean;
  }
  interface RegisteredFilterHandler {
    pluginId: string;
    handler: FilterCallback;
    isModule?: boolean;
    isEnabled?: () => boolean;
  }

  const eventListeners = new Map<string, RegisteredEventListener[]>();
  const filterHandlers = new Map<string, RegisteredFilterHandler[]>();
  const contentStatusGuards: Array<{
    moduleId: string;
    guard: ContentStatusAuthorizationGuard;
    isEnabled: () => boolean;
  }> = [];
  const publicMiddlewares: RegisteredPluginPublicMiddleware[] = [];
  const services = new Map<string, unknown>();
  const moduleSecrets: ReadonlyMap<string, string> = options?.secrets ?? new Map<string, string>();
  const closeHandlers: Array<{ moduleId: string; handler: () => void | Promise<void> }> = [];

  let isReady = false;
  let server: Server | undefined;
  let platform: PlatformBuilder | undefined;

  async function emitEvent<T = unknown>(event: string, payload: T): Promise<void> {
    const listeners = eventListeners.get(event) ?? [];
    for (const { pluginId, handler, isModule, isEnabled } of listeners) {
      if (isEnabled && !isEnabled()) continue;
      try {
        await handler(payload);
      } catch (err) {
        if (isModule) {
          recordModuleError(pluginId, "event", event, err);
        } else {
          pluginErrors.push({
            pluginId,
            phase: "event",
            target: event,
            error: err instanceof Error ? err : new Error(String(err))
          });
        }
      }
    }
  }

  async function applyFilters<T = unknown>(hook: string, initialValue: T): Promise<T> {
    const handlers = filterHandlers.get(hook) ?? [];
    let current = initialValue;
    for (const { pluginId, handler, isModule, isEnabled } of handlers) {
      if (isEnabled && !isEnabled()) continue;
      try {
        current = (await handler(current)) as T;
      } catch (err) {
        if (isModule) {
          recordModuleError(pluginId, "filter", hook, err);
        } else {
          pluginErrors.push({
            pluginId,
            phase: "filter",
            target: hook,
            error: err instanceof Error ? err : new Error(String(err))
          });
        }
      }
    }
    return current;
  }

  async function authorizeContentStatusChange(
    context: ContentStatusAuthorizationContext
  ): Promise<void> {
    for (const { guard, isEnabled } of contentStatusGuards) {
      if (!isEnabled()) continue;
      await guard(context);
    }
  }

  function registerModulePublicRoute(
    moduleId: string,
    method: "get" | "post",
    routePath: string,
    handler: RouteHandler
  ) {
    const normalizedPath = routePath.startsWith("/") ? routePath : `/${routePath}`;
    if (isReservedModulePublicPath(normalizedPath)) {
      throw new PermissionError(
        moduleId,
        `Module public route "${normalizedPath}" conflicts with reserved core prefix`
      );
    }

    modulePublicRouter[method](normalizedPath, async (req, res, next) => {
      if (!moduleManager.isModuleEnabled(moduleId)) {
        next();
        return;
      }
      try {
        const result = await handler({
          params: (req.params as Record<string, string>) ?? {},
          query: (req.query as Record<string, unknown>) ?? {},
          body: req.body
        });
        res.json(result);
      } catch (err) {
        recordModuleError(moduleId, "route", normalizedPath, err);
        res.status(500).json({ error: "Module route error", moduleId });
      }
    });
  }

  function registerModulePublicUse(
    moduleId: string,
    routePath: string,
    handler: PublicMiddlewareHandler
  ) {
    const normalizedPath = routePath.startsWith("/") ? routePath : `/${routePath}`;
    if (isReservedModulePublicPath(normalizedPath)) {
      throw new PermissionError(
        moduleId,
        `Module public route "${normalizedPath}" conflicts with reserved core prefix`
      );
    }

    modulePublicRouter.use(normalizedPath, (req, res, next) => {
      if (!moduleManager.isModuleEnabled(moduleId)) {
        next();
        return;
      }
      try {
        Promise.resolve(handler(req, res, next)).catch((err) => {
          recordModuleError(moduleId, "publicMiddleware", normalizedPath, err);
          next();
        });
      } catch (err) {
        recordModuleError(moduleId, "publicMiddleware", normalizedPath, err);
        next();
      }
    });
  }

  function registerModuleAdminRoute(
    moduleId: string,
    method: "get" | "post" | "put" | "patch" | "delete",
    routePath: string,
    handler: ModuleAdminRouteHandler,
    routeOptions?: ModuleAdminRouteOptions
  ) {
    const normalizedPath = routePath.startsWith("/") ? routePath : `/${routePath}`;
    const fullPath = `/${moduleId}${normalizedPath}`;
    const allowedRoles = routeOptions?.allowedRoles ?? ["admin", "editor"];

    moduleAdminRouter[method](fullPath, async (req, res) => {
      if (!verifyCsrfRequest(req)) {
        res.status(403).json({ error: "CSRF validation failed" });
        return;
      }
      const session = await requireAdminAuth(db?.db, req, res);
      if (!session) return;
      if (!allowedRoles.includes(session.user.role)) {
        res.status(403).json({ error: "Forbidden" });
        return;
      }
      if (!moduleManager.isModuleEnabled(moduleId)) {
        res.status(404).json({ error: "Module not found", moduleId });
        return;
      }
      try {
        const result = await handler({
          params: (req.params as Record<string, string>) ?? {},
          query: (req.query as Record<string, unknown>) ?? {},
          body: req.body,
          user: { id: session.user.id, role: session.user.role }
        });
        res.json(result);
      } catch (err) {
        if (err instanceof ModuleRouteError) {
          res.status(err.status).json({
            error: err.message,
            ...(err.code ? { code: err.code } : {}),
            moduleId
          });
          return;
        }
        recordModuleError(moduleId, "route", `/api/admin/modules${fullPath}`, err);
        res.status(500).json({ error: "Module route error", moduleId });
      }
    });
  }

  function registerCoreMultiLangAdminRoute(
    method: "get" | "post" | "put" | "patch" | "delete",
    routePath: string,
    handler: express.RequestHandler
  ): void {
    const normalized = routePath.startsWith("/") ? routePath : `/${routePath}`;
    multilangAdminRouter[method](normalized, async (req, res, next) => {
      if (!verifyCsrfRequest(req)) {
        res.status(403).json({ error: "CSRF validation failed" });
        return;
      }
      const session = await requireAdminAuth(db?.db, req, res);
      if (!session) return;
      (req as express.Request & { user?: unknown }).user = session.user;
      if (session.user.role !== "admin" && session.user.role !== "editor") {
        res.status(403).json({ error: "Forbidden" });
        return;
      }
      try {
        await handler(req, res, next);
      } catch (err) {
        log("error", "Multi-Lang admin route error", {
          route: `/api/admin/multilang${normalized}`,
          error: err instanceof Error ? err.message : String(err)
        });
        if (!res.headersSent) {
          res.status(500).json({ error: "Multi-Lang route error" });
        }
      }
    });
  }

  async function bootModules(): Promise<void> {
    if (modulesBooted) return;
    modulesBooted = true;
    registerCoreMultiLang({
      moduleId: "multilang",
      db: db?.db,
      siteConfig: options?.siteConfig ?? {},
      moduleConfig: {},
      isEnabled: () => true,
      events: {
        on: (event, handler) => {
          const list = eventListeners.get(event) ?? [];
          list.push({
            pluginId: "multilang",
            handler: handler as EventCallback,
            isModule: true,
            isEnabled: () => true
          });
          eventListeners.set(event, list);
        }
      },
      filters: {
        add: (hook, handler) => {
          const list = filterHandlers.get(hook) ?? [];
          list.push({
            pluginId: "multilang",
            handler: handler as FilterCallback,
            isModule: true,
            isEnabled: () => true
          });
          filterHandlers.set(hook, list);
        }
      },
      publicRoutes: {
        get: () => {},
        post: () => {},
        use: () => {}
      },
      adminRoutes: {
        get: (routePath, handler) => registerCoreMultiLangAdminRoute("get", routePath, handler as express.RequestHandler),
        post: (routePath, handler) => registerCoreMultiLangAdminRoute("post", routePath, handler as express.RequestHandler),
        put: (routePath, handler) => registerCoreMultiLangAdminRoute("put", routePath, handler as express.RequestHandler),
        patch: (routePath, handler) => registerCoreMultiLangAdminRoute("patch", routePath, handler as express.RequestHandler),
        delete: (routePath, handler) => registerCoreMultiLangAdminRoute("delete", routePath, handler as express.RequestHandler)
      },
      publicMiddlewares: {
        use: () => {}
      },
      services: {
        register: (name, service) => {
          services.set(name, service);
        },
        get: <T = unknown>(name: string) => services.get(name) as T | undefined
      },
      logger: {
        info: (msg, meta) => log("info", msg, { feature: "multilang", ...meta }),
        warn: (msg, meta) => log("warn", msg, { feature: "multilang", ...meta }),
        error: (msg, meta) => log("error", msg, { feature: "multilang", ...meta })
      }
    });
    await moduleManager.loadFromDatabase();

    for (const def of allModules) {
      const ctx: CoreModuleContext = {
        moduleId: def.id,
        db: db?.db,
        siteConfig: options?.siteConfig ?? {},
        moduleConfig: (options?.siteConfig?.modules?.[def.id] as Record<string, unknown>) ?? {},
        isEnabled: () => moduleManager.isModuleEnabled(def.id),
        secrets: {
          get: (key) => moduleSecrets.get(key),
          has: (key) => moduleSecrets.has(key)
        },
        onClose: (handler) => {
          closeHandlers.push({ moduleId: def.id, handler });
        },
        authorizeContentStatusChange: (guard) => {
          contentStatusGuards.push({
            moduleId: def.id,
            guard,
            isEnabled: () => moduleManager.isModuleEnabled(def.id)
          });
        },
        events: {
          on: (event, handler) => {
            const list = eventListeners.get(event) ?? [];
            list.push({
              pluginId: def.id,
              handler: handler as EventCallback,
              isModule: true,
              isEnabled: () => moduleManager.isModuleEnabled(def.id)
            });
            eventListeners.set(event, list);
          }
        },
        filters: {
          add: (hook, handler) => {
            const list = filterHandlers.get(hook) ?? [];
            list.push({
              pluginId: def.id,
              handler: handler as FilterCallback,
              isModule: true,
              isEnabled: () => moduleManager.isModuleEnabled(def.id)
            });
            filterHandlers.set(hook, list);
          }
        },
        publicRoutes: {
          get: (routePath, handler) => registerModulePublicRoute(def.id, "get", routePath, handler),
          post: (routePath, handler) => registerModulePublicRoute(def.id, "post", routePath, handler),
          use: (routePath, handler) => registerModulePublicUse(def.id, routePath, handler)
        },
        adminRoutes: {
          get: (routePath, handler, routeOptions) =>
            registerModuleAdminRoute(def.id, "get", routePath, handler, routeOptions),
          post: (routePath, handler, routeOptions) =>
            registerModuleAdminRoute(def.id, "post", routePath, handler, routeOptions),
          put: (routePath, handler, routeOptions) =>
            registerModuleAdminRoute(def.id, "put", routePath, handler, routeOptions),
          patch: (routePath, handler, routeOptions) =>
            registerModuleAdminRoute(def.id, "patch", routePath, handler, routeOptions),
          delete: (routePath, handler, routeOptions) =>
            registerModuleAdminRoute(def.id, "delete", routePath, handler, routeOptions)
        },
        publicMiddlewares: {
          use: (handler) => {
            publicMiddlewares.push({
              pluginId: def.id,
              handler: (req, res, next) => {
                if (!moduleManager.isModuleEnabled(def.id)) {
                  next();
                  return;
                }
                return handler(req, res, next);
              }
            });
          }
        },
        services: {
          register: (name, service) => {
            services.set(name, service);
          },
          get: <T = unknown>(name: string) => services.get(name) as T | undefined
        },
        logger: {
          info: (msg, meta) => log("info", msg, { moduleId: def.id, ...meta }),
          warn: (msg, meta) => log("warn", msg, { moduleId: def.id, ...meta }),
          error: (msg, meta) => log("error", msg, { moduleId: def.id, ...meta })
        }
      };

      try {
        await def.setup(ctx);
      } catch (err) {
        recordModuleError(def.id, "setup", def.id, err);
      }
    }
  }

  function registerPluginRoute(
    pluginId: string,
    prefix: string | undefined,
    method: "get" | "post",
    routePath: string,
    handler: RouteHandler
  ) {
    if (!prefix) {
      throw new PermissionError(pluginId, "routesPrefix is not declared in plugin.json");
    }
    const normalizedPrefix = prefix.startsWith("/") ? prefix : `/${prefix}`;
    const normalizedPath = routePath.startsWith("/") ? routePath : `/${routePath}`;
    const fullPath = `${normalizedPrefix.replace(/\/$/, "")}${normalizedPath}`;

    if (isReservedCorePath(normalizedPrefix) || isReservedCorePath(fullPath)) {
      throw new PermissionError(
        pluginId,
        `Route "${fullPath}" conflicts with reserved core prefix`
      );
    }

    pluginRouter[method](fullPath, async (req, res) => {
      try {
        const result = await handler({
          params: (req.params as Record<string, string>) ?? {},
          query: (req.query as Record<string, unknown>) ?? {},
          body: req.body
        });
        res.json(result);
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err));
        pluginErrors.push({ pluginId, phase: "route", target: fullPath, error });
        if (error instanceof PermissionError) {
          res.status(403).json({ error: error.message, pluginId });
          return;
        }
        res.status(500).json({ error: "Plugin route error", pluginId });
      }
    });
  }

  async function loadPluginFromDir(pluginDir: string): Promise<PluginManifest> {
    const manifestPath = path.join(pluginDir, "plugin.json");
    const rawManifest = await readFile(manifestPath, "utf-8");
    const manifest = JSON.parse(rawManifest) as PluginManifest;

    if (!manifest.id || !manifest.entry) {
      throw new Error(`Invalid plugin.json at ${manifestPath}: missing id or entry`);
    }

    const entryPath = path.resolve(pluginDir, manifest.entry);
    const mod = (await import(pathToFileURL(entryPath).href)) as {
      default?: PluginDefinition;
    };

    const plugin = mod.default;
    if (!plugin || typeof plugin.setup !== "function") {
      throw new Error(`Plugin "${manifest.id}" must default-export definePlugin(...)`);
    }

    const ctx: PluginContext = {
      pluginId: manifest.id,
      events: {
        on: (event, handler) => {
          const list = eventListeners.get(event) ?? [];
          list.push({ pluginId: manifest.id, handler: handler as EventCallback });
          eventListeners.set(event, list);
        },
        emit: emitEvent
      },
      filters: {
        register: (hook, handler) => {
          const list = filterHandlers.get(hook) ?? [];
          list.push({ pluginId: manifest.id, handler: handler as FilterCallback });
          filterHandlers.set(hook, list);
        },
        apply: applyFilters
      },
      routes: {
        get: (routePath, handler) =>
          registerPluginRoute(manifest.id, manifest.permissions?.routesPrefix, "get", routePath, handler),
        post: (routePath, handler) =>
          registerPluginRoute(manifest.id, manifest.permissions?.routesPrefix, "post", routePath, handler)
      },
      publicMiddlewares: {
        use: (handler, order) => {
          publicMiddlewares.push({ pluginId: manifest.id, handler, order });
        }
      },
      services: {
        register: (name, service) => {
          services.set(name, service);
        },
        get: <T = unknown>(name: string) => services.get(name) as T | undefined
      },
      data: data.createScoped(manifest.id, manifest.permissions?.collections ?? []),
      logger: {
        info: (msg, meta) => log("info", msg, { pluginId: manifest.id, ...meta }),
        warn: (msg, meta) => log("warn", msg, { pluginId: manifest.id, ...meta }),
        error: (msg, meta) => log("error", msg, { pluginId: manifest.id, ...meta })
      }
    };

    await plugin.setup(ctx);
    loadedPlugins.set(manifest.id, manifest);
    return manifest;
  }

  async function loadTheme(themeId: string): Promise<LoadedTheme | undefined> {
    if (!options?.themesDir) {
      return undefined;
    }
    const theme = await loadThemeFromDir(options.themesDir, themeId);
    loadedTheme = theme;
    return theme;
  }

  async function listen(port: number, host = "0.0.0.0"): Promise<Server> {
    await bootModules();

    const p = await PlatformExpress.bootstrap(TsedServer, {
      httpPort: false,
      httpsPort: false,
      logger: {
        level: enableLog ? "info" : "off"
      }
    });

    const healthController = p.injector.get<HealthController>(HealthController);
    healthController?.setStatusProvider({
      isReady: () => isReady,
      getLoadedPluginIds: () => Array.from(loadedPlugins.keys()),
      checkDatabase: async () => {
        if (!db) return "none";
        try {
          await db.ping();
          return "connected";
        } catch {
          return "unreachable";
        }
      }
    });

    const authController = p.injector.get<AuthController>(AuthController);
    authController?.setDependencies({
      db: db?.db,
      emitEvent
    });

    const metaController = p.injector.get<MetaController>(MetaController);
    metaController?.setDependencies({
      db: db?.db,
      applyFilters
    });

    const uploadsDir = options?.uploadsDir;
    const mediaController = p.injector.get<MediaController>(MediaController);
    mediaController?.setDependencies({
      db: db?.db,
      uploadsDir,
      emitEvent,
      applyFilters
    });

    const termController = p.injector.get<TermController>(TermController);
    termController?.setDependencies({
      db: db?.db,
      applyFilters,
      emitEvent
    });

    const menuController = p.injector.get<MenuController>(MenuController);
    menuController?.setDependencies({
      db: db?.db,
      applyFilters,
      emitEvent
    });

    const contentController = p.injector.get<ContentController>(ContentController);
    contentController?.setDependencies({
      db: db?.db,
      applyFilters,
      emitEvent,
      authorizeStatusChange: authorizeContentStatusChange
    });

    const settingsController = p.injector.get<SettingsController>(SettingsController);
    settingsController?.setDependencies({
      db: db?.db
    });

    const userController = p.injector.get<UserController>(UserController);
    userController?.setDependencies({
      db: db?.db
    });

    const modulesController = p.injector.get<ModulesController>(ModulesController);
    modulesController?.setDependencies({
      db: db?.db,
      moduleManager,
      logger: {
        info: (msg, meta) => log("info", msg, meta),
        warn: (msg, meta) => log("warn", msg, meta),
        error: (msg, meta) => log("error", msg, meta)
      }
    });

    const rawApp = p.app.rawApp as Express;
    // ADR-003: Core Ts.ED routes mount BEFORE plugin routes.
    // Delegate only core HTTP paths to Ts.ED so its catch-all 404 handler
    // does not swallow plugin routes.
    if (uploadsDir) {
      app.use(
        "/uploads",
        express.static(path.resolve(uploadsDir), {
          index: false,
          fallthrough: false,
          setHeaders: (res) => {
            res.setHeader("X-Content-Type-Options", "nosniff");
          }
        })
      );
    }
    app.use("/api/admin/multilang", multilangAdminRouter);
    app.use("/api/admin/modules", moduleAdminRouter);
    app.use((req, res, next) => {
      if (isReservedCorePath(req.path)) {
        if (
          req.path === "/admin" ||
          req.path.startsWith("/admin/") ||
          req.path === "/themes" ||
          req.path.startsWith("/themes/")
        ) {
          next();
          return;
        }
        rawApp(req, res, next);
        return;
      }
      next();
    });
    // Unknown /api/admin/* must always return JSON 404
    app.use("/api/admin", (_req, res) => {
      res.status(404).json({ error: "Not found" });
    });
    // Unknown /api/auth/* must always return JSON 404
    app.use("/api/auth", (_req, res) => {
      res.status(404).json({ error: "Not found" });
    });

    // Admin SPA static assets and history fallback (degrades gracefully to 404 if absent)
    const rawAdminDistDir =
      options?.adminDistDir !== undefined ? options.adminDistDir : resolveDefaultAdminDistDir();
    const resolvedAdminDistDir = rawAdminDistDir ? path.resolve(rawAdminDistDir) : "";
    const adminIndexHtml = resolvedAdminDistDir
      ? path.join(resolvedAdminDistDir, "index.html")
      : "";
    if (resolvedAdminDistDir && existsSync(adminIndexHtml)) {
      app.use(
        "/admin/assets",
        express.static(path.join(resolvedAdminDistDir, "assets"), {
          index: false,
          fallthrough: false
        })
      );
      app.use("/admin", (req, res, next) => {
        if (req.method !== "GET" && req.method !== "HEAD") {
          next();
          return;
        }
        res.sendFile(adminIndexHtml);
      });
    } else {
      app.use("/admin", (_req, res) => {
        res.status(404).json({ error: "Admin UI not found" });
      });
    }

    app.use(pluginRouter);

    // Theme static assets strictly from <themesDir>/<themeId>/dist/
    const resolvedThemesDir = options?.themesDir ? path.resolve(options.themesDir) : undefined;
    if (resolvedThemesDir) {
      app.use("/themes/:themeId", (req, res) => {
        if (req.method !== "GET" && req.method !== "HEAD") {
          res.status(405).json({ error: "Method not allowed" });
          return;
        }
        const themeId = req.params.themeId;
        if (!themeId || !isValidThemeId(themeId)) {
          res.status(404).json({ error: "Theme asset not found" });
          return;
        }

        const rawRel = req.path.replace(/^\/+/, "");
        let decodedRel: string;
        try {
          decodedRel = decodeURIComponent(rawRel);
        } catch {
          res.status(400).json({ error: "Invalid asset path" });
          return;
        }

        if (
          !decodedRel ||
          decodedRel.includes("\0") ||
          decodedRel.includes("\\") ||
          decodedRel.split("/").includes("..")
        ) {
          res.status(404).json({ error: "Theme asset not found" });
          return;
        }

        const distDir = path.resolve(resolvedThemesDir, themeId, "dist");
        const targetPath = path.resolve(distDir, decodedRel);
        const rel = path.relative(distDir, targetPath);
        if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
          res.status(404).json({ error: "Theme asset not found" });
          return;
        }

        if (!existsSync(targetPath)) {
          res.status(404).json({ error: "Theme asset not found" });
          return;
        }

        res.setHeader("X-Content-Type-Options", "nosniff");
        if (targetPath.endsWith(".css")) {
          res.setHeader("Content-Type", "text/css; charset=utf-8");
        }
        res.sendFile(targetPath, (err) => {
          if (err && !res.headersSent) {
            res.status(404).json({ error: "Theme asset not found" });
          }
        });
      });
    }

    // Site-owned root-level static files (e.g. robots.txt, favicon.ico) from <siteDir>/public/
    // Mounted after core/admin/plugin/theme routes so it cannot shadow reserved paths,
    // and with index: false + fallthrough: true so "/" and unknown paths continue to CMS SSR.
    if (options?.publicDir) {
      app.use(
        express.static(path.resolve(options.publicDir), {
          index: false,
          fallthrough: true,
          dotfiles: "ignore",
          setHeaders: (res) => {
            res.setHeader("X-Content-Type-Options", "nosniff");
          }
        })
      );
    }

    app.use(modulePublicRouter);

    // ADR-003: 5-stage public SSR middleware pipeline mounts strictly LAST for GET/HEAD
    const publicOnly: express.RequestHandler = (req, res, next) => {
      if (req.method !== "GET" && req.method !== "HEAD") {
        next();
        return;
      }
      if (!db || (!loadedTheme && !options?.devThemeLoader)) {
        next();
        return;
      }
      next();
    };

    const resolveContextMiddleware = createResolveContextMiddleware({
      applyFilters,
      site: () => ({
        name: options?.siteConfig?.name ?? "Newsdify",
        domain: options?.siteConfig?.domain
      }),
      findHomePage: async () => {
        if (!db) return null;
        const repo = new SettingsRepository(db.db);
        const siteSettings = await repo.getByNamespace("site");
        const homePageId =
          typeof siteSettings?.homePageId === "string" ? siteSettings.homePageId : null;
        if (!homePageId) return null;
        const [row] = await db.db
          .select()
          .from(contents)
          .where(
            and(
              eq(contents.id, homePageId),
              eq(contents.type, "page"),
              eq(contents.status, "published")
            )
          )
          .limit(1);
        return (row as unknown as ContentDto) ?? null;
      },
      findRedirect: async (fromPath) => (db ? findRedirect(db.db, fromPath) : null),
      findContentByTypeAndSlug: async (type, slug, locale) =>
        db ? findContentByTypeAndSlug(db.db, type, slug, locale) : null,
      listPublishedContent: async (params) =>
        db ? listPublishedArticles(db.db, params) : { items: [], total: 0 },
      findTermByTaxonomyAndSlug: async (taxonomy, slug, locale) =>
        db ? findTermByTaxonomyAndSlug(db.db, taxonomy, slug, locale) : null,
      listPublishedContentByTerm: async (params) =>
        db ? listPublishedArticlesByTerm(db.db, params) : { items: [], total: 0 },
      searchPublishedContent: async ({ query, page, perPage, locale }) => {
        if (!db || !query.trim()) return { items: [], total: 0 };
        const offset = (page - 1) * perPage;
        const conditions = [
          eq(contents.status, "published"),
          eq(contents.type, "article"),
          sql`${contents.searchVector} @@ plainto_tsquery('simple', ${query})`
        ];
        if (locale) {
          conditions.push(eq(contents.locale, locale));
        }
        const whereClause = and(...conditions);
        const items = await db.db
          .select()
          .from(contents)
          .where(whereClause)
          .orderBy(desc(contents.publishedAt))
          .limit(perPage)
          .offset(offset);
        const [countRow] = await db.db
          .select({ count: sql<number>`count(*)::int` })
          .from(contents)
          .where(whereClause);
        return { items: items as unknown as ContentDto[], total: countRow?.count ?? 0 };
      },
      listCategories: async (locale) => (db ? listCategories(db.db, locale) : []),
      resolveMenus: async ({ locale, requestUrl }) => {
        if (!db) return {};
        const menuService = new MenuService(
          new MenuRepository(db.db),
          new MenuEventHook(),
          new MenuFilterHook()
        );
        const menus = await menuService.resolvePublicMenus({ locale, requestUrl });
        const filtered = await applyFilters("menu.resolve", {
          menus,
          locale,
          requestUrl
        });
        return filtered && typeof filtered === "object" && "menus" in filtered && filtered.menus
          ? (filtered.menus as Record<string, ResolvedMenuDto>)
          : menus;
      },
      onMenuResolveError: (err) => {
        log("error", "Failed to resolve public menus", {
          error: err instanceof Error ? err.message : String(err)
        });
      }
    });

    const redirectMiddleware = createRedirectMiddleware();
    const privateRouteGuardMiddleware = createPrivateRouteGuardMiddleware({ db: db?.db });
    const pluginPublicMiddlewareRunner = createPluginPublicMiddlewareRunner(
      () => publicMiddlewares,
      (pluginId, err) => {
        pluginErrors.push({
          pluginId,
          phase: "route",
          target: "publicMiddleware",
          error: err instanceof Error ? err : new Error(String(err))
        });
        log("error", "Plugin public middleware error", {
          pluginId,
          error: err instanceof Error ? err.message : String(err)
        });
      }
    );
    let activeDevTheme: LoadedTheme | undefined;
    const resolveTemplateMiddleware = createResolveTemplateMiddleware({
      getThemeOptions: () => {
        const theme = loadedTheme ?? activeDevTheme;
        return theme
          ? {
              theme: theme.module,
              themeId: theme.id,
              uiComponents: options?.uiComponents
            }
          : undefined;
      },
      emitEvent,
      applyFilters,
      onError: (err, ctx) => {
        const theme = loadedTheme ?? activeDevTheme;
        log("error", "Theme SSR render failed", {
          themeId: theme?.id,
          path: ctx.requestUrl,
          error: err instanceof Error ? err.message : String(err)
        });
      }
    });

    app.use(async (req, res, next) => {
      if (req.method !== "GET" && req.method !== "HEAD") {
        next();
        return;
      }
      if (!db || (!loadedTheme && !options?.devThemeLoader)) {
        next();
        return;
      }
      if (!loadedTheme && options?.devThemeLoader) {
        try {
          const mod = await options.devThemeLoader.loadTheme();
          activeDevTheme = {
            id: options.devThemeLoader.id,
            module: mod as LoadedTheme["module"]
          } as LoadedTheme;
        } catch (err) {
          log("error", "Dev theme loader failed", {
            themeId: options.devThemeLoader.id,
            path: req.path,
            error: err instanceof Error ? err.message : String(err)
          });
          res
            .status(500)
            .setHeader("Content-Type", "text/html; charset=utf-8")
            .send(
              '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Error</title></head><body><main><h1>500 — Internal Server Error</h1><p>Something went wrong while rendering this page.</p></main></body></html>'
            );
          return;
        }
      }
      publicOnly(req, res, (err) => {
        if (err) {
          next(err);
          return;
        }
        resolveContextMiddleware(req, res, (err2) => {
          if (err2) {
            next(err2);
            return;
          }
          redirectMiddleware(req, res, (err3) => {
            if (err3) {
              next(err3);
              return;
            }
            privateRouteGuardMiddleware(req, res, (err4) => {
              if (err4) {
                next(err4);
                return;
              }
              pluginPublicMiddlewareRunner(req, res, (err5) => {
                if (err5) {
                  next(err5);
                  return;
                }
                resolveTemplateMiddleware(req, res, next);
              });
            });
          });
        });
      });
    });

    platform = p;
    const httpServer = createServer(app);
    return new Promise((resolve, reject) => {
      httpServer.listen(port, host, () => {
        server = httpServer;
        resolve(httpServer);
      });
      httpServer.on("error", reject);
    });
  }

  async function close(): Promise<void> {
    const handlersToRun = closeHandlers.splice(0, closeHandlers.length);
    for (const { moduleId, handler } of handlersToRun) {
      try {
        await handler();
      } catch (err) {
        recordModuleError(moduleId, "close", moduleId, err);
      }
    }

    const s = server;
    const p = platform;
    const activeDb = db;
    server = undefined;
    platform = undefined;
    db = undefined;

    if (s) {
      await new Promise<void>((resolve, reject) => {
        s.close((err) => (err ? reject(err) : resolve()));
      });
    }
    if (p) {
      await p.stop();
    }
    if (activeDb) {
      await activeDb.close();
    }
  }

  return {
    app,
    data,
    loadedPlugins,
    get loadedTheme() {
      return loadedTheme;
    },
    pluginErrors,
    moduleManager,
    moduleErrors,
    loadPluginFromDir,
    loadTheme,
    markReady: () => {
      isReady = true;
    },
    emitEvent,
    applyFilters,
    authorizeContentStatusChange,
    getService: <T = unknown>(name: string) => services.get(name) as T | undefined,
    listen,
    close
  };
}
