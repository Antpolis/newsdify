import type { CoreModuleContext, UiContext } from "../../interfaces/index.js";
import { buildLocalizedPath } from "./routing.js";
import type { MultiLangStorage } from "./storage.js";
import type { MultiLangSettings, TranslationSummary } from "./types.js";

export interface SeoAlternateLink {
  hreflang: string;
  href: string;
}

export interface SeoAlternateLinksPayload {
  links: SeoAlternateLink[];
  ctx: UiContext;
}

export interface SeoSitemapEntry {
  loc: string;
  lastmod?: string;
  changefreq?: string;
  priority?: number;
  alternates?: SeoAlternateLink[];
  locale?: string;
  translationGroupId?: string | null;
}

export interface SeoSitemapEntriesPayload {
  entries: SeoSitemapEntry[];
  origin?: string;
}

function getStringProp(obj: unknown, key: string): string | undefined {
  if (typeof obj !== "object" || obj === null) return undefined;
  const val = (obj as Record<string, unknown>)[key];
  return typeof val === "string" && val.trim().length > 0 ? val.trim() : undefined;
}

function resolveOrigin(ctx: UiContext): string | undefined {
  const canonical = ctx.canonicalUrl;
  if (canonical) {
    try {
      return new URL(canonical).origin;
    } catch {
      // ignore invalid URL
    }
  }
  const siteUrl = getStringProp(ctx.site, "url");
  if (siteUrl) {
    try {
      return new URL(siteUrl).origin;
    } catch {
      // ignore invalid URL
    }
  }
  return undefined;
}

function buildContentPath(type: string | undefined, slug: string): string {
  const cleanSlug = slug.replace(/^\/+/, "");
  if (type === "page") return `/${cleanSlug}`;
  if (type === "article") return `/articles/${cleanSlug}`;
  if (type) return `/${encodeURIComponent(type)}/${cleanSlug}`;
  return `/${cleanSlug}`;
}

function buildTermPath(taxonomy: string, slug: string): string {
  const cleanSlug = slug.replace(/^\/+/, "");
  return `/${encodeURIComponent(taxonomy)}/${cleanSlug}`;
}

function buildAlternatesFromTranslations(
  translations: TranslationSummary[],
  origin: string,
  settings: MultiLangSettings,
  pathFor: (item: TranslationSummary) => string
): SeoAlternateLink[] {
  const links: SeoAlternateLink[] = [];
  const baseOrigin = origin.replace(/\/+$/, "");

  for (const item of translations) {
    if (!item.slug || !item.locale) continue;
    const localizedPath = buildLocalizedPath(pathFor(item), item.locale, settings);
    links.push({
      hreflang: item.locale,
      href: `${baseOrigin}${localizedPath}`
    });
  }

  if (links.length === 0) {
    return links;
  }

  const defaultLink =
    links.find((l) => l.hreflang === settings.defaultLocale) ?? links[0]!;
  links.push({
    hreflang: "x-default",
    href: defaultLink.href
  });

  return links;
}

/**
 * Registers Multi-Lang coordination filter hooks for the SEO module (`SPEC-009`):
 * - `seo.alternate_links`: emits `<link rel="alternate" hreflang="...">` + `x-default`
 *   for published siblings in `translationGroupId`.
 * - `seo.sitemap.entries`: attaches localized `xhtml:link` `alternates` to grouped
 *   sitemap entries.
 *
 * Strictly decoupled: zero imports from `packages/core/src/modules/seo/`.
 */
export function registerMultiLangSeoHooks(
  ctx: CoreModuleContext,
  storage: MultiLangStorage | null
): void {
  ctx.filters.add<SeoAlternateLinksPayload>(
    "seo.alternate_links",
    async (payload) => {
      if (!ctx.isEnabled() || !storage || !payload?.ctx) {
        return payload;
      }

      const origin = resolveOrigin(payload.ctx);
      if (!origin) {
        return payload;
      }

      const data = payload.ctx.data as Record<string, unknown> | undefined;
      const entityId = getStringProp(data, "id");
      if (!entityId) {
        return payload;
      }

      const settings = await storage.getSettings();
      let newLinks: SeoAlternateLink[] = [];

      if (
        payload.ctx.kind === "content" ||
        payload.ctx.kind === "article" ||
        payload.ctx.kind === "page"
      ) {
        const group = await storage.getContentTranslations(entityId);
        if (!group) return payload;
        const published = group.translations.filter(
          (item) => item.status === "published"
        );
        const contentType =
          getStringProp(data, "type") ??
          (payload.ctx.kind === "page" ? "page" : undefined);
        newLinks = buildAlternatesFromTranslations(
          published,
          origin,
          settings,
          (item) => buildContentPath(contentType, item.slug)
        );
      } else if (payload.ctx.kind === "term") {
        const group = await storage.getTermTranslations(entityId);
        if (!group) return payload;
        const taxonomy =
          getStringProp(data, "taxonomy") ??
          payload.ctx.taxonomy ??
          "category";
        newLinks = buildAlternatesFromTranslations(
          group.translations,
          origin,
          settings,
          (item) => buildTermPath(taxonomy, item.slug)
        );
      }

      if (newLinks.length === 0) {
        return payload;
      }

      const seen = new Set<string>(payload.links.map((l) => l.hreflang));
      const merged = [...payload.links];
      for (const link of newLinks) {
        if (!seen.has(link.hreflang)) {
          seen.add(link.hreflang);
          merged.push(link);
        }
      }

      return { ...payload, links: merged };
    }
  );

  ctx.filters.add<SeoSitemapEntriesPayload>(
    "seo.sitemap.entries",
    async (payload) => {
      if (!ctx.isEnabled() || !storage || !Array.isArray(payload?.entries)) {
        return payload;
      }

      const settings = await storage.getSettings();
      const grouped = new Map<string, SeoSitemapEntry[]>();

      for (const entry of payload.entries) {
        if (!entry.translationGroupId || !entry.locale || !entry.loc) continue;
        const list = grouped.get(entry.translationGroupId) ?? [];
        list.push(entry);
        grouped.set(entry.translationGroupId, list);
      }

      if (grouped.size === 0) {
        return payload;
      }

      const alternatesByGroup = new Map<string, SeoAlternateLink[]>();
      for (const [groupId, items] of grouped) {
        const alts: SeoAlternateLink[] = items.map((item) => ({
          hreflang: item.locale!,
          href: item.loc
        }));
        const defaultAlt =
          alts.find((a) => a.hreflang === settings.defaultLocale) ?? alts[0]!;
        alts.push({
          hreflang: "x-default",
          href: defaultAlt.href
        });
        alternatesByGroup.set(groupId, alts);
      }

      const entries = payload.entries.map((entry) => {
        if (!entry.translationGroupId) return entry;
        const alts = alternatesByGroup.get(entry.translationGroupId);
        if (!alts || alts.length === 0) return entry;
        return {
          ...entry,
          alternates: alts
        };
      });

      return { ...payload, entries };
    }
  );
}
