import type { MultiLangLocaleConfig, MultiLangLocaleDir, MultiLangSettings } from "./types.js";
import { detectLocaleDir } from "./validation.js";

export const RESERVED_CORE_PREFIXES = [
  "/api",
  "/admin",
  "/themes",
  "/uploads",
  "/ready",
  "/health"
] as const;

export interface LocaleRoutePayload {
  pathname: string;
  query?: Record<string, unknown>;
  locale?: string;
  dir?: MultiLangLocaleDir;
  localePrefix?: string;
  strippedPathname: string;
  redirect?: { to: string; statusCode: 301 | 302 };
}

export interface LocaleRouteResolution {
  pathname: string;
  strippedPathname: string;
  locale?: string;
  dir?: MultiLangLocaleDir;
  localePrefix?: string;
  redirect?: { to: string; statusCode: 301 | 302 };
}

/**
 * Checks whether a pathname targets a reserved core route prefix that must
 * never be intercepted by locale-prefix routing.
 */
export function isReservedPrefix(pathname: string): boolean {
  for (const prefix of RESERVED_CORE_PREFIXES) {
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) {
      return true;
    }
  }
  return false;
}

/**
 * Rejects protocol-relative paths (`//evil.com`), backslashes, and `..`
 * traversal segments to prevent open redirects and path traversal.
 */
export function hasUnsafePathSegment(pathname: string): boolean {
  if (!pathname.startsWith("/")) return true;
  if (pathname.startsWith("//")) return true;
  if (pathname.includes("\\")) return true;
  const segments = pathname.split("/");
  return segments.some((seg) => seg === "..");
}

function resolveDir(locale: MultiLangLocaleConfig | undefined, code: string): MultiLangLocaleDir {
  return locale?.dir ?? detectLocaleDir(code);
}

/**
 * Parses a leading `/<locale>/...` segment against configured enabled locales,
 * handles `prefixDefaultLocale` redirect normalization, and strips the locale
 * prefix so `UrlPatternRegistry` can match canonical routes.
 */
export function resolveLocaleFromPath(
  rawPathname: string,
  settings: MultiLangSettings
): LocaleRouteResolution {
  const pathname = rawPathname || "/";

  if (hasUnsafePathSegment(pathname) || isReservedPrefix(pathname)) {
    return { pathname, strippedPathname: pathname };
  }

  const localeMap = new Map<string, MultiLangLocaleConfig>();
  for (const entry of settings.locales) {
    localeMap.set(entry.code, entry);
  }

  const defaultConfig = localeMap.get(settings.defaultLocale) ?? settings.locales[0];
  const defaultCode = defaultConfig?.code ?? settings.defaultLocale;

  const trimmed = pathname.slice(1);
  const slashIdx = trimmed.indexOf("/");
  const leadingSegment = slashIdx === -1 ? trimmed : trimmed.slice(0, slashIdx);
  const rest = slashIdx === -1 ? "/" : trimmed.slice(slashIdx) || "/";

  const matched = leadingSegment ? localeMap.get(leadingSegment) : undefined;

  if (matched) {
    const safeRest = hasUnsafePathSegment(rest) ? "/" : rest;
    if (!settings.prefixDefaultLocale && matched.code === defaultCode) {
      return {
        pathname,
        strippedPathname: safeRest,
        locale: matched.code,
        dir: resolveDir(matched, matched.code),
        localePrefix: "",
        redirect: { to: safeRest, statusCode: 301 }
      };
    }

    return {
      pathname,
      strippedPathname: safeRest,
      locale: matched.code,
      dir: resolveDir(matched, matched.code),
      localePrefix: `/${matched.code}`
    };
  }

  if (settings.prefixDefaultLocale) {
    const target = `/${defaultCode}${pathname === "/" ? "/" : pathname}`;
    return {
      pathname,
      strippedPathname: pathname,
      locale: defaultCode,
      dir: resolveDir(defaultConfig, defaultCode),
      localePrefix: `/${defaultCode}`,
      redirect: { to: hasUnsafePathSegment(target) ? `/${defaultCode}/` : target, statusCode: 302 }
    };
  }

  return {
    pathname,
    strippedPathname: pathname,
    locale: defaultCode,
    dir: resolveDir(defaultConfig, defaultCode),
    localePrefix: ""
  };
}

/**
 * Builds a localized relative URL path for internal links and language switchers.
 * Skips external URLs, `#` anchors, and reserved core prefixes.
 */
export function buildLocalizedPath(
  path: string,
  locale: string,
  settings: MultiLangSettings
): string {
  if (!path || path.startsWith("#") || /^[a-z][a-z0-9+.-]*:/i.test(path)) {
    return path;
  }

  const normalized = path.startsWith("/") ? path : `/${path}`;
  if (hasUnsafePathSegment(normalized) || isReservedPrefix(normalized)) {
    return normalized;
  }

  if (!settings.prefixDefaultLocale && locale === settings.defaultLocale) {
    return normalized;
  }

  return normalized === "/" ? `/${locale}/` : `/${locale}${normalized}`;
}
