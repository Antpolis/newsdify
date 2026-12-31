import { eq } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import type { NewsdifyDatabase } from "../../db/client.js";
import { contents } from "../../db/schema/contents.js";
import { settings } from "../../db/schema/settings.js";
import { terms } from "../../db/schema/terms.js";
import {
  DEFAULT_MULTILANG_SETTINGS,
  MULTILANG_NAMESPACE,
  type MultiLangLocaleConfig,
  type MultiLangSettings,
  type TranslationGroupResponse
} from "./types.js";
import { detectLocaleDir, isValidBcp47Locale } from "./validation.js";

export type TranslationMutationResult =
  | { ok: true; data: TranslationGroupResponse }
  | { ok: false; status: 400 | 404 | 409; error: string; details?: Record<string, unknown> };

export function mergeMultiLangSettings(
  stored: Record<string, unknown> | null
): MultiLangSettings {
  if (!stored) {
    return {
      defaultLocale: DEFAULT_MULTILANG_SETTINGS.defaultLocale,
      prefixDefaultLocale: DEFAULT_MULTILANG_SETTINGS.prefixDefaultLocale,
      locales: DEFAULT_MULTILANG_SETTINGS.locales.map((l) => ({ ...l }))
    };
  }

  const rawLocales = Array.isArray(stored.locales) ? stored.locales : [];
  const locales: MultiLangLocaleConfig[] = [];
  const seen = new Set<string>();

  for (const item of rawLocales) {
    if (typeof item !== "object" || item === null) continue;
    const rec = item as Record<string, unknown>;
    if (!isValidBcp47Locale(rec.code) || seen.has(rec.code)) continue;
    seen.add(rec.code);
    const label = typeof rec.label === "string" && rec.label.trim() ? rec.label.trim() : rec.code;
    const dir = rec.dir === "rtl" || rec.dir === "ltr" ? rec.dir : detectLocaleDir(rec.code);
    locales.push({ code: rec.code, label, dir });
  }

  if (locales.length === 0) {
    locales.push({ ...DEFAULT_MULTILANG_SETTINGS.locales[0]! });
    seen.add(DEFAULT_MULTILANG_SETTINGS.defaultLocale);
  }

  const defaultLocale =
    isValidBcp47Locale(stored.defaultLocale) && seen.has(stored.defaultLocale)
      ? stored.defaultLocale
      : locales[0]!.code;

  return {
    defaultLocale,
    prefixDefaultLocale:
      typeof stored.prefixDefaultLocale === "boolean"
        ? stored.prefixDefaultLocale
        : DEFAULT_MULTILANG_SETTINGS.prefixDefaultLocale,
    locales
  };
}

export class MultiLangStorage {
  constructor(private readonly db: NewsdifyDatabase) {}

  async getSettings(): Promise<MultiLangSettings> {
    const [row] = await this.db
      .select({ data: settings.data })
      .from(settings)
      .where(eq(settings.namespace, MULTILANG_NAMESPACE))
      .limit(1);
    return mergeMultiLangSettings(row?.data ?? null);
  }

  async saveSettings(data: MultiLangSettings): Promise<MultiLangSettings> {
    const now = new Date();
    const payload = data as unknown as Record<string, unknown>;
    await this.db
      .insert(settings)
      .values({ namespace: MULTILANG_NAMESPACE, data: payload, updatedAt: now })
      .onConflictDoUpdate({
        target: settings.namespace,
        set: { data: payload, updatedAt: now }
      });
    return data;
  }

  async getContentTranslations(contentId: string): Promise<TranslationGroupResponse | null> {
    const [source] = await this.db
      .select({
        id: contents.id,
        locale: contents.locale,
        slug: contents.slug,
        title: contents.title,
        status: contents.status,
        translationGroupId: contents.translationGroupId
      })
      .from(contents)
      .where(eq(contents.id, contentId))
      .limit(1);

    if (!source) return null;

    const config = await this.getSettings();
    const siblings = source.translationGroupId
      ? await this.db
          .select({
            id: contents.id,
            locale: contents.locale,
            slug: contents.slug,
            title: contents.title,
            status: contents.status
          })
          .from(contents)
          .where(eq(contents.translationGroupId, source.translationGroupId))
      : [
          {
            id: source.id,
            locale: source.locale,
            slug: source.slug,
            title: source.title,
            status: source.status
          }
        ];

    const existingLocales = new Set(siblings.map((s) => s.locale));
    const missingLocales = config.locales
      .map((l) => l.code)
      .filter((code) => !existingLocales.has(code));

    return {
      entityId: source.id,
      locale: source.locale,
      translationGroupId: source.translationGroupId,
      translations: siblings,
      missingLocales
    };
  }

