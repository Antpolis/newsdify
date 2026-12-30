import type { CoreModuleContext } from "../../interfaces/index.js";
import type { HeadTag, UiContext, UiSeoMeta } from "../../theme/index.js";
import { escapeHtml } from "../../theme/ssr.js";
import type { SeoStorage } from "./storage.js";
import {
  DEFAULT_SEO_SETTINGS,
  type SeoAlternateLink,
  type SeoEntityMeta,
  type SeoGlobalSettings,
  type SeoRobotsDirectives
} from "./types.js";

export interface SeoTitleTemplateTokens {
  title?: string;
  sep?: string;
  sitename?: string;
  tagline?: string;
  page?: string;
}

export interface SeoAlternateLinksPayload {
  links: SeoAlternateLink[];
  ctx: UiContext;
}

export type SeoApplyFilters = <T>(name: string, payload: T) => Promise<T>;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Interpolates a global SEO title template with tokens:
 * %%title%%, %%sep%%, %%sitename%%, %%tagline%%, %%page%%.
 * Collapses duplicate separators and trims leading/trailing separators and whitespace.
 */
export function applyTitleTemplate(template: string, tokens: SeoTitleTemplateTokens): string {
  const sep = (tokens.sep ?? DEFAULT_SEO_SETTINGS.titleSeparator).trim();
  const raw = template
    .replace(/%%title%%/g, (tokens.title ?? "").trim())
    .replace(/%%sep%%/g, sep)
    .replace(/%%sitename%%/g, (tokens.sitename ?? "").trim())
    .replace(/%%tagline%%/g, (tokens.tagline ?? "").trim())
    .replace(/%%page%%/g, (tokens.page ?? "").trim())
    .replace(/\s+/g, " ")
    .trim();

  if (!sep) {
    return raw;
  }

  const escapedSep = escapeRegExp(sep);
  const dupSep = new RegExp(`(?:\\s*${escapedSep}\\s*){2,}`, "g");
  const edgeSep = new RegExp(`^(?:\\s*${escapedSep}\\s*)+|(?:\\s*${escapedSep}\\s*)+$`, "g");

  return raw
    .replace(dupSep, ` ${sep} `)
    .replace(edgeSep, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Resolves the robots meta directive string.
 * Search and 404 pages always emit "noindex, follow".
 */
export function resolveRobotsDirective(
  globalDefaults: SeoRobotsDirectives,
  entityRobots: SeoRobotsDirectives | undefined,
  ctxKind: string
): string {
  if (ctxKind === "search" || ctxKind === "404") {
    return "noindex, follow";
  }
  const effective = entityRobots ?? globalDefaults;
  return `${effective.noindex ? "noindex" : "index"}, ${effective.nofollow ? "nofollow" : "follow"}`;
}

function getStringProp(obj: unknown, key: string): string | undefined {
  if (typeof obj !== "object" || obj === null) return undefined;
  const val = (obj as Record<string, unknown>)[key];
  return typeof val === "string" && val.trim().length > 0 ? val.trim() : undefined;
}

function getEntityId(ctx: UiContext): { kind: "content" | "term"; id: string } | null {
  const data = ctx.data as Record<string, unknown> | undefined;
  if (!data) return null;

  if (ctx.kind === "content" || ctx.kind === "article" || ctx.kind === "page") {
    const id = getStringProp(data, "id");
    if (id) return { kind: "content", id };
  }
  if (ctx.kind === "term") {
    const id = getStringProp(data, "id");
    if (id) return { kind: "term", id };
  }
  return null;
}

function getOrigin(ctx: UiContext): string | undefined {
  const canonical = ctx.canonicalUrl;
  if (canonical) {
    try {
      return new URL(canonical).origin;
    } catch {
      // ignore invalid canonical URL
    }
  }
  const siteUrl = getStringProp(ctx.site, "url");
  if (siteUrl) {
    try {
      return new URL(siteUrl).origin;
    } catch {
      // ignore invalid site URL
    }
  }
  return undefined;
}

function resolveTemplateKey(ctx: UiContext): keyof SeoGlobalSettings["titleTemplates"] {
  if (ctx.kind === "home") return "home";
  if (ctx.kind === "term") return "term";
  if (ctx.kind === "page") return "page";
  return "article";
}

function resolvePageToken(ctx: UiContext): string {
  const pagination = (ctx as { pagination?: { page?: number } }).pagination;
  const page = pagination?.page;
  return typeof page === "number" && page > 1 ? `Page ${page}` : "";
}

async function loadSeoContext(
  storage: SeoStorage | null,
  ctx: UiContext,
  logger: CoreModuleContext["logger"]
): Promise<{ settings: SeoGlobalSettings; entityMeta: SeoEntityMeta } | null> {
  if (!storage) {
    return {
      settings: DEFAULT_SEO_SETTINGS,
      entityMeta: {}
    };
  }
  try {
    const settings = await storage.getGlobalSettings();
    const target = getEntityId(ctx);
    let entityMeta: SeoEntityMeta = {};
    if (target?.kind === "content") {
      entityMeta = await storage.getContentSeo(target.id);
    } else if (target?.kind === "term") {
      entityMeta = await storage.getTermSeo(target.id);
    }
    return { settings, entityMeta };
  } catch (error) {
    logger.error("Failed to load SEO metadata during SSR", {
      phase: "ssr",
      error: error instanceof Error ? error.message : String(error)
    });
    return null;
  }
}

export function buildSeoMeta(
  baseline: UiSeoMeta,
  ctx: UiContext,
  settings: SeoGlobalSettings,
  entityMeta: SeoEntityMeta
): UiSeoMeta {
  const siteName = getStringProp(ctx.site, "name") ?? "";
  const tagline = getStringProp(ctx.site, "description") ?? "";
  const dataTitle = getStringProp(ctx.data, "title") ?? getStringProp(ctx.data, "name") ?? "";
  const templateKey = resolveTemplateKey(ctx);
  const template = settings.titleTemplates[templateKey];

  const computedTitle =
    entityMeta.title ??
    (applyTitleTemplate(template, {
      title: dataTitle || baseline.title || "",
      sep: settings.titleSeparator,
      sitename: siteName,
      tagline,
      page: resolvePageToken(ctx)
    }) ||
      baseline.title ||
      siteName);

  const description =
    entityMeta.description ??
    baseline.description ??
    getStringProp(ctx.data, "excerpt") ??
    getStringProp(ctx.data, "description") ??
    (tagline || undefined);

  const canonicalUrl = entityMeta.canonicalUrl ?? baseline.canonicalUrl ?? ctx.canonicalUrl;
  const robots = resolveRobotsDirective(settings.defaultRobots, entityMeta.robots, ctx.kind);
  const ogTitle = entityMeta.ogTitle ?? computedTitle;
  const ogDescription = entityMeta.ogDescription ?? description;
  const ogImage = entityMeta.ogImage ?? baseline.ogImage ?? settings.defaultOgImage;
  const ogType =
    baseline.ogType ?? (ctx.kind === "content" || ctx.kind === "article" ? "article" : "website");

  return {
    ...baseline,
    title: computedTitle,
    ...(description ? { description } : {}),
    ...(canonicalUrl ? { canonicalUrl } : {}),
    robots,
    ogTitle,
    ...(ogDescription ? { ogDescription } : {}),
    ...(ogImage ? { ogImage } : {}),
    ogType
  };
}

export function buildSeoJsonLd(
  ctx: UiContext,
  settings: SeoGlobalSettings,
  entityMeta: SeoEntityMeta,
  seo: UiSeoMeta
): Record<string, unknown> {
  const siteName = getStringProp(ctx.site, "name") ?? "";
  const siteDescription = getStringProp(ctx.site, "description");
  const origin = getOrigin(ctx);
  const identityName = settings.identity.name || siteName;
  const identityId = origin ? `${origin}/#${settings.identity.type.toLowerCase()}` : undefined;

  const identityNode: Record<string, unknown> = {
    "@type": settings.identity.type,
    ...(identityId ? { "@id": identityId } : {}),
    name: identityName,
    ...(settings.identity.url || origin ? { url: settings.identity.url ?? origin } : {}),
    ...(settings.identity.logoUrl
      ? {
          logo: {
            "@type": "ImageObject",
            url: settings.identity.logoUrl
          }
        }
      : {})
  };

  const websiteNode: Record<string, unknown> = {
    "@type": "WebSite",
    ...(origin ? { "@id": `${origin}/#website`, url: origin } : {}),
    name: siteName,
    ...(siteDescription ? { description: siteDescription } : {}),
    ...(identityId ? { publisher: { "@id": identityId } } : {})
  };

  const graph: Record<string, unknown>[] = [websiteNode, identityNode];
  const canonicalUrl = entityMeta.canonicalUrl ?? seo.canonicalUrl ?? ctx.canonicalUrl;
  const description = entityMeta.description ?? seo.description;
  const image = entityMeta.ogImage ?? seo.ogImage ?? settings.defaultOgImage;

  if (ctx.kind === "content" || ctx.kind === "article" || ctx.kind === "page") {
    const headline =
      entityMeta.title ??
      getStringProp(ctx.data, "title") ??
      seo.title ??
      siteName;
    const datePublished =
      getStringProp(ctx.data, "publishedAt") ?? getStringProp(ctx.data, "createdAt");
    const dateModified = getStringProp(ctx.data, "updatedAt") ?? datePublished;

    graph.push({
      "@type": ctx.kind === "page" ? "WebPage" : "Article",
      headline,
      ...(description ? { description } : {}),
      ...(datePublished ? { datePublished } : {}),
      ...(dateModified ? { dateModified } : {}),
      ...(image ? { image } : {}),
      ...(identityId ? { publisher: { "@id": identityId } } : {}),
      ...(canonicalUrl ? { mainEntityOfPage: canonicalUrl } : {})
    });

    if (canonicalUrl) {
      const items: Record<string, unknown>[] = [
        {
          "@type": "ListItem",
          position: 1,
          name: siteName || "Home",
          ...(origin ? { item: origin } : {})
        },
        {
          "@type": "ListItem",
          position: 2,
          name: headline,
          item: canonicalUrl
        }
      ];
      graph.push({
        "@type": "BreadcrumbList",
        itemListElement: items
      });
    }
  } else if (ctx.kind === "term") {
    const termName = getStringProp(ctx.data, "name") ?? seo.title ?? siteName;
    graph.push({
      "@type": "CollectionPage",
      name: termName,
      ...(description ? { description } : {}),
      ...(canonicalUrl ? { url: canonicalUrl } : {})
    });

    if (canonicalUrl) {
      graph.push({
        "@type": "BreadcrumbList",
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: siteName || "Home",
            ...(origin ? { item: origin } : {})
          },
          {
            "@type": "ListItem",
            position: 2,
            name: termName,
            item: canonicalUrl
          }
        ]
      });
    }
  }

  return {
    "@context": "https://schema.org",
    "@graph": graph
  };
}

