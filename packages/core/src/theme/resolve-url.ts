import { and, asc, count, desc, eq, inArray, sql } from "drizzle-orm";
import {
  content_terms,
  contents,
  media,
  redirects,
  terms,
  type NewsdifyDatabase
} from "../db/index.js";
import type { SiteConfig } from "../interfaces/index.js";
import {
  isSafeRedirectTarget,
  type ResolvedPublicRoute
} from "./hierarchy.js";
import { createDefaultUrlPatternRegistry } from "./url-pattern-registry.js";

interface PublicSite {
  name: string;
  domain?: string;
  description?: string;
}

interface PublicMedia {
  url: string;
  alt?: string;
  width?: number;
  height?: number;
}

interface PublicTermSummary {
  id?: string;
  name: string;
  slug: string;
  taxonomy?: string;
  description?: string;
  cover?: PublicMedia | null;
}

interface PublicArticleSummary {
  id?: string;
  title: string;
  slug: string;
  excerpt?: string;
  publishedAt?: string | Date | null;
  cover?: PublicMedia | null;
  categories?: PublicTermSummary[];
  primaryCategory?: PublicTermSummary | null;
}

interface PublicArticleDetail extends PublicArticleSummary {
  body: string;
  tags?: PublicTermSummary[];
}

interface PublicPageDetail {
  id?: string;
  title: string;
  slug: string;
  body: string;
  excerpt?: string;
  cover?: PublicMedia | null;
}

interface PublicPagination {
  page: number;
  perPage: number;
  total: number;
  totalPages: number;
}

interface PublicRouteInfo {
  kind: "home" | "category" | "article" | "page" | "not_found";
  pathname: string;
  slug?: string;
  page?: number;
}

interface PublicPageContext {
  site: PublicSite;
  route: PublicRouteInfo;
  article?: PublicArticleDetail | null;
  page?: PublicPageDetail | null;
  articles?: PublicArticleSummary[];
  category?: PublicTermSummary | null;
  categories?: PublicTermSummary[];
  pagination?: PublicPagination | null;
}

const defaultRegistry = createDefaultUrlPatternRegistry();

export const DEFAULT_PER_PAGE = 10;

export type ResolveUrlQuery =
  | Record<string, string | string[] | undefined>
  | URLSearchParams
  | undefined;

export interface ResolveUrlRedirectResult {
  kind: "redirect";
  toPath: string;
  statusCode: number;
}

export interface ResolveUrlPageResult {
  kind: "home" | "category" | "article" | "page" | "not_found";
  statusCode: 200 | 404;
  route: ResolvedPublicRoute;
  pageContext: PublicPageContext;
}

export type ResolveUrlResult = ResolveUrlRedirectResult | ResolveUrlPageResult;

function normalizePathname(raw: string): string {
  const withoutQuery = raw.split(/[?#]/, 1)[0] ?? "/";
  if (!withoutQuery || withoutQuery === "/") {
    return "/";
  }
  const withLeadingSlash = withoutQuery.startsWith("/")
    ? withoutQuery
    : `/${withoutQuery}`;
  return withLeadingSlash.length > 1 && withLeadingSlash.endsWith("/")
    ? withLeadingSlash.slice(0, -1)
    : withLeadingSlash;
}

export function parsePageParam(query?: ResolveUrlQuery): number {
  if (!query) {
    return 1;
  }
  const raw =
    query instanceof URLSearchParams
      ? query.get("page")
      : Array.isArray(query.page)
        ? query.page[0]
        : query.page;

  if (typeof raw !== "string") {
    return 1;
  }
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return 1;
  }
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : 1;
}

function toPublicSite(siteConfig: SiteConfig | PublicSite): PublicSite {
  return {
    name: siteConfig.name ?? "Newsdify",
    domain: siteConfig.domain,
    description: "description" in siteConfig ? siteConfig.description : undefined
  };
}

function buildPagination(page: number, total: number, perPage = DEFAULT_PER_PAGE): PublicPagination {
  return {
    page,
    perPage,
    total,
    totalPages: total === 0 ? 0 : Math.ceil(total / perPage)
  };
}

function notFoundResult(
  site: PublicSite,
  pathname: string,
  categories: PublicTermSummary[]
): ResolveUrlPageResult {
  const route: ResolvedPublicRoute = { kind: "not_found", pathname };
  return {
    kind: "not_found",
    statusCode: 404,
    route,
    pageContext: {
      site,
      route: { kind: "not_found", pathname },
      categories
    }
  };
}

async function loadSiteCategories(db: NewsdifyDatabase): Promise<PublicTermSummary[]> {
  const rows = await db
    .select({
      id: terms.id,
      name: terms.name,
      slug: terms.slug,
      taxonomy: terms.taxonomy,
      description: terms.description
    })
    .from(terms)
    .where(eq(terms.taxonomy, "category"))
    .orderBy(asc(terms.name));

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    slug: row.slug,
    taxonomy: row.taxonomy,
    description: row.description
  }));
}

