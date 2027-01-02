import type { RequestHandler } from "express";
import type { ContentDto } from "../../dto/content.dto.ts";
import type { ResolvedMenuDto } from "../../dto/menu.dto.ts";
import type { TermDto } from "../../dto/term.dto.ts";
import type {
  ContentContext,
  NotFoundContext,
  TermContext,
  UiContext,
  UiPagination,
  UiRedirectTarget,
  UiSiteInfo
} from "../../interfaces/ui-context.ts";
import { DEFAULT_PER_PAGE, parsePageParam } from "../resolve-url.ts";
import {
  createDefaultUrlPatternRegistry,
  normalizePathname,
  type UrlPatternRegistry
} from "../url-pattern-registry.ts";

export interface ResolvedLocalePayload {
  pathname: string;
  query?: Record<string, unknown>;
  locale?: string;
  dir?: "ltr" | "rtl";
  localePrefix?: string;
  strippedPathname: string;
  redirect?: UiRedirectTarget;
}

export interface ResolveContextMiddlewareDeps {
  registry?: UrlPatternRegistry;
  site: UiSiteInfo | (() => UiSiteInfo | Promise<UiSiteInfo>);
  perPage?: number;
  findRedirect?: (fromPath: string) => Promise<UiRedirectTarget | null>;
  findHomePage?: (locale?: string) => Promise<ContentDto | null>;
  findContentByTypeAndSlug: (
    type: string,
    slug: string,
    locale?: string
  ) => Promise<ContentDto | null>;
  listPublishedContent: (opts: {
    page: number;
    perPage: number;
    locale?: string;
  }) => Promise<{ items: ContentDto[]; total: number }>;
  findTermByTaxonomyAndSlug: (
    taxonomy: string,
    slug: string,
    locale?: string
  ) => Promise<TermDto | null>;
  listPublishedContentByTerm: (opts: {
    termId: string;
    page: number;
    perPage: number;
    locale?: string;
  }) => Promise<{ items: ContentDto[]; total: number }>;
  searchPublishedContent?: (opts: {
    query: string;
    page: number;
    perPage: number;
    locale?: string;
  }) => Promise<{ items: ContentDto[]; total: number }>;
  listCategories?: (locale?: string) => Promise<TermDto[]>;
  resolveMenus?: (opts: {
    locale?: string;
    requestUrl: string;
  }) => Promise<Record<string, ResolvedMenuDto>>;
  onMenuResolveError?: (err: unknown) => void;
  applyFilters?: <T = unknown>(hook: string, initialValue: T) => Promise<T>;
}

async function applyResolveLocaleFilter(
  applyFilters: ResolveContextMiddlewareDeps["applyFilters"],
  pathname: string,
  query: Record<string, unknown>
): Promise<ResolvedLocalePayload> {
  const initial: ResolvedLocalePayload = {
    pathname,
    query,
    locale: undefined,
    strippedPathname: pathname,
    redirect: undefined
  };
  if (!applyFilters) {
    return initial;
  }
  try {
    const filtered = await applyFilters<ResolvedLocalePayload>(
      "public.route.resolve_locale",
      initial
    );
    if (!filtered || typeof filtered !== "object") {
      return initial;
    }
    return {
      ...initial,
      ...filtered,
      strippedPathname:
        typeof filtered.strippedPathname === "string" &&
        filtered.strippedPathname.startsWith("/")
          ? filtered.strippedPathname
          : pathname
    };
  } catch {
    return initial;
  }
}

async function applyContextResolvedFilter(
  applyFilters: ResolveContextMiddlewareDeps["applyFilters"],
  context: UiContext
): Promise<UiContext> {
  if (!applyFilters) {
    return context;
  }
  try {
    const filtered = await applyFilters<UiContext>("public.context.resolved", context);
    return filtered && typeof filtered === "object" ? filtered : context;
  } catch {
    return context;
  }
}

function buildPagination(page: number, perPage: number, total: number): UiPagination {
  return {
    page,
    perPage,
    total,
    totalPages: total === 0 ? 0 : Math.ceil(total / perPage)
  };
}

function buildNotFoundContext(
  requestUrl: string,
  canonicalUrl: string,
  site: UiSiteInfo,
  categories: TermDto[],
  menus: Record<string, ResolvedMenuDto>,
  redirect?: UiRedirectTarget
): NotFoundContext {
  return {
    kind: "not_found",
    statusCode: 404,
    requestUrl,
    canonicalUrl,
    ...(redirect ? { redirect } : {}),
    site,
    seo: {
      title: `Not Found | ${site.name}`,
      canonicalUrl,
      ogType: "website"
    },
    categories,
    menus,
    data: null
  };
}

