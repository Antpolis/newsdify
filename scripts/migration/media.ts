import { appendManifestEntry } from "./manifest.ts";

export interface NewsdifyMedia {
  id: string;
  url: string;
  alt?: string | null;
}

export interface MediaNewsdifyClient {
  post<T>(apiPath: string, body?: unknown): Promise<{ status: number; data: T }>;
}

export interface MediaImporterOptions {
  manifestPath?: string;
  warn?: (entry: Record<string, unknown>) => void;
}

export interface MediaImportResult {
  media?: NewsdifyMedia;
  reused: boolean;
  failed: boolean;
  error?: string;
}

const IMG_SRC_REGEX = /<img\b[^>]*\bsrc=(?:"([^"]+)"|'([^']+)')[^>]*>/gi;

export function extractImageUrls(html: string): string[] {
  const urls = new Set<string>();
  IMG_SRC_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = IMG_SRC_REGEX.exec(html)) !== null) {
    const raw = (match[1] ?? match[2] ?? "").trim();
    if (!raw) continue;
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        urls.add(raw);
      }
    } catch {
      // Skip malformed non-HTTP URLs (e.g., stringified Python dicts)
    }
  }
  return Array.from(urls);
}

export class MediaImporter {
  private readonly newsdify: MediaNewsdifyClient;
  private readonly manifestPath?: string;
  private readonly warn: (entry: Record<string, unknown>) => void;
  private readonly cache = new Map<string, NewsdifyMedia>();

  created = 0;
  reused = 0;
  failed = 0;

  constructor(newsdify: MediaNewsdifyClient, options: MediaImporterOptions = {}) {
    this.newsdify = newsdify;
    this.manifestPath = options.manifestPath;
    this.warn =
      options.warn ??
      ((entry) => {
        console.warn(JSON.stringify(entry));
      });
  }

  async importImage(
    imageUrl: string,
    alt = "",
    wpId: number | string = imageUrl,
    slug = "",
  ): Promise<MediaImportResult> {
    const normalizedUrl = imageUrl.trim();
    if (!normalizedUrl) {
      return { reused: false, failed: true, error: "Empty image URL" };
    }

    const cached = this.cache.get(normalizedUrl);
    if (cached) {
      this.reused += 1;
      if (this.manifestPath) {
        appendManifestEntry(this.manifestPath, {
          timestamp: new Date().toISOString(),
          entityType: "media",
          action: "reused",
          wpId,
          newsdifyId: cached.id,
          slug,
          url: normalizedUrl,
        });
      }
      return { media: cached, reused: true, failed: false };
    }

    try {
      const res = await this.newsdify.post<NewsdifyMedia | { item?: NewsdifyMedia }>(
        "/api/admin/media",
        {
          imageURL: normalizedUrl,
          alt,
        },
      );

      const created =
        res.data && "item" in res.data && res.data.item
          ? res.data.item
          : (res.data as NewsdifyMedia | undefined);

      if (res.status < 200 || res.status >= 300 || !created?.id) {
        const error = `Media import failed with status ${res.status}`;
        this.failed += 1;
        this.warn({
          level: "warn",
          event: "media_import_failed",
          url: normalizedUrl,
          status: res.status,
          error,
        });
        return { reused: false, failed: true, error };
      }

      const media: NewsdifyMedia = {
        id: created.id,
        url: created.url || normalizedUrl,
        alt: created.alt ?? alt,
      };
      this.cache.set(normalizedUrl, media);
      this.created += 1;
      if (this.manifestPath) {
        appendManifestEntry(this.manifestPath, {
          timestamp: new Date().toISOString(),
          entityType: "media",
          action: "created",
          wpId,
          newsdifyId: media.id,
          slug,
          url: normalizedUrl,
        });
      }
      return { media, reused: false, failed: false };
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      this.failed += 1;
      this.warn({
        level: "warn",
        event: "media_import_failed",
        url: normalizedUrl,
        error,
      });
      return { reused: false, failed: true, error };
    }
  }
}