  async linkContentTranslation(
    contentId: string,
    targetId: string
  ): Promise<TranslationMutationResult> {
    if (contentId === targetId) {
      return { ok: false, status: 400, error: "Cannot link a content record to itself" };
    }

    const [source] = await this.db
      .select({
        id: contents.id,
        type: contents.type,
        locale: contents.locale,
        translationGroupId: contents.translationGroupId
      })
      .from(contents)
      .where(eq(contents.id, contentId))
      .limit(1);

    if (!source) {
      return { ok: false, status: 404, error: "Content not found" };
    }

    const [target] = await this.db
      .select({
        id: contents.id,
        type: contents.type,
        locale: contents.locale,
        translationGroupId: contents.translationGroupId
      })
      .from(contents)
      .where(eq(contents.id, targetId))
      .limit(1);

    if (!target) {
      return { ok: false, status: 404, error: "Target content not found" };
    }

    if (source.type !== target.type) {
      return {
        ok: false,
        status: 400,
        error: "Cannot link content records of different types"
      };
    }

    if (source.locale === target.locale) {
      return {
        ok: false,
        status: 409,
        error: "A translation for this locale already exists in the group",
        details: { locale: target.locale }
      };
    }

    const groupId = source.translationGroupId ?? target.translationGroupId ?? uuidv7();

    const existingInGroup = await this.db
      .select({ id: contents.id, locale: contents.locale })
      .from(contents)
      .where(eq(contents.translationGroupId, groupId));

    const conflict = existingInGroup.find(
      (row) => row.locale === target.locale && row.id !== target.id
    );
    if (conflict) {
      return {
        ok: false,
        status: 409,
        error: "A translation for this locale already exists in the group",
        details: { locale: target.locale, translationGroupId: groupId }
      };
    }

    const now = new Date();
    await this.db
      .update(contents)
      .set({ translationGroupId: groupId, updatedAt: now })
      .where(eq(contents.id, source.id));
    await this.db
      .update(contents)
      .set({ translationGroupId: groupId, updatedAt: now })
      .where(eq(contents.id, target.id));

    const updated = await this.getContentTranslations(source.id);
    return { ok: true, data: updated! };
  }

  async unlinkContentTranslation(contentId: string): Promise<boolean> {
    const [existing] = await this.db
      .select({ id: contents.id })
      .from(contents)
      .where(eq(contents.id, contentId))
      .limit(1);
    if (!existing) return false;

    await this.db
      .update(contents)
      .set({ translationGroupId: null, updatedAt: new Date() })
      .where(eq(contents.id, contentId));
    return true;
  }

  async getTermTranslations(termId: string): Promise<TranslationGroupResponse | null> {
    const [source] = await this.db
      .select({
        id: terms.id,
        locale: terms.locale,
        slug: terms.slug,
        name: terms.name,
        translationGroupId: terms.translationGroupId
      })
      .from(terms)
      .where(eq(terms.id, termId))
      .limit(1);

    if (!source) return null;

    const config = await this.getSettings();
    const siblings = source.translationGroupId
      ? await this.db
          .select({
            id: terms.id,
            locale: terms.locale,
            slug: terms.slug,
            name: terms.name
          })
          .from(terms)
          .where(eq(terms.translationGroupId, source.translationGroupId))
      : [
          {
            id: source.id,
            locale: source.locale,
            slug: source.slug,
            name: source.name
          }
        ];

    const existingLocales = new Set(siblings.map((s) => s.locale));
    const missingLocales = config.locales
      .map((l) => l.code)
      .filter((code) => !existingLocales.has(code));

    return {
      entityId: source.id,
      locale: source.locale,
      translationGroupId: source.translationGroupId,
      translations: siblings,
      missingLocales
    };
  }

  async linkTermTranslation(
    termId: string,
    targetId: string
  ): Promise<TranslationMutationResult> {
    if (termId === targetId) {
      return { ok: false, status: 400, error: "Cannot link a term record to itself" };
    }

    const [source] = await this.db
      .select({
        id: terms.id,
        taxonomy: terms.taxonomy,
        locale: terms.locale,
        translationGroupId: terms.translationGroupId
      })
      .from(terms)
      .where(eq(terms.id, termId))
      .limit(1);

    if (!source) {
      return { ok: false, status: 404, error: "Term not found" };
    }

    const [target] = await this.db
      .select({
        id: terms.id,
        taxonomy: terms.taxonomy,
        locale: terms.locale,
        translationGroupId: terms.translationGroupId
      })
      .from(terms)
      .where(eq(terms.id, targetId))
      .limit(1);

    if (!target) {
      return { ok: false, status: 404, error: "Target term not found" };
    }

    if (source.taxonomy !== target.taxonomy) {
      return {
        ok: false,
        status: 400,
        error: "Cannot link term records of different taxonomies"
      };
    }

    if (source.locale === target.locale) {
      return {
        ok: false,
        status: 409,
        error: "A translation for this locale already exists in the group",
        details: { locale: target.locale }
      };
    }

    const groupId = source.translationGroupId ?? target.translationGroupId ?? uuidv7();

    const existingInGroup = await this.db
      .select({ id: terms.id, locale: terms.locale })
      .from(terms)
      .where(eq(terms.translationGroupId, groupId));

    const conflict = existingInGroup.find(
      (row) => row.locale === target.locale && row.id !== target.id
    );
    if (conflict) {
      return {
        ok: false,
        status: 409,
        error: "A translation for this locale already exists in the group",
        details: { locale: target.locale, translationGroupId: groupId }
      };
    }

    const now = new Date();
    await this.db
      .update(terms)
      .set({ translationGroupId: groupId, updatedAt: now })
      .where(eq(terms.id, source.id));
    await this.db
      .update(terms)
      .set({ translationGroupId: groupId, updatedAt: now })
      .where(eq(terms.id, target.id));

    const updated = await this.getTermTranslations(source.id);
    return { ok: true, data: updated! };
  }

  async unlinkTermTranslation(termId: string): Promise<boolean> {
    const [existing] = await this.db
      .select({ id: terms.id })
      .from(terms)
      .where(eq(terms.id, termId))
      .limit(1);
    if (!existing) return false;

    await this.db
      .update(terms)
      .set({ translationGroupId: null, updatedAt: new Date() })
      .where(eq(terms.id, termId));
    return true;
  }
}
