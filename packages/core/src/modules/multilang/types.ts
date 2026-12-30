export const MULTILANG_NAMESPACE = "multilang" as const;

export type MultiLangLocaleDir = "ltr" | "rtl";

export interface MultiLangLocaleConfig {
  code: string;
  label: string;
  dir?: MultiLangLocaleDir;
}

export interface MultiLangSettings {
  defaultLocale: string;
  prefixDefaultLocale: boolean;
  locales: MultiLangLocaleConfig[];
}

export type TranslationEntityType = "content" | "term";

export interface TranslationSummary {
  id: string;
  locale: string;
  slug: string;
  title?: string;
  name?: string;
  status?: string;
}

export interface TranslationGroupResponse {
  entityId: string;
  locale: string;
  translationGroupId: string | null;
  translations: TranslationSummary[];
  missingLocales: string[];
}

export const DEFAULT_MULTILANG_SETTINGS: MultiLangSettings = {
  defaultLocale: "en-US",
  prefixDefaultLocale: false,
  locales: [{ code: "en-US", label: "English (US)", dir: "ltr" }]
};
