import { appendManifestEntry } from "./manifest.ts";
import { extractImageUrls, MediaImporter, type MediaNewsdifyClient } from "./media.ts";

export interface WpRenderedField {
  rendered?: string;
}

export interface WpFeaturedMedia {
  id?: number;
  source_url?: string;
  alt_text?: string;
  slug?: string;
}

export interface WpContentItem {
  id: number;
  type?: string;
  slug: string;
  status?: string;
  link?: string;
  date?: string;
  date_gmt?: string;
  title?: WpRenderedField;
  excerpt?: WpRenderedField;
  content?: WpRenderedField;
  author?: number;
  categories?: number[];
  tags?: number[];
  featured_media?: number;
  _embedded?: {
    "wp:featuredmedia"?: WpFeaturedMedia[];
  };
}

export interface NewsdifyContentItem {
  id: string;
  type: string;
  slug: string;
  status?: string;
}

export interface ContentWpClient {
  getAll<T>(endpoint: string, query?: Record<string, string | number | undefined>): Promise<T[]>;
  getPage<T>(
    endpoint: string,
    options?: { query?: Record<string, string | number | undefined> },
  ): Promise<{ items: T[]; totalPages: number; total: number }>;
}

export interface ContentNewsdifyClient extends MediaNewsdifyClient {
  get<T>(apiPath: string): Promise<{ status: number; data: T }>;
  patch<T>(apiPath: string, body?: unknown): Promise<{ status: number; data: T }>;
}

export interface ContentMigrationOptions {
  manifestPath: string;
  authorIdMap?: Map<number, string>;
  categoryIdMap?: Map<number, string>;
  tagIdMap?: Map<number, string>;
  singleUrl?: string;
  limit?: number;
  offset?: number;
  updateExisting?: boolean;
  warn?: (entry: Record<string, unknown>) => void;
}

export interface ContentMigrationResult {
  created: number;
  updated: number;
  reused: number;
  mediaCreated: number;
  mediaReused: number;
  mediaFailed: number;
}

const NAMED_HTML_ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&apos;": "'",
  "&nbsp;": " ",
  "&hellip;": "…",
  "&ndash;": "–",
  "&mdash;": "—",
  "&lsquo;": "‘",
  "&rsquo;": "’",
  "&ldquo;": "“",
  "&rdquo;": "”",
};

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&(?:amp|lt|gt|quot|apos|nbsp|hellip|ndash|mdash|lsquo|rsquo|ldquo|rdquo);/gi, (entity) => {
      return NAMED_HTML_ENTITIES[entity.toLowerCase()] ?? entity;
    });
}

export function stripHtmlToPlainText(input: string): string {
  const withoutTags = input.replace(/<[^>]*>/g, " ");
  return decodeHtmlEntities(withoutTags).replace(/\s+/g, " ").trim();
}

export function mapWpStatus(wpStatus?: string): "published" | "draft" {
  return wpStatus?.trim().toLowerCase() === "publish" ? "published" : "draft";
}

export function mapWpType(wpEndpointOrType?: string): "article" | "page" {
  const normalized = wpEndpointOrType?.trim().toLowerCase();
  if (normalized === "page" || normalized === "pages") {
    return "page";
  }
  return "article";
}

export function rewriteInlineImages(html: string, urlMap: Map<string, string>): string {
  return html.replace(/<img\b[^>]*>/gi, (imgTag) => {
    let updated = imgTag.replace(/\s+srcset=(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
    updated = updated.replace(
      /\bsrc=(?:"([^"]+)"|'([^']+)')/i,
      (fullMatch, doubleQuoted?: string, singleQuoted?: string) => {
        const raw = (doubleQuoted ?? singleQuoted ?? "").trim();
        const mapped = urlMap.get(raw);
        if (!mapped) {
          return fullMatch;
        }
        const quote = doubleQuoted !== undefined ? '"' : "'";
        return `src=${quote}${mapped}${quote}`;
      },
    );
    return updated;
  });
}

export function rewriteIframeEmbeds(html: string): string {
  return html.replace(
    /<iframe\b([^>]*)>(?:[\s\S]*?<\/iframe>)?/gi,
    (fullMatch, attrs: string) => {
      const srcMatch = /\bsrc=(?:"([^"]+)"|'([^']+)')/i.exec(attrs);
      const src = (srcMatch?.[1] ?? srcMatch?.[2] ?? "").trim();
      if (!src) {
        return fullMatch;
      }
      return `<a href="${src}">Embedded content</a>`;
    },
  );
}

