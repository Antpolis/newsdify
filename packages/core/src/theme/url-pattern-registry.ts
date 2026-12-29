import { match, type MatchFunction } from "path-to-regexp";

export const RESERVED_URL_PREFIXES = [
  "/api",
  "/admin",
  "/health",
  "/ready",
  "/themes",
  "/uploads"
] as const;

export type UrlPatternEntry =
  | {
      kind: "content";
      type: string;
      pattern: string;
    }
  | {
      kind: "term";
      taxonomy: string;
      pattern: string;
    };

export type MatchedUrlPattern =
  | {
      kind: "content";
      type: string;
      pattern: string;
      params: Record<string, string>;
    }
  | {
      kind: "term";
      taxonomy: string;
      pattern: string;
      params: Record<string, string>;
    };

interface CompiledPattern {
  entry: UrlPatternEntry;
  matcher: MatchFunction<Record<string, string | string[]>>;
}

export function normalizePathname(rawPath: string): string {
  const withoutQuery = rawPath.split("?")[0]?.split("#")[0] ?? "/";
  const withLeadingSlash = withoutQuery.startsWith("/") ? withoutQuery : `/${withoutQuery}`;
  if (withLeadingSlash.length > 1 && withLeadingSlash.endsWith("/")) {
    return withLeadingSlash.slice(0, -1);
  }
  return withLeadingSlash;
}

function isReservedPattern(pattern: string): boolean {
  const normalized = normalizePathname(pattern);
  return RESERVED_URL_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`)
  );
}

function toStringParams(raw: Record<string, string | string[] | undefined>): Record<string, string> {
  const params: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === "string") {
      params[key] = value;
    } else if (Array.isArray(value) && value.length > 0) {
      params[key] = value.join("/");
    }
  }
  return params;
}

const BUILT_IN_SPECIFIC_PATTERNS: readonly UrlPatternEntry[] = [
  { kind: "content", type: "search", pattern: "/search" },
  { kind: "term", taxonomy: "category", pattern: "/category/:slug" },
  { kind: "term", taxonomy: "tag", pattern: "/tag/:slug" },
  { kind: "content", type: "article", pattern: "/article/:slug" }
];

const HOME_PATTERN: UrlPatternEntry = {
  kind: "content",
  type: "home",
  pattern: "/"
};

const PAGE_FALLBACK_PATTERN: UrlPatternEntry = {
  kind: "content",
  type: "page",
  pattern: "/:slug"
};

export class UrlPatternRegistry {
  private readonly customPatterns: CompiledPattern[] = [];
  private readonly builtInSpecific: CompiledPattern[];
  private readonly home: CompiledPattern;
  private readonly pageFallback: CompiledPattern;
  private readonly registeredKeys = new Set<string>();

  constructor() {
    this.home = this.compile(HOME_PATTERN);
    this.builtInSpecific = BUILT_IN_SPECIFIC_PATTERNS.map((entry) => this.compile(entry));
    this.pageFallback = this.compile(PAGE_FALLBACK_PATTERN);

    this.registeredKeys.add(normalizePathname(HOME_PATTERN.pattern));
    for (const entry of BUILT_IN_SPECIFIC_PATTERNS) {
      this.registeredKeys.add(normalizePathname(entry.pattern));
    }
    this.registeredKeys.add(normalizePathname(PAGE_FALLBACK_PATTERN.pattern));
  }

  private compile(entry: UrlPatternEntry): CompiledPattern {
    const normalized = normalizePathname(entry.pattern);
    return {
      entry: { ...entry, pattern: normalized },
      matcher: match<Record<string, string | string[]>>(normalized, {
        decode: decodeURIComponent
      })
    };
  }

  register(entry: UrlPatternEntry): void {
    if (!entry.pattern.startsWith("/")) {
      throw new Error(`URL pattern "${entry.pattern}" must start with "/"`);
    }

    const normalized = normalizePathname(entry.pattern);

    if (isReservedPattern(normalized)) {
      throw new Error(
        `URL pattern "${entry.pattern}" conflicts with reserved core prefix`
      );
    }

    if (this.registeredKeys.has(normalized)) {
      throw new Error(
        `Duplicate or conflicting URL pattern "${entry.pattern}"`
      );
    }

    this.registeredKeys.add(normalized);
    this.customPatterns.push(this.compile({ ...entry, pattern: normalized }));
  }

  list(): UrlPatternEntry[] {
    return [
      this.home.entry,
      ...this.customPatterns.map((item) => item.entry),
      ...this.builtInSpecific.map((item) => item.entry),
      this.pageFallback.entry
    ];
  }

  match(rawPath: string): MatchedUrlPattern | null {
    const pathname = normalizePathname(rawPath);

    if (pathname === "/") {
      return {
        kind: "content",
        type: "home",
        pattern: "/",
        params: {}
      };
    }

    const ordered = [
      ...this.customPatterns,
      ...this.builtInSpecific,
      this.pageFallback
    ];

    for (const candidate of ordered) {
      const result = candidate.matcher(pathname);
      if (result !== false) {
        const params = toStringParams(result.params);
        if (candidate.entry.kind === "content") {
          return {
            kind: "content",
            type: candidate.entry.type,
            pattern: candidate.entry.pattern,
            params
          };
        }
        return {
          kind: "term",
          taxonomy: candidate.entry.taxonomy,
          pattern: candidate.entry.pattern,
          params
        };
      }
    }

    return null;
  }
}

export function createDefaultUrlPatternRegistry(): UrlPatternRegistry {
  return new UrlPatternRegistry();
}
