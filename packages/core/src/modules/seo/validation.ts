import {
  DEFAULT_SEO_SETTINGS,
  type SeoEntityMeta,
  type SeoGlobalSettings,
  type SeoRobotsDirectives,
  type SeoTwitterCard
} from "./types.js";

const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/;
const ALLOWED_TWITTER_CARDS = new Set<SeoTwitterCard>(["summary", "summary_large_image"]);

export type ValidationResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; details?: Record<string, string> };

/**
 * Validates that a URL is safe for canonical / image / identity fields.
 * Allows relative root paths ("/...") and explicit http:// or https:// URLs.
 * Rejects javascript:, data:, vbscript:, protocol-relative //, and control characters.
 */
export function isSafeSeoUrl(raw: string): boolean {
  const value = raw.trim();
  if (!value) return true;
  if (CONTROL_CHAR_REGEX.test(value)) return false;

  if (value.startsWith("/")) {
    return !value.startsWith("//");
  }

  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalString(
  obj: Record<string, unknown>,
  key: string,
  errors: Record<string, string>
): string | undefined {
  const value = obj[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") {
    errors[key] = `${key} must be a string`;
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function optionalUrl(
  obj: Record<string, unknown>,
  key: string,
  errors: Record<string, string>
): string | undefined {
  const value = optionalString(obj, key, errors);
  if (value !== undefined && !isSafeSeoUrl(value)) {
    errors[key] = `${key} must be a valid relative path or http(s) URL`;
    return undefined;
  }
  return value;
}

function parseRobots(
  raw: unknown,
  fallback: SeoRobotsDirectives | undefined,
  field: string,
  errors: Record<string, string>
): SeoRobotsDirectives | undefined {
  if (raw === undefined || raw === null) return fallback;
  if (!isPlainObject(raw)) {
    errors[field] = `${field} must be an object with boolean noindex and nofollow`;
    return fallback;
  }
  const noindex = raw.noindex;
  const nofollow = raw.nofollow;
  if (typeof noindex !== "boolean" || typeof nofollow !== "boolean") {
    errors[field] = `${field}.noindex and ${field}.nofollow must be booleans`;
    return fallback;
  }
  return { noindex, nofollow };
}

export function validateSeoGlobalSettings(input: unknown): ValidationResult<SeoGlobalSettings> {
  if (!isPlainObject(input)) {
    return { ok: false, error: "Request body must be a JSON object" };
  }

  const errors: Record<string, string> = {};

  const titleSeparator =
    optionalString(input, "titleSeparator", errors) ?? DEFAULT_SEO_SETTINGS.titleSeparator;

  let titleTemplates = { ...DEFAULT_SEO_SETTINGS.titleTemplates };
  if (input.titleTemplates !== undefined) {
    if (!isPlainObject(input.titleTemplates)) {
      errors.titleTemplates = "titleTemplates must be an object";
    } else {
      const tpl = input.titleTemplates;
      titleTemplates = {
        home: optionalString(tpl, "home", errors) ?? DEFAULT_SEO_SETTINGS.titleTemplates.home,
        article:
          optionalString(tpl, "article", errors) ?? DEFAULT_SEO_SETTINGS.titleTemplates.article,
        page: optionalString(tpl, "page", errors) ?? DEFAULT_SEO_SETTINGS.titleTemplates.page,
        term: optionalString(tpl, "term", errors) ?? DEFAULT_SEO_SETTINGS.titleTemplates.term
      };
    }
  }

  const defaultOgImage = optionalUrl(input, "defaultOgImage", errors);

  const defaultRobots =
    parseRobots(input.defaultRobots, DEFAULT_SEO_SETTINGS.defaultRobots, "defaultRobots", errors) ??
    DEFAULT_SEO_SETTINGS.defaultRobots;

  const robotsTxt =
    typeof input.robotsTxt === "string"
      ? input.robotsTxt
      : input.robotsTxt === undefined || input.robotsTxt === null
        ? DEFAULT_SEO_SETTINGS.robotsTxt
        : (errors.robotsTxt = "robotsTxt must be a string", DEFAULT_SEO_SETTINGS.robotsTxt);

  let identity = { ...DEFAULT_SEO_SETTINGS.identity };
  if (input.identity !== undefined) {
    if (!isPlainObject(input.identity)) {
      errors.identity = "identity must be an object";
    } else {
      const id = input.identity;
      const type = id.type === undefined ? DEFAULT_SEO_SETTINGS.identity.type : id.type;
      if (type !== "Organization" && type !== "Person") {
        errors["identity.type"] = 'identity.type must be "Organization" or "Person"';
      }
      const name = optionalString(id, "name", errors) ?? "";
      const logoUrl = optionalUrl(id, "logoUrl", errors);
      const url = optionalUrl(id, "url", errors);
      identity = {
        type: type === "Person" ? "Person" : "Organization",
        name,
        ...(logoUrl ? { logoUrl } : {}),
        ...(url ? { url } : {})
      };
    }
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, error: "Invalid SEO settings payload", details: errors };
  }

  return {
    ok: true,
    data: {
      titleSeparator,
      titleTemplates,
      ...(defaultOgImage ? { defaultOgImage } : {}),
      defaultRobots,
      ...(robotsTxt !== undefined ? { robotsTxt } : {}),
      identity
    }
  };
}

export function validateSeoEntityMeta(input: unknown): ValidationResult<SeoEntityMeta> {
  if (!isPlainObject(input)) {
    return { ok: false, error: "Request body must be a JSON object" };
  }

  const errors: Record<string, string> = {};

  const title = optionalString(input, "title", errors);
  const description = optionalString(input, "description", errors);
  const canonicalUrl = optionalUrl(input, "canonicalUrl", errors);
  const robots = parseRobots(input.robots, undefined, "robots", errors);
  const ogTitle = optionalString(input, "ogTitle", errors);
  const ogDescription = optionalString(input, "ogDescription", errors);
  const ogImage = optionalUrl(input, "ogImage", errors);

  let twitterCard: SeoTwitterCard | undefined;
  if (input.twitterCard !== undefined && input.twitterCard !== null && input.twitterCard !== "") {
    if (
      typeof input.twitterCard === "string" &&
      ALLOWED_TWITTER_CARDS.has(input.twitterCard as SeoTwitterCard)
    ) {
      twitterCard = input.twitterCard as SeoTwitterCard;
    } else {
      errors.twitterCard = 'twitterCard must be "summary" or "summary_large_image"';
    }
  }

  const twitterTitle = optionalString(input, "twitterTitle", errors);
  const twitterDescription = optionalString(input, "twitterDescription", errors);
  const twitterImage = optionalUrl(input, "twitterImage", errors);
  const focusKeyword = optionalString(input, "focusKeyword", errors);

  if (Object.keys(errors).length > 0) {
    return { ok: false, error: "Invalid SEO metadata payload", details: errors };
  }

  const data: SeoEntityMeta = {};
  if (title !== undefined) data.title = title;
  if (description !== undefined) data.description = description;
  if (canonicalUrl !== undefined) data.canonicalUrl = canonicalUrl;
  if (robots !== undefined) data.robots = robots;
  if (ogTitle !== undefined) data.ogTitle = ogTitle;
  if (ogDescription !== undefined) data.ogDescription = ogDescription;
  if (ogImage !== undefined) data.ogImage = ogImage;
  if (twitterCard !== undefined) data.twitterCard = twitterCard;
  if (twitterTitle !== undefined) data.twitterTitle = twitterTitle;
  if (twitterDescription !== undefined) data.twitterDescription = twitterDescription;
  if (twitterImage !== undefined) data.twitterImage = twitterImage;
  if (focusKeyword !== undefined) data.focusKeyword = focusKeyword;

  return { ok: true, data };
}