export function createResolveContextMiddleware(
  deps: ResolveContextMiddlewareDeps
): RequestHandler {
  const registry = deps.registry ?? createDefaultUrlPatternRegistry();
  const perPage = deps.perPage ?? DEFAULT_PER_PAGE;

  return async (req, res, next) => {
    try {
      const requestUrl = req.path || "/";
      const canonicalUrl = normalizePathname(requestUrl);
      const site = typeof deps.site === "function" ? await deps.site() : deps.site;

      const localeResult = await applyResolveLocaleFilter(
        deps.applyFilters,
        canonicalUrl,
        (req.query ?? {}) as Record<string, unknown>
      );
      const activeLocale = localeResult.locale;
      const strippedPathname = localeResult.strippedPathname;

      if (activeLocale) {
        (req as unknown as Record<string, unknown>).resolvedLocale = {
          locale: activeLocale,
          dir: localeResult.dir,
          localePrefix: localeResult.localePrefix ?? ""
        };
        if (res && res.locals) {
          res.locals.locale = activeLocale;
        }
      }

      const categories = deps.listCategories ? await deps.listCategories(activeLocale) : [];

      let menus: Record<string, ResolvedMenuDto> = {};
      if (deps.resolveMenus) {
        try {
          const resolved = await deps.resolveMenus({
            locale: activeLocale,
            requestUrl: canonicalUrl
          });
          if (resolved && typeof resolved === "object") {
            menus = resolved;
          }
        } catch (err) {
          deps.onMenuResolveError?.(err);
          menus = {};
        }
      }

      if (
        localeResult.redirect &&
        typeof localeResult.redirect.to === "string" &&
        localeResult.redirect.to.startsWith("/") &&
        !localeResult.redirect.to.startsWith("//")
      ) {
        req.uiContext = await applyContextResolvedFilter(
          deps.applyFilters,
          buildNotFoundContext(
            requestUrl,
            canonicalUrl,
            site,
            categories,
            menus,
            localeResult.redirect
          )
        );
        next();
        return;
      }

      if (deps.findRedirect) {
        const redirect = await deps.findRedirect(canonicalUrl);
        if (redirect) {
          req.uiContext = await applyContextResolvedFilter(
            deps.applyFilters,
            buildNotFoundContext(requestUrl, canonicalUrl, site, categories, menus, redirect)
          );
          next();
          return;
        }
      }

      const matched = registry.match(strippedPathname);
      if (!matched) {
        req.uiContext = await applyContextResolvedFilter(
          deps.applyFilters,
          buildNotFoundContext(requestUrl, canonicalUrl, site, categories, menus)
        );
        next();
        return;
      }

      const page = parsePageParam(req.query as { page?: string | string[] });

      if (matched.kind === "content" && matched.type === "home") {
        const [{ items, total }, homePage] = await Promise.all([
          deps.listPublishedContent({ page, perPage, locale: activeLocale }),
          deps.findHomePage ? deps.findHomePage(activeLocale) : Promise.resolve(null)
        ]);
        const context: ContentContext = {
          kind: "content",
          type: "home",
          statusCode: 200,
          requestUrl,
          canonicalUrl,
          site,
          seo: {
            title: homePage?.title || site.name,
            description: homePage?.excerpt || site.description,
            canonicalUrl,
            ogType: "website"
          },
          categories,
          menus,
          data: homePage,
          items,
          pagination: buildPagination(page, perPage, total)
        };
        req.uiContext = await applyContextResolvedFilter(deps.applyFilters, context);
        next();
        return;
      }

      if (matched.kind === "content" && matched.type === "search") {
        const rawQ = req.query?.q;
        const query = typeof rawQ === "string" ? rawQ.trim() : "";
        const { items, total } =
          query && deps.searchPublishedContent
            ? await deps.searchPublishedContent({ query, page, perPage, locale: activeLocale })
            : { items: [], total: 0 };
        const context: ContentContext = {
          kind: "content",
          type: "search",
          statusCode: 200,
          requestUrl: req.originalUrl || requestUrl,
          canonicalUrl,
          site,
          seo: {
            title: query ? `Search: ${query} | ${site.name}` : `Search | ${site.name}`,
            description: site.description,
            canonicalUrl,
            ogType: "website"
          },
          categories,
          menus,
          data: null,
          items,
          pagination: buildPagination(page, perPage, total)
        };
        req.uiContext = await applyContextResolvedFilter(deps.applyFilters, context);
        next();
        return;
      }

      if (matched.kind === "content") {
        const slug = matched.params.slug ?? "";
        const content = await deps.findContentByTypeAndSlug(matched.type, slug, activeLocale);
        if (!content) {
          req.uiContext = await applyContextResolvedFilter(
            deps.applyFilters,
            buildNotFoundContext(requestUrl, canonicalUrl, site, categories, menus)
          );
          next();
          return;
        }
        const context: ContentContext = {
          kind: "content",
          type: matched.type,
          statusCode: 200,
          requestUrl,
          canonicalUrl,
          site,
          seo: {
            title: content.title,
            description: content.excerpt || site.description,
            canonicalUrl,
            ogType: matched.type === "article" ? "article" : "website"
          },
          categories,
          menus,
          data: content
        };
        req.uiContext = await applyContextResolvedFilter(deps.applyFilters, context);
        next();
        return;
      }

      const slug = matched.params.slug ?? "";
      const term = await deps.findTermByTaxonomyAndSlug(matched.taxonomy, slug, activeLocale);
      if (!term) {
        req.uiContext = await applyContextResolvedFilter(
          deps.applyFilters,
          buildNotFoundContext(requestUrl, canonicalUrl, site, categories, menus)
        );
        next();
        return;
      }

      const { items, total } = await deps.listPublishedContentByTerm({
        termId: term.id ?? term.slug,
        page,
        perPage,
        locale: activeLocale
      });
      const context: TermContext = {
        kind: "term",
        taxonomy: matched.taxonomy,
        statusCode: 200,
        requestUrl,
        canonicalUrl,
        site,
        seo: {
          title: term.name,
          description: term.description || site.description,
          canonicalUrl,
          ogType: "website"
        },
        categories,
        menus,
        data: term,
        items,
        pagination: buildPagination(page, perPage, total)
      };
      req.uiContext = await applyContextResolvedFilter(deps.applyFilters, context);
      next();
    } catch (err) {
      next(err);
    }
  };
}
