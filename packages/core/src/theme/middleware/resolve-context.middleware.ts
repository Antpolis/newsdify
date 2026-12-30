import type { RequestHandler } from "express";
import type { ContentDto } from "../../dto/content.dto.ts";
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

export interface ResolveContextMiddlewareDeps {
  registry?: UrlPatternRegistry;
  site: UiSiteInfo | (() => UiSiteInfo | Promise<UiSiteInfo>);
  perPage?: number;
  findRedirect?: (fromPath: string) => Promise<UiRedirectTarget | null>;
  findHomePage?: () => Promise<ContentDto | null>;
  findContentByTypeAndSlug: (type: string, slug: string) => Promise<ContentDto | null>;
  listPublishedContent: (opts: {
    page: number;
    perPage: number;
  }) => Promise<{ items: ContentDto[]; total: number }>;
  findTermByTaxonomyAndSlug: (taxonomy: string, slug: string) => Promise<TermDto | null>;
  listPublishedContentByTerm: (opts: {
    termId: string;
    page: number;
    perPage: number;
  }) => Promise<{ items: ContentDto[]; total: number }>;
  searchPublishedContent?: (opts: {
    query: string;
    page: number;
    perPage: number;
  }) => Promise<{ items: ContentDto[]; total: number }>;
  listCategories?: () => Promise<TermDto[]>;
  applyFilters?: <T = unknown>(hook: string, initialValue: T) => Promise<T>;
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
    data: null
  };
}

export function createResolveContextMiddleware(
  deps: ResolveContextMiddlewareDeps
): RequestHandler {
  const registry = deps.registry ?? createDefaultUrlPatternRegistry();
  const perPage = deps.perPage ?? DEFAULT_PER_PAGE;

  return async (req, _res, next) => {
    try {
      const requestUrl = req.path || "/";
      const canonicalUrl = normalizePathname(requestUrl);
      const site = typeof deps.site === "function" ? await deps.site() : deps.site;
      const categories = deps.listCategories ? await deps.listCategories() : [];

      if (deps.findRedirect) {
        const redirect = await deps.findRedirect(canonicalUrl);
        if (redirect) {
          req.uiContext = await applyContextResolvedFilter(
            deps.applyFilters,
            buildNotFoundContext(requestUrl, canonicalUrl, site, categories, redirect)
          );
          next();
          return;
        }
      }

      const matched = registry.match(canonicalUrl);
      if (!matched) {
        req.uiContext = await applyContextResolvedFilter(
          deps.applyFilters,
          buildNotFoundContext(requestUrl, canonicalUrl, site, categories)
        );
        next();
        return;
      }

      const page = parsePageParam(req.query as { page?: string | string[] });

      if (matched.kind === "content" && matched.type === "home") {
        const [{ items, total }, homePage] = await Promise.all([
          deps.listPublishedContent({ page, perPage }),
          deps.findHomePage ? deps.findHomePage() : Promise.resolve(null)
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
            ? await deps.searchPublishedContent({ query, page, perPage })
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
        const content = await deps.findContentByTypeAndSlug(matched.type, slug);
        if (!content) {
          req.uiContext = await applyContextResolvedFilter(
            deps.applyFilters,
            buildNotFoundContext(requestUrl, canonicalUrl, site, categories)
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
          data: content
        };
        req.uiContext = await applyContextResolvedFilter(deps.applyFilters, context);
        next();
        return;
      }

      const slug = matched.params.slug ?? "";
      const term = await deps.findTermByTaxonomyAndSlug(matched.taxonomy, slug);
      if (!term) {
        req.uiContext = await applyContextResolvedFilter(
          deps.applyFilters,
          buildNotFoundContext(requestUrl, canonicalUrl, site, categories)
        );
        next();
        return;
      }

      const { items, total } = await deps.listPublishedContentByTerm({
        termId: term.id ?? term.slug,
        page,
        perPage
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
