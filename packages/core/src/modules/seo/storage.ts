import { and, eq } from "drizzle-orm";
import type { NewsdifyDatabase } from "../../db/client.js";
import { content_metadata } from "../../db/schema/content_metadata.js";
import { contents } from "../../db/schema/contents.js";
import { settings } from "../../db/schema/settings.js";
import { term_metadata } from "../../db/schema/term_metadata.js";
import { terms } from "../../db/schema/terms.js";
import {
  DEFAULT_SEO_SETTINGS,
  SEO_NAMESPACE,
  type SeoEntityMeta,
  type SeoGlobalSettings
} from "./types.js";

export function mergeSeoGlobalSettings(stored: Record<string, unknown> | null): SeoGlobalSettings {
  if (!stored) {
    return {
      ...DEFAULT_SEO_SETTINGS,
      titleTemplates: { ...DEFAULT_SEO_SETTINGS.titleTemplates },
      defaultRobots: { ...DEFAULT_SEO_SETTINGS.defaultRobots },
      identity: { ...DEFAULT_SEO_SETTINGS.identity }
    };
  }

  const storedTemplates =
    typeof stored.titleTemplates === "object" && stored.titleTemplates !== null
      ? (stored.titleTemplates as Partial<SeoGlobalSettings["titleTemplates"]>)
      : {};
  const storedRobots =
    typeof stored.defaultRobots === "object" && stored.defaultRobots !== null
      ? (stored.defaultRobots as Partial<SeoGlobalSettings["defaultRobots"]>)
      : {};
  const storedIdentity =
    typeof stored.identity === "object" && stored.identity !== null
      ? (stored.identity as Partial<SeoGlobalSettings["identity"]>)
      : {};

  return {
    titleSeparator:
      typeof stored.titleSeparator === "string" && stored.titleSeparator.trim()
        ? stored.titleSeparator
        : DEFAULT_SEO_SETTINGS.titleSeparator,
    titleTemplates: {
      home:
        typeof storedTemplates.home === "string"
          ? storedTemplates.home
          : DEFAULT_SEO_SETTINGS.titleTemplates.home,
      article:
        typeof storedTemplates.article === "string"
          ? storedTemplates.article
          : DEFAULT_SEO_SETTINGS.titleTemplates.article,
      page:
        typeof storedTemplates.page === "string"
          ? storedTemplates.page
          : DEFAULT_SEO_SETTINGS.titleTemplates.page,
      term:
        typeof storedTemplates.term === "string"
          ? storedTemplates.term
          : DEFAULT_SEO_SETTINGS.titleTemplates.term
    },
    ...(typeof stored.defaultOgImage === "string" && stored.defaultOgImage
      ? { defaultOgImage: stored.defaultOgImage }
      : {}),
    defaultRobots: {
      noindex:
        typeof storedRobots.noindex === "boolean"
          ? storedRobots.noindex
          : DEFAULT_SEO_SETTINGS.defaultRobots.noindex,
      nofollow:
        typeof storedRobots.nofollow === "boolean"
          ? storedRobots.nofollow
          : DEFAULT_SEO_SETTINGS.defaultRobots.nofollow
    },
    robotsTxt:
      typeof stored.robotsTxt === "string" ? stored.robotsTxt : DEFAULT_SEO_SETTINGS.robotsTxt,
    identity: {
      type: storedIdentity.type === "Person" ? "Person" : "Organization",
      name: typeof storedIdentity.name === "string" ? storedIdentity.name : "",
      ...(typeof storedIdentity.logoUrl === "string" && storedIdentity.logoUrl
        ? { logoUrl: storedIdentity.logoUrl }
        : {}),
      ...(typeof storedIdentity.url === "string" && storedIdentity.url
        ? { url: storedIdentity.url }
        : {})
    }
  };
}

export class SeoStorage {
  constructor(private readonly db: NewsdifyDatabase) {}

  async getGlobalSettings(): Promise<SeoGlobalSettings> {
    const [row] = await this.db
      .select({ data: settings.data })
      .from(settings)
      .where(eq(settings.namespace, SEO_NAMESPACE))
      .limit(1);
    return mergeSeoGlobalSettings(row?.data ?? null);
  }

  async saveGlobalSettings(data: SeoGlobalSettings): Promise<SeoGlobalSettings> {
    const now = new Date();
    const payload = data as unknown as Record<string, unknown>;
    await this.db
      .insert(settings)
      .values({ namespace: SEO_NAMESPACE, data: payload, updatedAt: now })
      .onConflictDoUpdate({
        target: settings.namespace,
        set: { data: payload, updatedAt: now }
      });
    return data;
  }

  async contentExists(contentId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: contents.id })
      .from(contents)
      .where(eq(contents.id, contentId))
      .limit(1);
    return Boolean(row);
  }

  async getContentSeo(contentId: string): Promise<SeoEntityMeta> {
    const [row] = await this.db
      .select({ data: content_metadata.data })
      .from(content_metadata)
      .where(
        and(
          eq(content_metadata.contentId, contentId),
          eq(content_metadata.namespace, SEO_NAMESPACE)
        )
      )
      .limit(1);
    return (row?.data as SeoEntityMeta | undefined) ?? {};
  }

  async saveContentSeo(contentId: string, data: SeoEntityMeta): Promise<SeoEntityMeta> {
    const now = new Date();
    const payload = data as unknown as Record<string, unknown>;
    await this.db
      .insert(content_metadata)
      .values({ contentId, namespace: SEO_NAMESPACE, data: payload, updatedAt: now })
      .onConflictDoUpdate({
        target: [content_metadata.contentId, content_metadata.namespace],
        set: { data: payload, updatedAt: now }
      });
    return data;
  }

  async termExists(termId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: terms.id })
      .from(terms)
      .where(eq(terms.id, termId))
      .limit(1);
    return Boolean(row);
  }

  async getTermSeo(termId: string): Promise<SeoEntityMeta> {
    const [row] = await this.db
      .select({ data: term_metadata.data })
      .from(term_metadata)
      .where(and(eq(term_metadata.termId, termId), eq(term_metadata.namespace, SEO_NAMESPACE)))
      .limit(1);
    return (row?.data as SeoEntityMeta | undefined) ?? {};
  }

  async saveTermSeo(termId: string, data: SeoEntityMeta): Promise<SeoEntityMeta> {
    const now = new Date();
    const payload = data as unknown as Record<string, unknown>;
    await this.db
      .insert(term_metadata)
      .values({ termId, namespace: SEO_NAMESPACE, data: payload, updatedAt: now })
      .onConflictDoUpdate({
        target: [term_metadata.termId, term_metadata.namespace],
        set: { data: payload, updatedAt: now }
      });
    return data;
  }
}
