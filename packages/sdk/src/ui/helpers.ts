import { inject } from "vue";
import {
  N_FILTER_RUNNER,
  N_HEAD_COLLECTOR,
  N_UI_CONTEXT,
  type ContentContext,
  type ContentDto,
  type ContentTermDto,
  type MediaDto,
  type NotFoundContext,
  type ResolvedMenuDto,
  type TermContext,
  type TermDto,
  type UiBreadcrumbItem,
  type UiContext,
  type UiLocaleSwitcherItem,
  type UiPagination,
  type UiSeoMeta
} from "./types.ts";

function EscapeHtmlAttr(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function BuildPageUrl(basePath: string, page: number): string {
  const base = basePath || "/";
  if (page <= 1) {
    return base;
  }
  const separator = base.includes("?") ? "&" : "?";
  return `${base}${separator}page=${page}`;
}

/** Injects the current `UiContext` provided by the Newsdify renderer. */
export function UseUiContext<T extends UiContext = UiContext>(): T {
  const ctx = inject(N_UI_CONTEXT, undefined);
  if (!ctx) {
    throw new Error("NEWSDIFY_UI_CONTEXT is not provided in the current Vue component tree.");
  }
  return ctx as T;
}

/** Type guard checking whether a `UiContext` is a `ContentContext`. */
export function IsContentContext(ctx: UiContext | null | undefined): ctx is ContentContext {
  return Boolean(ctx && ctx.kind === "content");
}

/** Type guard checking whether a `UiContext` is a `TermContext`. */
export function IsTermContext(ctx: UiContext | null | undefined): ctx is TermContext {
  return Boolean(ctx && ctx.kind === "term");
}

/** Type guard checking whether a `UiContext` is a `NotFoundContext`. */
export function IsNotFoundContext(ctx: UiContext | null | undefined): ctx is NotFoundContext {
  return Boolean(ctx && ctx.kind === "not_found");
}

/** Merges base SEO metadata from `ctx` with optional overrides. */
export function BuildSeoMeta(ctx: UiContext, overrides?: Partial<UiSeoMeta>): UiSeoMeta {
  const base: UiSeoMeta = {
    ...ctx.seo,
    canonicalUrl: ctx.seo.canonicalUrl ?? ctx.canonicalUrl
  };
  if (!overrides) {
    return base;
  }
  return {
    ...base,
    ...overrides
  };
}

/**
 * Computes SEO metadata from the injected `UiContext` (with optional overrides)
 * and registers `<meta>` / `<link rel="canonical">` tags with `NEWSDIFY_HEAD_COLLECTOR`.
 */
export function UseSeoMeta(overrides?: Partial<UiSeoMeta>): UiSeoMeta {
  const ctx = UseUiContext();
  const meta = BuildSeoMeta(ctx, overrides);
  const collector = inject(N_HEAD_COLLECTOR, undefined);

  if (collector) {
    const tags: string[] = [];
    if (meta.description) {
      tags.push(`<meta name="description" content="${EscapeHtmlAttr(meta.description)}">`);
    }
    if (meta.ogTitle) {
      tags.push(`<meta property="og:title" content="${EscapeHtmlAttr(meta.ogTitle)}">`);
    }
    if (meta.ogDescription) {
      tags.push(`<meta property="og:description" content="${EscapeHtmlAttr(meta.ogDescription)}">`);
    }
    if (meta.ogImage) {
      tags.push(`<meta property="og:image" content="${EscapeHtmlAttr(meta.ogImage)}">`);
    }
    if (meta.ogUrl) {
      tags.push(`<meta property="og:url" content="${EscapeHtmlAttr(meta.ogUrl)}">`);
    }
    if (meta.ogType) {
      tags.push(`<meta property="og:type" content="${EscapeHtmlAttr(meta.ogType)}">`);
    }
    if (meta.canonicalUrl) {
      tags.push(`<link rel="canonical" href="${EscapeHtmlAttr(meta.canonicalUrl)}">`);
    }
    if (tags.length > 0) {
      collector.push("afterHead", tags);
    }
  }

  return meta;
}

/** Builds breadcrumb items for the given `UiContext`. */
export function BuildBreadcrumbs(
  ctx: UiContext,
  options?: { homeLabel?: string }
): UiBreadcrumbItem[] {
  const homeLabel = options?.homeLabel ?? "Home";
  const items: UiBreadcrumbItem[] = [{ label: homeLabel, to: "/" }];

  if (IsTermContext(ctx)) {
    items.push({ label: ctx.data.name });
    return items;
  }

  if (IsContentContext(ctx)) {
    if (ctx.type === "home" || !ctx.data) {
      return [{ label: homeLabel }];
    }
    const primaryCategory = GetPrimaryTerm(ctx.data, "category");
    if (primaryCategory) {
      items.push({
        label: primaryCategory.name,
        to: `/category/${primaryCategory.slug}`
      });
    }
    items.push({ label: ctx.data.title });
    return items;
  }

  if (IsNotFoundContext(ctx)) {
    items.push({ label: "Not Found" });
  }

  return items;
}

/** Builds pagination link metadata, omitting `?page=1` for page 1. */
export function BuildPaginationLinks(
  pagination: UiPagination,
  basePath: string
): {
  prevUrl: string | null;
  nextUrl: string | null;
  pages: Array<{ page: number; url: string; isCurrent: boolean }>;
} {
  const prevUrl =
    pagination.page > 1 ? BuildPageUrl(basePath, pagination.page - 1) : null;
  const nextUrl =
    pagination.page < pagination.totalPages
      ? BuildPageUrl(basePath, pagination.page + 1)
      : null;

  const pages: Array<{ page: number; url: string; isCurrent: boolean }> = [];
  for (let p = 1; p <= pagination.totalPages; p += 1) {
    pages.push({
      page: p,
      url: BuildPageUrl(basePath, p),
      isCurrent: p === pagination.page
    });
  }

  return { prevUrl, nextUrl, pages };
}

/** Returns the cover `MediaDto` for a content item or term, or `null` if none exists. */
export function GetCoverMedia(
  entity: ContentDto | TermDto | null | undefined
): MediaDto | null {
  if (!entity) {
    return null;
  }
  if ("cover" in entity && entity.cover) {
    return entity.cover;
  }
  if ("coverMedia" in entity && entity.coverMedia) {
    return entity.coverMedia as MediaDto;
  }
  if ("media" in entity && Array.isArray(entity.media)) {
    const coverByRole = entity.media.find((item) => item.role === "cover");
    if (coverByRole) {
      return coverByRole;
    }
    if (entity.coverMediaId) {
      const coverById = entity.media.find((item) => item.id === entity.coverMediaId);
      if (coverById) {
        return coverById;
      }
    }
  }
  return null;
}

/** Returns the primary `ContentTermDto` for a content item, optionally filtered by taxonomy. */
export function GetPrimaryTerm(
  content: ContentDto | null | undefined,
  taxonomy?: string
): ContentTermDto | null {
  if (!content || !Array.isArray(content.terms) || content.terms.length === 0) {
    return null;
  }
  const candidates = taxonomy
    ? content.terms.filter((term) => term.taxonomy === taxonomy)
    : content.terms;
  if (candidates.length === 0) {
    return null;
  }
  return candidates.find((term) => term.isPrimary) ?? candidates[0] ?? null;
}

/** Returns the active locale code and text direction from `NEWSDIFY_UI_CONTEXT`. */
export function UseLocale(): { locale: string; dir: "ltr" | "rtl" } {
  const ctx = inject(N_UI_CONTEXT, undefined);
  return {
    locale: ctx?.locale ?? "en",
    dir: ctx?.dir === "rtl" ? "rtl" : "ltr"
  };
}

/** Returns the locale switcher items from `NEWSDIFY_UI_CONTEXT`. */
export function UseLocaleSwitcher(): UiLocaleSwitcherItem[] {
  const ctx = inject(N_UI_CONTEXT, undefined);
  return Array.isArray(ctx?.locales) ? ctx.locales : [];
}

/**
 * Returns a theme translation lookup function backed by `ctx.translations`.
 * Supports simple `{{var}}` interpolation and falls back to the raw key.
 */
export function UseT(): (
  key: string,
  vars?: Record<string, string | number>
) => string {
  const ctx = inject(N_UI_CONTEXT, undefined);
  const catalog = ctx?.translations;
  return (key: string, vars?: Record<string, string | number>): string => {
    const template =
      catalog && typeof catalog[key] === "string" ? catalog[key] : key;
    if (!vars) {
      return template;
    }
    return template.replace(/\{\{\s*([^}\s]+)\s*\}\}/g, (match, name: string) => {
      if (Object.prototype.hasOwnProperty.call(vars, name)) {
        return String(vars[name]);
      }
      return match;
    });
  };
}

/**
 * Returns the resolved menu for `slug` from `UiContext.menus`, or `null` if not found.
 * Supports optional `N_FILTER_RUNNER` `"menu.resolve_slug"` filter with fallback to base `slug`.
 */
export function UseMenu(slug: string): ResolvedMenuDto | null {
  const ctx = inject(N_UI_CONTEXT, undefined);
  const filterRunner = inject(N_FILTER_RUNNER, undefined);
  if (!slug || !ctx?.menus) {
    return null;
  }

  if (filterRunner) {
    const resolvedSlug = filterRunner("menu.resolve_slug", {
      slug,
      locale: ctx.locale,
      menus: ctx.menus
    });
    if (
      typeof resolvedSlug === "string" &&
      resolvedSlug.length > 0 &&
      ctx.menus[resolvedSlug]
    ) {
      return ctx.menus[resolvedSlug];
    }
  }

  return ctx.menus[slug] ?? null;
}
