import {
  fetchRemoteMedia,
  isBlockedIp,
  type ResolvedAddress,
  validateRemoteMediaUrl
} from "../../../ulti/remote-media.ulti.ts";

export const MAX_EMAIL_URLS = 5;
export const MAX_URL_PAGE_BYTES = 2 * 1024 * 1024;
export const URL_FETCH_TIMEOUT_MS = 15_000;
export const URL_FETCH_MAX_REDIRECTS = 3;
export const DEFAULT_MAX_TEXT_CHARS = 8_000;

export interface FetchedEmailUrl {
  url: string;
  finalUrl: string;
  contentType: string;
  text: string;
  truncated: boolean;
}

export interface FetchEmailUrlsResult {
  fetched: FetchedEmailUrl[];
  errors: Array<{ url: string; error: string }>;
}

export interface UrlFetchSingleOptions {
  maxBytes: number;
  timeoutMs: number;
  maxRedirects: number;
  lookupFn?: (hostname: string) => Promise<ResolvedAddress[]>;
}

export type SingleUrlFetcher = (
  url: string,
  options: UrlFetchSingleOptions
) => Promise<{ buffer: Buffer; mimeType: string; finalUrl: string }>;

export interface FetchEmailUrlsOptions {
  maxUrls?: number;
  maxBytes?: number;
  timeoutMs?: number;
  maxRedirects?: number;
  maxTextChars?: number;
  lookupFn?: (hostname: string) => Promise<ResolvedAddress[]>;
  fetchUrlFn?: SingleUrlFetcher;
}

export { isBlockedIp };

export function isValidHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function stripHtmlToText(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|head)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/?(p|div|br|li|tr|h[1-6]|section|article|header|footer|blockquote)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/[ \t\r\f\v]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim();
}

function defaultSingleUrlFetch(
  url: string,
  options: UrlFetchSingleOptions
): Promise<{ buffer: Buffer; mimeType: string; finalUrl: string }> {
  return fetchRemoteMedia(url, {
    maxBytes: options.maxBytes,
    timeoutMs: options.timeoutMs,
    maxRedirects: options.maxRedirects,
    userAgent: "NewsdifyWorkflowFetcher/1.0 (+https://newsdify.org)",
    lookupFn: options.lookupFn
  });
}

export async function fetchEmailUrls(
  urls: string[],
  options: FetchEmailUrlsOptions = {}
): Promise<FetchEmailUrlsResult> {
  const maxUrls = Math.max(0, Math.min(options.maxUrls ?? MAX_EMAIL_URLS, MAX_EMAIL_URLS));
  const maxBytes = Math.min(options.maxBytes ?? MAX_URL_PAGE_BYTES, MAX_URL_PAGE_BYTES);
  const timeoutMs = Math.min(options.timeoutMs ?? URL_FETCH_TIMEOUT_MS, URL_FETCH_TIMEOUT_MS);
  const maxRedirects = Math.min(
    options.maxRedirects ?? URL_FETCH_MAX_REDIRECTS,
    URL_FETCH_MAX_REDIRECTS
  );
  const maxTextChars = options.maxTextChars ?? DEFAULT_MAX_TEXT_CHARS;
  const fetchUrlFn = options.fetchUrlFn ?? defaultSingleUrlFetch;

  const seen = new Set<string>();
  const uniqueUrls: string[] = [];
  for (const raw of urls) {
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    uniqueUrls.push(trimmed);
    if (uniqueUrls.length >= maxUrls) break;
  }

  const fetched: FetchedEmailUrl[] = [];
  const errors: Array<{ url: string; error: string }> = [];

  for (const url of uniqueUrls) {
    try {
      validateRemoteMediaUrl(url);
      const response = await fetchUrlFn(url, {
        maxBytes,
        timeoutMs,
        maxRedirects,
        lookupFn: options.lookupFn
      });

      const contentType = response.mimeType || "text/plain";
      const rawText = response.buffer.toString("utf8");
      const isHtml =
        contentType.includes("html") ||
        contentType.includes("xml") ||
        /<[a-z][\s\S]*>/i.test(rawText);
      const cleanText = isHtml ? stripHtmlToText(rawText) : rawText.trim();
      const truncated = cleanText.length > maxTextChars;
      const text = truncated ? cleanText.slice(0, maxTextChars) : cleanText;

      fetched.push({
        url,
        finalUrl: response.finalUrl,
        contentType,
        text,
        truncated
      });
    } catch (err) {
      errors.push({
        url,
        error: err instanceof Error ? err.message : String(err)
      });
    }
  }

  return { fetched, errors };
}
