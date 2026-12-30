import { eq } from "drizzle-orm";
import type { Request } from "express";
import type { NewsdifyDatabase } from "../../db/client.js";
import { content_metadata } from "../../db/schema/content_metadata.js";
import { contents } from "../../db/schema/contents.js";
import { term_metadata } from "../../db/schema/term_metadata.js";
import { terms } from "../../db/schema/terms.js";
import type { CoreModuleContext } from "../../interfaces/index.js";
import type { SeoStorage } from "./storage.js";
import {
  DEFAULT_ROBOTS_TXT,
  DEFAULT_SEO_SETTINGS,
  SEO_NAMESPACE,
  type SeoEntityMeta,
  type SeoGlobalSettings,
  type SeoSitemapEntry
} from "./types.js";

const MAX_SITEMAP_URLS = 50_000;
const SITEMAP_CACHE_CONTROL = "public, max-age=300";
export const SEO_SITEMAP_ENTRIES_HOOK = "seo.sitemap.entries" as const;

export function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function stripCrLf(value: string): string {
  return value.replaceAll("\r", "").replaceAll("\n", "").trim();
}

export function resolveRequestOrigin(req: Request): string {
  const protocol = stripCrLf(req.protocol || "http") === "https" ? "https" : "http";
  const host = stripCrLf(req.get?.("host") || req.headers?.host || "localhost");
  return `${protocol}://${host}`;
}

function formatLastmod(date: Date | string | null | undefined): string | undefined {
  if (!date) return undefined;
  const parsed = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(parsed.getTime())) return undefined;
  return parsed.toISOString();
}

function contentPath(type: string, slug: string): string {
  const cleanSlug = slug.replace(/^\/+/, "");
  if (type === "page") return `/${cleanSlug}`;
  if (type === "article") return `/articles/${cleanSlug}`;
  return `/${encodeURIComponent(type)}/${cleanSlug}`;
}

function termPath(taxonomy: string, slug: string): string {
  const cleanSlug = slug.replace(/^\/+/, "");
  return `/${encodeURIComponent(taxonomy)}/${cleanSlug}`;
}

