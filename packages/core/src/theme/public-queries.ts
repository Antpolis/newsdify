import { and, desc, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";
import type { DatabaseConnection } from "../db/client.js";
import { content_terms, contents, media, redirects, terms, users } from "../db/schema/index.js";
import type { ContentDto, ContentTermDto } from "../dto/content.dto.js";
import type { TermDto } from "../dto/term.dto.js";

export interface PublicCoverMedia {
  url: string;
  alt: string;
  width: number | null;
  height: number | null;
}

export interface PublicAuthor {
  id: string;
  name: string;
}

export interface HydratedContentDto extends ContentDto {
  coverMedia: PublicCoverMedia | null;
  terms: ContentTermDto[];
  author: PublicAuthor | null;
}

export interface PublicRedirect {
  to: string;
  statusCode: number;
}

export interface ListPublishedResult {
  items: HydratedContentDto[];
  total: number;
}

export type PublicDb = DatabaseConnection["db"];

function toIsoString(value: Date | string | null | undefined): string | null {
  if (value == null) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

/**
 * Batch-hydrates cover media, linked terms (with `isPrimary`), and public author
 * (`id`, `name` only) for a list of content rows without N+1 queries.
 */
async function hydrateContents(
  db: PublicDb,
  rows: Array<typeof contents.$inferSelect>
): Promise<HydratedContentDto[]> {
  if (rows.length === 0) return [];

  const contentIds = rows.map((r) => r.id);
  const coverMediaIds = Array.from(
    new Set(rows.map((r) => r.coverMediaId).filter((id): id is string => Boolean(id)))
  );
  const authorIds = Array.from(
    new Set(rows.map((r) => r.authorId).filter((id): id is string => Boolean(id)))
  );

  const [mediaRows, termJoinRows, authorRows] = await Promise.all([
    coverMediaIds.length > 0
      ? db
          .select({
            id: media.id,
            path: media.path,
            alt: media.alt,
            width: media.width,
            height: media.height
          })
          .from(media)
          .where(inArray(media.id, coverMediaIds))
      : Promise.resolve([]),
    db
      .select({
        contentId: content_terms.contentId,
        isPrimary: content_terms.isPrimary,
        term: terms
      })
      .from(content_terms)
      .innerJoin(terms, eq(content_terms.termId, terms.id))
      .where(inArray(content_terms.contentId, contentIds)),
    authorIds.length > 0
      ? db
          .select({
            id: users.id,
            name: users.name
          })
          .from(users)
          .where(inArray(users.id, authorIds))
      : Promise.resolve([])
  ]);

  const mediaById = new Map<string, PublicCoverMedia>();
  for (const m of mediaRows) {
    const normalized = m.path.startsWith("/") ? m.path : `/${m.path}`;
    const url = normalized.startsWith("/uploads/") ? normalized : `/uploads${normalized}`;
    mediaById.set(m.id, {
      url,
      alt: m.alt,
      width: m.width ?? null,
      height: m.height ?? null
    });
  }

  const termsByContentId = new Map<string, ContentTermDto[]>();
  for (const row of termJoinRows) {
    const list = termsByContentId.get(row.contentId) ?? [];
    list.push({
      ...(row.term as unknown as TermDto),
      isPrimary: row.isPrimary
    });
    termsByContentId.set(row.contentId, list);
  }

  const authorById = new Map<string, PublicAuthor>();
  for (const a of authorRows) {
    authorById.set(a.id, { id: a.id, name: a.name });
  }

  return rows.map((row) => ({
    id: row.id,
    type: row.type,
    slug: row.slug,
    title: row.title,
    excerpt: row.excerpt,
    body: row.body,
    bodyText: row.bodyText,
    status: row.status,
    authorId: row.authorId,
    coverMediaId: row.coverMediaId,
    publishedAt: toIsoString(row.publishedAt),
    createdAt: toIsoString(row.createdAt) ?? "",
    updatedAt: toIsoString(row.updatedAt) ?? "",
    coverMedia: row.coverMediaId ? (mediaById.get(row.coverMediaId) ?? null) : null,
    terms: termsByContentId.get(row.id) ?? [],
    author: row.authorId ? (authorById.get(row.authorId) ?? null) : null
  }));
}

export async function findRedirect(db: PublicDb, fromPath: string): Promise<PublicRedirect | null> {
  const [row] = await db
    .select({
      toPath: redirects.toPath,
      statusCode: redirects.statusCode
    })
    .from(redirects)
    .where(eq(redirects.fromPath, fromPath))
    .limit(1);
  if (!row) return null;
  return { to: row.toPath, statusCode: row.statusCode };
}

/**
 * Returns a content item regardless of status so `private-route-guard.middleware.ts`
 * can enforce 404 for unauthenticated users and allow authenticated preview.
 */
export async function findContentByTypeAndSlug(
  db: PublicDb,
  type: string,
  slug: string,
  locale?: string
): Promise<HydratedContentDto | null> {
  const conditions = [eq(contents.type, type), eq(contents.slug, slug)];
  if (locale) {
    conditions.push(eq(contents.locale, locale));
  }
  const [row] = await db
    .select()
    .from(contents)
    .where(and(...conditions))
    .limit(1);
  if (!row) return null;
  const [hydrated] = await hydrateContents(db, [row]);
  return hydrated ?? null;
}

function publishedVisibilityFilter(now: Date = new Date()) {
  return or(isNull(contents.publishedAt), lte(contents.publishedAt, now))!;
}

export async function listPublishedArticles(
  db: PublicDb,
  params: { page: number; perPage: number; locale?: string }
): Promise<ListPublishedResult> {
  const offset = (params.page - 1) * params.perPage;
  const conditions = [
    eq(contents.status, "published"),
    eq(contents.type, "article"),
    publishedVisibilityFilter()
  ];
  if (params.locale) {
    conditions.push(eq(contents.locale, params.locale));
  }
  const filter = and(...conditions);
  const [rows, countRows] = await Promise.all([
    db
      .select()
      .from(contents)
      .where(filter)
      .orderBy(desc(contents.publishedAt))
      .limit(params.perPage)
      .offset(offset),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(contents)
      .where(filter)
  ]);
  const items = await hydrateContents(db, rows);
  return { items, total: countRows[0]?.count ?? 0 };
}

export async function findTermByTaxonomyAndSlug(
  db: PublicDb,
  taxonomy: string,
  slug: string,
  locale?: string
): Promise<TermDto | null> {
  const conditions = [eq(terms.taxonomy, taxonomy), eq(terms.slug, slug)];
  if (locale) {
    conditions.push(eq(terms.locale, locale));
  }
  const [row] = await db
    .select()
    .from(terms)
    .where(and(...conditions))
    .limit(1);
  return (row as unknown as TermDto) ?? null;
}

export async function listPublishedArticlesByTerm(
  db: PublicDb,
  params: { termId: string; page: number; perPage: number; locale?: string }
): Promise<ListPublishedResult> {
  const offset = (params.page - 1) * params.perPage;
  const conditions = [
    eq(content_terms.termId, params.termId),
    eq(contents.status, "published"),
    eq(contents.type, "article"),
    publishedVisibilityFilter()
  ];
  if (params.locale) {
    conditions.push(eq(contents.locale, params.locale));
  }
  const filter = and(...conditions);
  const [rows, countRows] = await Promise.all([
    db
      .select({ content: contents })
      .from(content_terms)
      .innerJoin(contents, eq(content_terms.contentId, contents.id))
      .where(filter)
      .orderBy(desc(contents.publishedAt))
      .limit(params.perPage)
      .offset(offset),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(content_terms)
      .innerJoin(contents, eq(content_terms.contentId, contents.id))
      .where(filter)
  ]);
  const items = await hydrateContents(
    db,
    rows.map((r) => r.content)
  );
  return { items, total: countRows[0]?.count ?? 0 };
}

export async function listCategories(db: PublicDb, locale?: string): Promise<TermDto[]> {
  const termConditions = [eq(terms.taxonomy, "category")];
  const contentConditions = [
    eq(contents.status, "published"),
    eq(contents.type, "article"),
    publishedVisibilityFilter()
  ];
  if (locale) {
    termConditions.push(eq(terms.locale, locale));
    contentConditions.push(eq(contents.locale, locale));
  }

  const [rows, countRows] = await Promise.all([
    db
      .select()
      .from(terms)
      .where(and(...termConditions)),
    db
      .select({
        termId: content_terms.termId,
        count: sql<number>`count(distinct ${content_terms.contentId})::int`
      })
      .from(content_terms)
      .innerJoin(contents, eq(content_terms.contentId, contents.id))
      .where(and(...contentConditions))
      .groupBy(content_terms.termId)
  ]);

  const countByTermId = new Map<string, number>();
  for (const row of countRows) {
    countByTermId.set(row.termId, Number(row.count ?? 0));
  }

  return (rows as unknown as TermDto[]).map((row) => ({
    ...row,
    articleCount: row.id ? (countByTermId.get(row.id) ?? 0) : 0
  }));
}