async function loadMediaByIds(
  db: NewsdifyDatabase,
  ids: Array<string | null | undefined>
): Promise<Map<string, PublicMedia>> {
  const uniqueIds = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (uniqueIds.length === 0) {
    return new Map();
  }

  const rows = await db
    .select({
      id: media.id,
      path: media.path,
      alt: media.alt,
      width: media.width,
      height: media.height
    })
    .from(media)
    .where(inArray(media.id, uniqueIds));

  const map = new Map<string, PublicMedia>();
  for (const row of rows) {
    map.set(row.id, {
      url: row.path,
      alt: row.alt,
      width: row.width ?? undefined,
      height: row.height ?? undefined
    });
  }
  return map;
}

interface ContentTermGroup {
  categories: PublicTermSummary[];
  primaryCategory: PublicTermSummary | null;
  tags: PublicTermSummary[];
}

async function loadArticleTermsByContentIds(
  db: NewsdifyDatabase,
  contentIds: string[]
): Promise<Map<string, ContentTermGroup>> {
  const map = new Map<string, ContentTermGroup>();
  if (contentIds.length === 0) {
    return map;
  }

  const rows = await db
    .select({
      contentId: content_terms.contentId,
      isPrimary: content_terms.isPrimary,
      id: terms.id,
      taxonomy: terms.taxonomy,
      slug: terms.slug,
      name: terms.name,
      description: terms.description
    })
    .from(content_terms)
    .innerJoin(terms, eq(content_terms.termId, terms.id))
    .where(inArray(content_terms.contentId, contentIds))
    .orderBy(asc(terms.name));

  for (const row of rows) {
    let group = map.get(row.contentId);
    if (!group) {
      group = { categories: [], primaryCategory: null, tags: [] };
      map.set(row.contentId, group);
    }
    const summary: PublicTermSummary = {
      id: row.id,
      name: row.name,
      slug: row.slug,
      taxonomy: row.taxonomy,
      description: row.description
    };
    if (row.taxonomy === "category") {
      group.categories.push(summary);
      if (row.isPrimary || !group.primaryCategory) {
        group.primaryCategory = summary;
      }
    } else if (row.taxonomy === "tag") {
      group.tags.push(summary);
    }
  }

  return map;
}

/**
 * Resolves a public URL pathname against redirects and published PostgreSQL content.
 * Checks `redirects` first (rejecting unsafe targets via `isSafeRedirectTarget()`),
 * then resolves `/`, `/category/:slug`, `/article/:slug`, `/:slug`, or `not_found`.
 */