export function buildSocialHeadTags(
  ctx: UiContext,
  settings: SeoGlobalSettings,
  entityMeta: SeoEntityMeta,
  baselineSeo: UiSeoMeta,
  alternateLinks: SeoAlternateLink[] = []
): HeadTag[] {
  const tags: HeadTag[] = [];
  const siteName = getStringProp(ctx.site, "name");
  if (siteName) {
    tags.push({
      position: "beforeHead",
      html: `<meta property="og:site_name" content="${escapeHtml(siteName)}">`
    });
  }

  const effectiveSeo = buildSeoMeta(baselineSeo, ctx, settings, entityMeta);
  const twitterCard = entityMeta.twitterCard ?? "summary_large_image";
  const twitterTitle = entityMeta.twitterTitle ?? effectiveSeo.ogTitle ?? effectiveSeo.title;
  const twitterDescription =
    entityMeta.twitterDescription ?? effectiveSeo.ogDescription ?? effectiveSeo.description;
  const twitterImage = entityMeta.twitterImage ?? effectiveSeo.ogImage ?? settings.defaultOgImage;

  tags.push({
    position: "beforeHead",
    html: `<meta name="twitter:card" content="${escapeHtml(twitterCard)}">`
  });
  if (twitterTitle) {
    tags.push({
      position: "beforeHead",
      html: `<meta name="twitter:title" content="${escapeHtml(twitterTitle)}">`
    });
  }
  if (twitterDescription) {
    tags.push({
      position: "beforeHead",
      html: `<meta name="twitter:description" content="${escapeHtml(twitterDescription)}">`
    });
  }
  if (twitterImage) {
    tags.push({
      position: "beforeHead",
      html: `<meta name="twitter:image" content="${escapeHtml(twitterImage)}">`
    });
  }

  for (const link of alternateLinks) {
    if (link.hreflang && link.href) {
      tags.push({
        position: "beforeHead",
        html: `<link rel="alternate" hreflang="${escapeHtml(link.hreflang)}" href="${escapeHtml(link.href)}">`
      });
    }
  }

  return tags;
}

