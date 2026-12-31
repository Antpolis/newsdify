import { ref, type Ref } from "vue";
import { enUS } from "./messages/en-US.ts";
import { thTH } from "./messages/th-TH.ts";

export const SUPPORTED_LOCALES = ["en-US", "th-TH"] as const;
export type AdminLocale = (typeof SUPPORTED_LOCALES)[number];

export const DEFAULT_LOCALE: AdminLocale = "en-US";
export const ADMIN_LOCALE_STORAGE_KEY = "newsdify_admin_locale";

export const LOCALE_LABELS: Record<AdminLocale, string> = {
  "en-US": "English (US)",
  "th-TH": "ไทย (TH)",
};

const CATALOGS: Record<AdminLocale, Record<string, string>> = {
  "en-US": enUS,
  "th-TH": thTH,
};

function isSupportedLocale(value: string | null | undefined): value is AdminLocale {
  return value === "en-US" || value === "th-TH";
}

function readStoredLocale(): AdminLocale {
  try {
    if (typeof localStorage !== "undefined") {
      const stored = localStorage.getItem(ADMIN_LOCALE_STORAGE_KEY);
      if (isSupportedLocale(stored)) return stored;
    }
  } catch {
    // Ignore storage access errors in restricted environments.
  }
  return DEFAULT_LOCALE;
}

function syncDocumentLocale(next: AdminLocale): void {
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.lang = next;
    document.documentElement.dir = "ltr";
  }
}

export const locale: Ref<AdminLocale> = ref<AdminLocale>(readStoredLocale());
syncDocumentLocale(locale.value);

export function setLocale(next: AdminLocale): void {
  if (!isSupportedLocale(next)) return;
  locale.value = next;
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(ADMIN_LOCALE_STORAGE_KEY, next);
    }
  } catch {
    // Ignore storage access errors in restricted environments.
  }
  syncDocumentLocale(next);
}

export function t(key: string, params?: Record<string, string | number>): string {
  const activeCatalog = CATALOGS[locale.value] ?? CATALOGS[DEFAULT_LOCALE];
  const raw = activeCatalog[key] ?? CATALOGS[DEFAULT_LOCALE][key] ?? key;
  if (!params) return raw;
  return raw.replace(/\{(\w+)\}/g, (_match, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : `{${name}}`,
  );
}

export function getCatalog(code: AdminLocale): Record<string, string> {
  return CATALOGS[code];
}

export function useI18n() {
  return {
    locale,
    t,
    setLocale,
    supportedLocales: SUPPORTED_LOCALES,
    localeLabels: LOCALE_LABELS,
  };
}
