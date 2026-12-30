import { validate as validateUuid } from "uuid";
import type {
  MultiLangLocaleConfig,
  MultiLangLocaleDir,
  MultiLangSettings
} from "./types.js";

export const BCP47_LOCALE_REGEX = /^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))$/;

const RTL_LANGUAGES = new Set(["ar", "he", "fa", "ur"]);

export type ValidationResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; details?: Record<string, unknown> };

export function isValidBcp47Locale(code: unknown): code is string {
  return typeof code === "string" && BCP47_LOCALE_REGEX.test(code);
}

export function detectLocaleDir(code: string): MultiLangLocaleDir {
  const primary = code.split("-")[0] ?? "";
  return RTL_LANGUAGES.has(primary) ? "rtl" : "ltr";
}

export function validateMultiLangSettings(input: unknown): ValidationResult<MultiLangSettings> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, error: "Settings payload must be an object" };
  }

  const raw = input as Record<string, unknown>;

  if (!Array.isArray(raw.locales) || raw.locales.length === 0) {
    return { ok: false, error: "At least one locale must be configured" };
  }

  const locales: MultiLangLocaleConfig[] = [];
  const seenCodes = new Set<string>();

  for (let i = 0; i < raw.locales.length; i++) {
    const entry = raw.locales[i];
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      return {
        ok: false,
        error: `Locale entry at index ${i} must be an object`
      };
    }

    const localeRaw = entry as Record<string, unknown>;
    if (!isValidBcp47Locale(localeRaw.code)) {
      return {
        ok: false,
        error: "Invalid BCP-47 locale code",
        details: { locale: localeRaw.code, index: i }
      };
    }

    if (seenCodes.has(localeRaw.code)) {
      return {
        ok: false,
        error: "Duplicate locale code",
        details: { locale: localeRaw.code }
      };
    }
    seenCodes.add(localeRaw.code);

    if (typeof localeRaw.label !== "string" || !localeRaw.label.trim()) {
      return {
        ok: false,
        error: "Locale label is required",
        details: { locale: localeRaw.code }
      };
    }

    let dir: MultiLangLocaleDir;
    if (localeRaw.dir === undefined) {
      dir = detectLocaleDir(localeRaw.code);
    } else if (localeRaw.dir === "ltr" || localeRaw.dir === "rtl") {
      dir = localeRaw.dir;
    } else {
      return {
        ok: false,
        error: "Locale dir must be 'ltr' or 'rtl'",
        details: { locale: localeRaw.code, dir: localeRaw.dir }
      };
    }

    locales.push({
      code: localeRaw.code,
      label: localeRaw.label.trim(),
      dir
    });
  }

  if (!isValidBcp47Locale(raw.defaultLocale)) {
    return {
      ok: false,
      error: "Invalid BCP-47 defaultLocale code",
      details: { defaultLocale: raw.defaultLocale }
    };
  }

  if (!seenCodes.has(raw.defaultLocale)) {
    return {
      ok: false,
      error: "Default locale must be present in configured locales",
      details: { defaultLocale: raw.defaultLocale }
    };
  }

  let prefixDefaultLocale = false;
  if (raw.prefixDefaultLocale !== undefined) {
    if (typeof raw.prefixDefaultLocale !== "boolean") {
      return {
        ok: false,
        error: "prefixDefaultLocale must be a boolean"
      };
    }
    prefixDefaultLocale = raw.prefixDefaultLocale;
  }

  return {
    ok: true,
    data: {
      defaultLocale: raw.defaultLocale,
      prefixDefaultLocale,
      locales
    }
  };
}

export function validateLinkTranslationBody(
  input: unknown
): ValidationResult<{ targetId: string }> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, error: "Request body must be an object" };
  }
  const raw = input as Record<string, unknown>;
  if (typeof raw.targetId !== "string" || !validateUuid(raw.targetId)) {
    return { ok: false, error: "Invalid targetId UUID" };
  }
  return { ok: true, data: { targetId: raw.targetId } };
}