export function buildSitemapXml(entries: SeoSitemapEntry[]): string {
  const capped = entries.slice(0, MAX_SITEMAP_URLS);
  const hasAlternates = capped.some((entry) => entry.alternates && entry.alternates.length > 0);
  const urlsetAttrs = hasAlternates
    ? 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml"'
    : 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"';

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<urlset ${urlsetAttrs}>`
  ];

  for (const entry of capped) {
    lines.push("  <url>");
    lines.push(`    <loc>${escapeXml(entry.loc)}</loc>`);
    if (entry.lastmod) {
      lines.push(`    <lastmod>${escapeXml(entry.lastmod)}</lastmod>`);
    }
    if (entry.changefreq) {
      lines.push(`    <changefreq>${escapeXml(entry.changefreq)}</changefreq>`);
    }
    if (typeof entry.priority === "number" && Number.isFinite(entry.priority)) {
      lines.push(`    <priority>${escapeXml(entry.priority.toFixed(1))}</priority>`);
    }
    if (entry.alternates && entry.alternates.length > 0) {
      for (const alt of entry.alternates) {
        lines.push(
          `    <xhtml:link rel="alternate" hreflang="${escapeXml(alt.hreflang)}" href="${escapeXml(alt.href)}" />`
        );
      }
    }
    lines.push("  </url>");
  }

  lines.push("</urlset>");
  return `${lines.join("\n")}\n`;
}

export function buildRobotsTxt(settings: SeoGlobalSettings, origin: string): string {
  const rawBody = (settings.robotsTxt ?? DEFAULT_ROBOTS_TXT).replace(/\r\n/g, "\n").trimEnd();
  const safeOrigin = stripCrLf(origin).replace(/\/+$/, "");
  const sitemapLine = `Sitemap: ${safeOrigin}/sitemap.xml`;
  const hasSitemapDirective = /^sitemap:/im.test(rawBody);
  if (hasSitemapDirective) {
    return `${rawBody}\n`;
  }
  return rawBody ? `${rawBody}\n\n${sitemapLine}\n` : `${sitemapLine}\n`;
}

async function collectSitemapEntries(
  db: NewsdifyDatabase,
  origin: string,
  defaultNoindex: boolean
): Promise<SeoSitemapEntry[]> {
  const baseOrigin = stripCrLf(origin).replace(/\/+$/, "");
  const entries: SeoSitemapEntry[] = [{ loc: `${baseOrigin}/` }];

  const [publishedContents, contentMetaRows, allTerms, termMetaRows] = await Promise.all([
    db
      .select({
        id: contents.id,
        type: contents.type,
        slug: contents.slug,
        publishedAt: contents.publishedAt,
        updatedAt: contents.updatedAt
      })
      .from(contents)
      .where(eq(contents.status, "published")),
    db
      .select({
        contentId: content_metadata.contentId,
        data: content_metadata.data
      })
      .from(content_metadata)
      .where(eq(content_metadata.namespace, SEO_NAMESPACE)),
    db
      .select({
        id: terms.id,
        taxonomy: terms.taxonomy,
        slug: terms.slug,
        updatedAt: terms.updatedAt
      })
      .from(terms),
    db
      .select({
        termId: term_metadata.termId,
        data: term_metadata.data
      })
      .from(term_metadata)
      .where(eq(term_metadata.namespace, SEO_NAMESPACE))
  ]);

  const contentSeoById = new Map<string, SeoEntityMeta>();
  for (const row of contentMetaRows) {
    contentSeoById.set(row.contentId, row.data as SeoEntityMeta);
  }

  for (const item of publishedContents) {
    const meta = contentSeoById.get(item.id);
    const noindex = meta?.robots?.noindex ?? defaultNoindex;
    if (noindex) continue;
    const loc = meta?.canonicalUrl || `${baseOrigin}${contentPath(item.type, item.slug)}`;
    const lastmod = formatLastmod(item.updatedAt ?? item.publishedAt);
    entries.push({ loc, ...(lastmod ? { lastmod } : {}) });
  }

  const termSeoById = new Map<string, SeoEntityMeta>();
  for (const row of termMetaRows) {
    termSeoById.set(row.termId, row.data as SeoEntityMeta);
  }

  for (const term of allTerms) {
    const meta = termSeoById.get(term.id);
    const noindex = meta?.robots?.noindex ?? defaultNoindex;
    if (noindex) continue;
    const loc = meta?.canonicalUrl || `${baseOrigin}${termPath(term.taxonomy, term.slug)}`;
    const lastmod = formatLastmod(term.updatedAt);
    entries.push({ loc, ...(lastmod ? { lastmod } : {}) });
  }

  return entries;
}

export function registerSeoPublicRoutes(ctx: CoreModuleContext, storage: SeoStorage | null): void {
  ctx.publicRoutes.get("/sitemap.xml", async (req, res) => {
    const origin = resolveRequestOrigin(req);
    try {
      const settings = storage ? await storage.getGlobalSettings() : DEFAULT_SEO_SETTINGS;
      const entries: SeoSitemapEntry[] = ctx.db
        ? await collectSitemapEntries(ctx.db, origin, settings.defaultRobots.noindex)
        : [{ loc: `${origin.replace(/\/+$/, "")}/` }];

      res
        .status(200)
        .set("Content-Type", "application/xml; charset=utf-8")
        .set("Cache-Control", SITEMAP_CACHE_CONTROL)
        .send(buildSitemapXml(entries));
    } catch (error) {
      ctx.logger.error("Failed to generate sitemap.xml", {
        phase: "sitemap",
        error: error instanceof Error ? error.message : String(error)
      });
      res.status(503).type("text/plain").send("Sitemap temporarily unavailable");
    }
  });

  ctx.publicRoutes.get("/robots.txt", async (req, res) => {
    const origin = resolveRequestOrigin(req);
    try {
      const settings = storage ? await storage.getGlobalSettings() : DEFAULT_SEO_SETTINGS;
      res
        .status(200)
        .set("Content-Type", "text/plain; charset=utf-8")
        .set("Cache-Control", SITEMAP_CACHE_CONTROL)
        .send(buildRobotsTxt(settings, origin));
    } catch (error) {
      ctx.logger.error("Failed to generate robots.txt", {
        phase: "robots",
        error: error instanceof Error ? error.message : String(error)
      });
      res
        .status(200)
        .set("Content-Type", "text/plain; charset=utf-8")
        .set("Cache-Control", SITEMAP_CACHE_CONTROL)
        .send(buildRobotsTxt(DEFAULT_SEO_SETTINGS, origin));
    }
  });
}