/**
 * Registers SEO SSR filter hooks:
 * - `public.seo.meta`
 * - `public.json_ld`
 * - `public.head.tags`
 * And supports optional `seo.alternate_links` filter hook for SPEC-010 hreflang coordination.
 */
export function registerSeoSsrHooks(
  ctx: CoreModuleContext,
  storage: SeoStorage | null,
  applyFilters?: SeoApplyFilters
): void {
  ctx.filters.add<{ seo: UiSeoMeta; ctx: UiContext }>(
    "public.seo.meta",
    async (payload) => {
      if (!ctx.isEnabled()) return payload;
      const loaded = await loadSeoContext(storage, payload.ctx, ctx.logger);
      if (!loaded) return payload;
      const seo = buildSeoMeta(payload.seo ?? {}, payload.ctx, loaded.settings, loaded.entityMeta);
      return { ...payload, seo };
    },
    10
  );

  ctx.filters.add<{
    jsonLd: Record<string, unknown> | Record<string, unknown>[] | null;
    ctx: UiContext;
  }>(
    "public.json_ld",
    async (payload) => {
      if (!ctx.isEnabled()) return payload;
      const loaded = await loadSeoContext(storage, payload.ctx, ctx.logger);
      if (!loaded) return payload;
      const seo = buildSeoMeta(
        payload.ctx.seo ?? {},
        payload.ctx,
        loaded.settings,
        loaded.entityMeta
      );
      const jsonLd = buildSeoJsonLd(payload.ctx, loaded.settings, loaded.entityMeta, seo);
      return { ...payload, jsonLd };
    },
    10
  );

  ctx.filters.add<{ tags: HeadTag[]; ctx: UiContext }>(
    "public.head.tags",
    async (payload) => {
      if (!ctx.isEnabled()) return payload;
      const loaded = await loadSeoContext(storage, payload.ctx, ctx.logger);
      if (!loaded) return payload;

      let alternateLinks: SeoAlternateLink[] = [];
      if (applyFilters) {
        try {
          const result = await applyFilters<SeoAlternateLinksPayload>("seo.alternate_links", {
            links: [],
            ctx: payload.ctx
          });
          if (result && Array.isArray(result.links)) {
            alternateLinks = result.links;
          }
        } catch (error) {
          ctx.logger.error("Failed to evaluate seo.alternate_links hook", {
            phase: "ssr",
            error: error instanceof Error ? error.message : String(error)
          });
        }
      }

      const socialTags = buildSocialHeadTags(
        payload.ctx,
        loaded.settings,
        loaded.entityMeta,
        payload.ctx.seo ?? {},
        alternateLinks
      );

      return {
        ...payload,
        tags: [...(payload.tags ?? []), ...socialTags]
      };
    },
    10
  );
}
