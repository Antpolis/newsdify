export {
  matchPublicRoute,
  getTemplateCandidates,
  resolveTemplate,
  isSafeRedirectTarget,
  type ResolvedPublicRouteKind,
  type ResolvedPublicRoute,
  type TemplateHierarchyFilterPayload,
  type TemplateHierarchyFilter
} from "./hierarchy.js";

export {
  renderThemePage,
  escapeHtml,
  type CompiledThemeModule,
  type ThemeSeoMetadata,
  type RenderThemePageOptions,
  type RenderThemePageResult
} from "./ssr.js";

export {
  resolveUrl,
  parsePageParam,
  DEFAULT_PER_PAGE,
  type ResolveUrlQuery,
  type ResolveUrlRedirectResult,
  type ResolveUrlPageResult,
  type ResolveUrlResult
} from "./resolve-url.js";

export {
  loadThemeFromDir,
  isValidThemeId,
  THEME_ID_RE,
  type ThemeManifest,
  type LoadedTheme
} from "./loader.js";

export {
  UrlPatternRegistry,
  createDefaultUrlPatternRegistry,
  normalizePathname,
  RESERVED_URL_PREFIXES,
  type UrlPatternEntry,
  type MatchedUrlPattern
} from "./url-pattern-registry.js";

export {
  createResolveContextMiddleware,
  type ResolveContextMiddlewareDeps
} from "./middleware/resolve-context.middleware.js";

export { createRedirectMiddleware } from "./middleware/redirect.middleware.js";

export {
  createPrivateRouteGuardMiddleware,
  type PrivateRouteGuardDeps
} from "./middleware/private-route-guard.middleware.js";

export {
  createPluginPublicMiddlewareRunner,
  type RegisteredPluginPublicMiddleware
} from "./middleware/plugin-public-middleware.js";