export async function resolveUrl(
  db: NewsdifyDatabase,
  pathname: string,
  query: ResolveUrlQuery,
  siteConfig: SiteConfig | PublicSite
): Promise<ResolveUrlResult> {
  const normalized = normalizePathname(pathname);

  // 1. Check redirects first
  const [redirectRow] = await db
    .select({
      toPath: redirects.toPath,
      statusCode: redirects.statusCode
    })
    .from(redirects)
    .where(eq(redirects.fromPath, normalized))
    .limit(1);

  if (redirectRow && isSafeRedirectTarget(redirectRow.toPath)) {
    return {
      kind: "redirect",
      toPath: redirectRow.toPath,
      statusCode: redirectRow.statusCode
    };
  }

  // 2. Match public route pattern via UrlPatternRegistry and load site navigation categories
  const patternMatch = defaultRegistry.match(normalized);
  const matched: ResolvedPublicRoute = !patternMatch
    ? { kind: "not_found", pathname: normalized }
    : patternMatch.kind === "content" && patternMatch.type === "home"
      ? { kind: "home", pathname: normalized }
      : patternMatch.kind === "term" && patternMatch.taxonomy === "category"
        ? {
            kind: "category",
            taxonomy: "category",
            slug: patternMatch.params.slug,
            pathname: normalized
          }
        : patternMatch.kind === "content" && patternMatch.type === "article"
          ? {
              kind: "article",
              type: "article",
              slug: patternMatch.params.slug,
              pathname: normalized
            }
          : patternMatch.kind === "content" && patternMatch.type === "page"
            ? {
                kind: "page",
                type: "page",
                slug: patternMatch.params.slug,
                pathname: normalized
              }
            : { kind: "not_found", pathname: normalized };
  const site = toPublicSite(siteConfig);
  const categories = await loadSiteCategories(db);

  if (matched.kind === "home") {
    const page = parsePageParam(query);
    const offset = (page - 1) * DEFAULT_PER_PAGE;
    const publishedArticleWhere = and(
      eq(contents.type, "article"),
      eq(contents.status, "published")
    );

    const [countRow] = await db
      .select({ total: count() })
      .from(contents)
      .where(publishedArticleWhere);
    const total = Number(countRow?.total ?? 0);

    const rows = await db
      .select({
        id: contents.id,
        title: contents.title,
        slug: contents.slug,
        excerpt: contents.excerpt,
        publishedAt: contents.publishedAt,
        coverMediaId: contents.coverMediaId
      })
      .from(contents)
      .where(publishedArticleWhere)
      .orderBy(sql`${contents.publishedAt} DESC NULLS LAST`, desc(contents.createdAt))
      .limit(DEFAULT_PER_PAGE)
      .offset(offset);

    const [mediaMap, termMap] = await Promise.all([
      loadMediaByIds(
        db,
        rows.map((r) => r.coverMediaId)
      ),
      loadArticleTermsByContentIds(
        db,
        rows.map((r) => r.id)
      )
    ]);

    const articles: PublicArticleSummary[] = rows.map((row) => {
      const termGroup = termMap.get(row.id);
      return {
        id: row.id,
        title: row.title,
        slug: row.slug,
        excerpt: row.excerpt,
        publishedAt: row.publishedAt,
        cover: row.coverMediaId ? (mediaMap.get(row.coverMediaId) ?? null) : null,
        categories: termGroup?.categories ?? [],
        primaryCategory: termGroup?.primaryCategory ?? null
      };
    });

    const route: ResolvedPublicRoute = { ...matched, page };
    return {
      kind: "home",
      statusCode: 200,
      route,
      pageContext: {
        site,
        route: { kind: "home", pathname: normalized, page },
        articles,
        categories,
        pagination: buildPagination(page, total)
      }
    };
  }

  if (matched.kind === "category" && matched.slug) {
    const [termRow] = await db
      .select({
        id: terms.id,
        taxonomy: terms.taxonomy,
        slug: terms.slug,
        name: terms.name,
        description: terms.description,
        coverMediaId: terms.coverMediaId
      })
      .from(terms)
      .where(and(eq(terms.taxonomy, "category"), eq(terms.slug, matched.slug)))
      .limit(1);

    if (!termRow) {
      return notFoundResult(site, normalized, categories);
    }

    const page = parsePageParam(query);
    const offset = (page - 1) * DEFAULT_PER_PAGE;
    const categoryArticleWhere = and(
      eq(content_terms.termId, termRow.id),
      eq(contents.type, "article"),
      eq(contents.status, "published")
    );

    const [countRow] = await db
      .select({ total: count() })
      .from(contents)
      .innerJoin(content_terms, eq(content_terms.contentId, contents.id))
      .where(categoryArticleWhere);
    const total = Number(countRow?.total ?? 0);

    const rows = await db
      .select({
        id: contents.id,
        title: contents.title,
        slug: contents.slug,
        excerpt: contents.excerpt,
        publishedAt: contents.publishedAt,
        coverMediaId: contents.coverMediaId
      })
      .from(contents)
      .innerJoin(content_terms, eq(content_terms.contentId, contents.id))
      .where(categoryArticleWhere)
      .orderBy(sql`${contents.publishedAt} DESC NULLS LAST`, desc(contents.createdAt))
      .limit(DEFAULT_PER_PAGE)
      .offset(offset);

    const [mediaMap, termMap] = await Promise.all([
      loadMediaByIds(db, [termRow.coverMediaId, ...rows.map((r) => r.coverMediaId)]),
      loadArticleTermsByContentIds(
        db,
        rows.map((r) => r.id)
      )
    ]);

    const category: PublicTermSummary = {
      id: termRow.id,
      name: termRow.name,
      slug: termRow.slug,
      taxonomy: termRow.taxonomy,
      description: termRow.description,
      cover: termRow.coverMediaId ? (mediaMap.get(termRow.coverMediaId) ?? null) : null
    };

    const articles: PublicArticleSummary[] = rows.map((row) => {
      const termGroup = termMap.get(row.id);
      return {
        id: row.id,
        title: row.title,
        slug: row.slug,
        excerpt: row.excerpt,
        publishedAt: row.publishedAt,
        cover: row.coverMediaId ? (mediaMap.get(row.coverMediaId) ?? null) : null,
        categories: termGroup?.categories ?? [],
        primaryCategory: termGroup?.primaryCategory ?? null
      };
    });

    const route: ResolvedPublicRoute = { ...matched, page };
    return {
      kind: "category",
      statusCode: 200,
      route,
      pageContext: {
        site,
        route: { kind: "category", pathname: normalized, slug: matched.slug, page },
        category,
        articles,
        categories,
        pagination: buildPagination(page, total)
      }
    };
  }

  if (matched.kind === "article" && matched.slug) {
    const [row] = await db
      .select({
        id: contents.id,
        title: contents.title,
        slug: contents.slug,
        excerpt: contents.excerpt,
        body: contents.body,
        publishedAt: contents.publishedAt,
        coverMediaId: contents.coverMediaId
      })
      .from(contents)
      .where(
        and(
          eq(contents.type, "article"),
          eq(contents.slug, matched.slug),
          eq(contents.status, "published")
        )
      )
      .limit(1);

    if (!row) {
      return notFoundResult(site, normalized, categories);
    }

    const [mediaMap, termMap] = await Promise.all([
      loadMediaByIds(db, [row.coverMediaId]),
      loadArticleTermsByContentIds(db, [row.id])
    ]);
    const termGroup = termMap.get(row.id);

    const article: PublicArticleDetail = {
      id: row.id,
      title: row.title,
      slug: row.slug,
      excerpt: row.excerpt,
      body: row.body,
      publishedAt: row.publishedAt,
      cover: row.coverMediaId ? (mediaMap.get(row.coverMediaId) ?? null) : null,
      categories: termGroup?.categories ?? [],
      primaryCategory: termGroup?.primaryCategory ?? null,
      tags: termGroup?.tags ?? []
    };

    return {
      kind: "article",
      statusCode: 200,
      route: matched,
      pageContext: {
        site,
        route: { kind: "article", pathname: normalized, slug: matched.slug },
        article,
        categories
      }
    };
  }

  if (matched.kind === "page" && matched.slug) {
    const [row] = await db
      .select({
        id: contents.id,
        title: contents.title,
        slug: contents.slug,
        excerpt: contents.excerpt,
        body: contents.body,
        coverMediaId: contents.coverMediaId
      })
      .from(contents)
      .where(
        and(
          eq(contents.type, "page"),
          eq(contents.slug, matched.slug),
          eq(contents.status, "published")
        )
      )
      .limit(1);

    if (!row) {
      return notFoundResult(site, normalized, categories);
    }

    const mediaMap = await loadMediaByIds(db, [row.coverMediaId]);
    const page: PublicPageDetail = {
      id: row.id,
      title: row.title,
      slug: row.slug,
      excerpt: row.excerpt,
      body: row.body,
      cover: row.coverMediaId ? (mediaMap.get(row.coverMediaId) ?? null) : null
    };

    return {
      kind: "page",
      statusCode: 200,
      route: matched,
      pageContext: {
        site,
        route: { kind: "page", pathname: normalized, slug: matched.slug },
        page,
        categories
      }
    };
  }

  return notFoundResult(site, normalized, categories);
}