export function extractSlugFromUrl(urlStr: string): string {
  const parsed = new URL(urlStr);
  const segments = parsed.pathname
    .split("/")
    .map((s) => s.trim())
    .filter(Boolean);
  return segments[segments.length - 1] ?? "";
}

function contentKey(type: string, slug: string): string {
  return `${type.trim().toLowerCase()}:${slug.trim().toLowerCase()}`;
}

function resolvePublishedAt(item: WpContentItem): string | undefined {
  if (item.date_gmt?.trim()) {
    const gmt = item.date_gmt.trim();
    return gmt.endsWith("Z") ? gmt : `${gmt}Z`;
  }
  if (item.date?.trim()) {
    return item.date.trim();
  }
  return undefined;
}

export async function migrateContents(
  wp: ContentWpClient,
  newsdify: ContentNewsdifyClient,
  options: ContentMigrationOptions,
): Promise<ContentMigrationResult> {
  const existingRes = await newsdify.get<{ contents?: NewsdifyContentItem[]; items?: NewsdifyContentItem[] }>(
    "/api/admin/contents",
  );
  if (existingRes.status < 200 || existingRes.status >= 300) {
    throw new Error(`Failed to list Newsdify contents (${existingRes.status})`);
  }

  const existingByKey = new Map<string, NewsdifyContentItem>();
  for (const existing of existingRes.data?.contents ?? existingRes.data?.items ?? []) {
    if (existing.type && existing.slug) {
      existingByKey.set(contentKey(existing.type, existing.slug), existing);
    }
  }

  let itemsToMigrate: WpContentItem[] = [];
  if (options.singleUrl) {
    const slug = extractSlugFromUrl(options.singleUrl);
    if (!slug) {
      throw new Error(`Could not extract slug from URL: ${options.singleUrl}`);
    }
    const postRes = await wp.getPage<WpContentItem>("posts", {
      query: { slug, _embed: "1", status: "any" },
    });
    if (postRes.items.length > 0) {
      itemsToMigrate = postRes.items.map((item) => ({ ...item, type: item.type ?? "post" }));
    } else {
      const pageRes = await wp.getPage<WpContentItem>("pages", {
        query: { slug, _embed: "1", status: "any" },
      });
      itemsToMigrate = pageRes.items.map((item) => ({ ...item, type: item.type ?? "page" }));
    }
  } else {
    const [posts, pages] = await Promise.all([
      wp.getAll<WpContentItem>("posts", { _embed: "1", status: "any" }),
      wp.getAll<WpContentItem>("pages", { _embed: "1", status: "any" }),
    ]);
    itemsToMigrate = [
      ...posts.map((p) => ({ ...p, type: p.type ?? "post" })),
      ...pages.map((p) => ({ ...p, type: p.type ?? "page" })),
    ];
    const offset = Math.max(0, options.offset ?? 0);
    const sliced = itemsToMigrate.slice(offset);
    itemsToMigrate = options.limit !== undefined ? sliced.slice(0, Math.max(0, options.limit)) : sliced;
  }

  const mediaImporter = new MediaImporter(newsdify, {
    manifestPath: options.manifestPath,
    warn: options.warn,
  });

  let created = 0;
  let updated = 0;
  let reused = 0;

  for (const item of itemsToMigrate) {
    const type = mapWpType(item.type);
    const slug = item.slug.trim();
    const key = contentKey(type, slug);
    const existing = existingByKey.get(key);
    if (existing && !options.updateExisting) {
      reused += 1;
      appendManifestEntry(options.manifestPath, {
        timestamp: new Date().toISOString(),
        entityType: "content",
        action: "reused",
        wpId: item.id,
        newsdifyId: existing.id,
        slug,
        url: item.link ?? "",
      });
      continue;
    }

    const mediaIds = new Set<string>();
    let coverMediaId: string | undefined;

    const featured = item._embedded?.["wp:featuredmedia"]?.[0];
    if (featured?.source_url) {
      const coverResult = await mediaImporter.importImage(
        featured.source_url,
        featured.alt_text ?? "",
        featured.id ?? item.featured_media ?? featured.source_url,
        featured.slug ?? "",
      );
      if (coverResult.media) {
        coverMediaId = coverResult.media.id;
        mediaIds.add(coverResult.media.id);
      }
    }

    const rawHtml = item.content?.rendered ?? "";
    const inlineUrls = extractImageUrls(rawHtml);
    const urlMap = new Map<string, string>();
    for (const imgUrl of inlineUrls) {
      const imported = await mediaImporter.importImage(imgUrl, "", imgUrl, "");
      if (imported.media) {
        urlMap.set(imgUrl, imported.media.url);
        mediaIds.add(imported.media.id);
      }
    }

    const rewrittenHtml = rewriteIframeEmbeds(rewriteInlineImages(rawHtml, urlMap));
    const termIds = new Set<string>();
    for (const catId of item.categories ?? []) {
      const mapped = options.categoryIdMap?.get(catId);
      if (mapped) termIds.add(mapped);
    }
    for (const tagId of item.tags ?? []) {
      const mapped = options.tagIdMap?.get(tagId);
      if (mapped) termIds.add(mapped);
    }

    const payload: Record<string, unknown> = {
      type,
      slug,
      title: decodeHtmlEntities(item.title?.rendered ?? slug),
      excerpt: stripHtmlToPlainText(item.excerpt?.rendered ?? ""),
      bodyText: rewrittenHtml,
      bodyFormat: "html",
      status: mapWpStatus(item.status),
      terms: Array.from(termIds).map((termId) => ({ termId })),
      media: Array.from(mediaIds).map((mediaId, position) => ({
        mediaId,
        role: mediaId === coverMediaId ? "cover" : "inline",
        position,
      })),
    };

    const authorId = item.author !== undefined ? options.authorIdMap?.get(item.author) : undefined;
    if (authorId) {
      payload.authorId = authorId;
    }
    const publishedAt = resolvePublishedAt(item);
    if (publishedAt) {
      payload.publishedAt = publishedAt;
    }
    if (coverMediaId) {
      payload.coverMediaId = coverMediaId;
    }

    if (existing && options.updateExisting) {
      const updateRes = await newsdify.patch<NewsdifyContentItem>(
        `/api/admin/contents/${existing.id}`,
        payload,
      );
      if (updateRes.status < 200 || updateRes.status >= 300) {
        throw new Error(
          `Failed to update Newsdify content ${existing.id} for WP ${type} ${item.id} (${updateRes.status})`,
        );
      }
      updated += 1;
      appendManifestEntry(options.manifestPath, {
        timestamp: new Date().toISOString(),
        entityType: "content",
        action: "updated",
        wpId: item.id,
        newsdifyId: existing.id,
        slug,
        url: item.link ?? "",
      });
      continue;
    }

    const createRes = await newsdify.post<NewsdifyContentItem>("/api/admin/contents", payload);
    if (createRes.status === 409) {
      reused += 1;
      (options.warn ?? ((entry) => console.warn(JSON.stringify(entry))))({
        level: "warn",
        event: "content_conflict_reused",
        wpId: item.id,
        type,
        slug,
        url: item.link ?? "",
      });
      appendManifestEntry(options.manifestPath, {
        timestamp: new Date().toISOString(),
        entityType: "content",
        action: "reused",
        wpId: item.id,
        newsdifyId: "",
        slug,
        url: item.link ?? "",
      });
      continue;
    }
    if (createRes.status < 200 || createRes.status >= 300 || !createRes.data?.id) {
      throw new Error(
        `Failed to create Newsdify content for WP ${type} ${item.id} (${createRes.status})`,
      );
    }

    const createdContent = createRes.data;
    existingByKey.set(key, createdContent);
    created += 1;
    appendManifestEntry(options.manifestPath, {
      timestamp: new Date().toISOString(),
      entityType: "content",
      action: "created",
      wpId: item.id,
      newsdifyId: createdContent.id,
      slug,
      url: item.link ?? "",
    });
  }

  return {
    created,
    updated,
    reused,
    mediaCreated: mediaImporter.created,
    mediaReused: mediaImporter.reused,
    mediaFailed: mediaImporter.failed,
  };
}
