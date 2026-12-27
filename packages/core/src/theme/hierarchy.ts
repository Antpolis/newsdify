import { match } from "path-to-regexp";
import type { UiContext } from "../interfaces/ui-context.js";

export type ResolvedPublicRouteKind =
  | "home"
  | "category"
  | "article"
  | "page"
  | "not_found";

export interface ResolvedPublicRoute {
  kind: ResolvedPublicRouteKind;
  pathname: string;
  slug?: string;
  type?: string;
  taxonomy?: string;
  page?: number;
}

export interface TemplateHierarchyFilterPayload {
  candidates: string[];
  route: ResolvedPublicRoute | UiContext;
}

export type TemplateHierarchyFilter = (
  payload: TemplateHierarchyFilterPayload
) => TemplateHierarchyFilterPayload;

const matchHome = match("/", { decode: decodeURIComponent });
const matchCategory = match<{ slug: string }>("/category/:slug", {
  decode: decodeURIComponent
});
const matchArticle = match<{ slug: string }>("/article/:slug", {
  decode: decodeURIComponent
});
const matchPage = match<{ slug: string }>("/:slug", {
  decode: decodeURIComponent
});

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

/**
 * Matches an incoming public pathname against core-owned URL patterns.
 * Order: `/`, `/category/:slug`, `/article/:slug`, `/:slug`, else `not_found`.
 */
export function matchPublicRoute(pathname: string): ResolvedPublicRoute {
  const normalized = normalizePathname(pathname);

  if (matchHome(normalized)) {
    return { kind: "home", pathname: normalized };
  }

  const categoryMatch = matchCategory(normalized);
  if (categoryMatch) {
    return {
      kind: "category",
      taxonomy: "category",
      slug: categoryMatch.params.slug,
      pathname: normalized
    };
  }

  const articleMatch = matchArticle(normalized);
  if (articleMatch) {
    return {
      kind: "article",
      type: "article",
      slug: articleMatch.params.slug,
      pathname: normalized
    };
  }

  const pageMatch = matchPage(normalized);
  if (pageMatch) {
    return {
      kind: "page",
      type: "page",
      slug: pageMatch.params.slug,
      pathname: normalized
    };
  }

  return { kind: "not_found", pathname: normalized };
}

/**
 * Builds the default WordPress-style template candidate list (no `single-` prefix).
 * Accepts either a `UiContext` or a legacy `ResolvedPublicRoute`.
 */
export function getTemplateCandidates(ctx: UiContext | ResolvedPublicRoute): string[] {
  switch (ctx.kind) {
    case "content": {
      if (ctx.type === "home") {
        return ["home", "index"];
      }
      const slug = ctx.data?.slug;
      return slug ? [`${ctx.type}-${slug}`, ctx.type, "index"] : [ctx.type, "index"];
    }
    case "term": {
      const slug = ctx.data?.slug;
      return slug
        ? [`${ctx.taxonomy}-${slug}`, ctx.taxonomy, "archive", "index"]
        : [ctx.taxonomy, "archive", "index"];
    }
    case "home":
      return ["home", "index"];
    case "category": {
      const taxonomy = ctx.taxonomy || "category";
      return ctx.slug
        ? [`${taxonomy}-${ctx.slug}`, taxonomy, "archive", "index"]
        : [taxonomy, "archive", "index"];
    }
    case "article":
    case "page": {
      const type = ctx.type || ctx.kind;
      return ctx.slug
        ? [`${type}-${ctx.slug}`, type, "index"]
        : [type, "index"];
    }
    case "not_found":
      return ["404"];
  }
}

/**
 * Resolves the first matching template name from `availableTemplates` using
 * the founder-confirmed hierarchy and optional `theme.template_hierarchy` filter.
 * Returns `null` when no candidate is available (e.g. `404` absent -> core fallback).
 */
export function matchTemplateName(
  availableTemplates: string[] | Record<string, unknown>,
  ctx: UiContext | ResolvedPublicRoute,
  applyFilters?: TemplateHierarchyFilter
): string | null {
  const available = Array.isArray(availableTemplates)
    ? new Set(availableTemplates)
    : new Set(Object.keys(availableTemplates));

  const initialCandidates = getTemplateCandidates(ctx);
  const filtered = applyFilters
    ? applyFilters({ candidates: [...initialCandidates], route: ctx })
    : { candidates: initialCandidates, route: ctx };

  for (const candidate of filtered.candidates) {
    if (available.has(candidate)) {
      return candidate;
    }
  }

  return null;
}

const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/;

/**
 * Validates redirect targets to prevent open redirects and unsafe schemes.
 * Allows relative single-slash paths (`/foo`) and explicit `http://` or `https://` URLs.
 */
export function isSafeRedirectTarget(toPath: string): boolean {
  if (typeof toPath !== "string") {
    return false;
  }
  const trimmed = toPath.trim();
  if (!trimmed || CONTROL_CHARS_RE.test(toPath)) {
    return false;
  }

  if (trimmed.startsWith("/")) {
    // Reject protocol-relative (`//evil.com`) and backslash bypasses (`/\\evil.com`)
    return !trimmed.startsWith("//") && !trimmed.startsWith("/\\");
  }

  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}
