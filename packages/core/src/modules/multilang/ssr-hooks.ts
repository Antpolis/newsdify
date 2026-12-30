import { readFile } from "node:fs/promises";
import path from "node:path";
import type {
  CoreModuleContext,
  UiContext,
  UiLocaleSwitcherItem
} from "../../interfaces/index.js";
import { buildLocalizedPath } from "./routing.js";
import type { MultiLangStorage } from "./storage.js";
import { detectLocaleDir } from "./validation.js";

export interface PublicContextResolvedPayload {
  ctx: UiContext;
  locale?: string;
  themeDir?: string;
}

export interface PublicHtmlLangPayload {
  lang: string;
  ctx?: UiContext;
}

export interface PublicHtmlDirPayload {
  dir: string;
  ctx?: UiContext;
}

const translationCache = new Map<string, Record<string, string>>();

function isSafeLocaleSegment(value: string): boolean {
  if (!value || value.length > 64) return false;
  if (value.includes("/") || value.includes("\\") || value.includes("..")) return false;
  return /^[a-zA-Z0-9_-]+$/.test(value);
}

async function readLocaleJson(
  localesDir: string,
  locale: string
): Promise<Record<string, string>> {
  if (!isSafeLocaleSegment(locale)) {
    return {};
  }
  const resolvedBase = path.resolve(localesDir);
  const resolvedFile = path.resolve(resolvedBase, `${locale}.json`);
  if (!resolvedFile.startsWith(resolvedBase + path.sep)) {
    return {};
  }
  try {
    const raw = await readFile(resolvedFile, "utf-8");
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === "string") {
        out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * Loads theme string translations from `<themeDir>/locales/<locale>.json`,
 * falling back to `<defaultLocale>.json`. Results are cached per runtime.
 */
export async function loadThemeTranslations(
  themeDir: string,
  locale: string,
  defaultLocale: string
): Promise<Record<string, string>> {
  const cacheKey = `${path.resolve(themeDir)}::${defaultLocale}::${locale}`;
  const cached = translationCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const localesDir = path.join(themeDir, "locales");
  const baseCatalog = await readLocaleJson(localesDir, defaultLocale);
  const localeCatalog =
    locale === defaultLocale ? {} : await readLocaleJson(localesDir, locale);

  const merged: Record<string, string> = { ...baseCatalog, ...localeCatalog };
  translationCache.set(cacheKey, merged);
  return merged;
}

/** Clears the in-memory theme translation cache (used in tests). */
export function clearThemeTranslationCache(): void {
  translationCache.clear();
}

/**
 * Registers the Multi-Lang SSR filter hooks (`public.context.resolved`,
 * `public.html.lang`, and `public.html.dir`).
 */
export function registerMultiLangSsrHooks(
  ctx: CoreModuleContext,
  storage: MultiLangStorage | null
): void {
  ctx.filters.add<PublicContextResolvedPayload>(
    "public.context.resolved",
    async (payload) => {
      if (!ctx.isEnabled() || !storage || !payload?.ctx) {
        return payload;
      }

      const settings = await storage.getSettings();
      const activeLocale =
        payload.locale || payload.ctx.locale || settings.defaultLocale;
      const activeConfig = settings.locales.find((l) => l.code === activeLocale);
      const dir = activeConfig?.dir ?? detectLocaleDir(activeLocale);

      const siblingMap = new Map<string, string>();
      if (payload.ctx.kind === "content" && payload.ctx.data) {
        const groupId = (payload.ctx.data as { translationGroupId?: string | null })
          .translationGroupId;
        if (groupId) {
          const group = await storage.getTranslationsByGroup("content", groupId);
          for (const item of group) {
            if (item.slug) {
              siblingMap.set(item.locale, `/${item.slug}`);
            }
          }
        }
      } else if (payload.ctx.kind === "term" && payload.ctx.data) {
        const groupId = (payload.ctx.data as { translationGroupId?: string | null })
          .translationGroupId;
        if (groupId) {
          const taxonomy = payload.ctx.taxonomy || "category";
          const group = await storage.getTranslationsByGroup("term", groupId);
          for (const item of group) {
            if (item.slug) {
              siblingMap.set(item.locale, `/${taxonomy}/${item.slug}`);
            }
          }
        }
      }

      const locales: UiLocaleSwitcherItem[] = settings.locales.map((entry) => {
        const targetPath = siblingMap.get(entry.code) ?? "/";
        return {
          code: entry.code,
          label: entry.label,
          dir: entry.dir ?? detectLocaleDir(entry.code),
          url: buildLocalizedPath(targetPath, entry.code, settings),
          isCurrent: entry.code === activeLocale
        };
      });

      const themeDir =
        payload.themeDir ??
        (ctx.services.get("theme.dir") as string | undefined);
      const translations = themeDir
        ? await loadThemeTranslations(themeDir, activeLocale, settings.defaultLocale)
        : payload.ctx.translations;

      return {
        ...payload,
        ctx: {
          ...payload.ctx,
          locale: activeLocale,
          dir,
          locales,
          ...(translations ? { translations } : {})
        }
      };
    }
  );

  ctx.filters.add<PublicHtmlLangPayload>("public.html.lang", async (payload) => {
    if (!ctx.isEnabled()) {
      return payload;
    }
    const locale = payload.ctx?.locale;
    if (typeof locale === "string" && locale.trim().length > 0) {
      return { ...payload, lang: locale.trim() };
    }
    return payload;
  });

  ctx.filters.add<PublicHtmlDirPayload>("public.html.dir", async (payload) => {
    if (!ctx.isEnabled()) {
      return payload;
    }
    const dir = payload.ctx?.dir;
    if (dir === "rtl" || dir === "ltr") {
      return { ...payload, dir };
    }
    return payload;
  });
}
