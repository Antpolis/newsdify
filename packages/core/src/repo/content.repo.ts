import { randomUUID } from "node:crypto";
import { and, asc, count, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { Inject, Service } from "@tsed/di";
import { NEWSDIFY_DB, type NewsdifyDatabase } from "../db/client.ts";
import {
  buildPaginationMeta,
  parsePaginationQuery,
  type PaginatedResult
} from "../ulti/pagination.ulti.ts";
import { ContentEventHook } from "../hooks/event/content-event.hook.ts";
import { ContentFilterHook } from "../hooks/filter/content-filter.hook.ts";
import { BaseRepository } from "./base.repo.ts";
import { content_media, content_terms, contents, media, terms, users } from "../db/schema/index.ts";
import { renderContentBody, sanitizeHtml, slugify, stripHtmlToText } from "../admin/content-format.js";
import {
  CONTENT_BEFORE_CREATE_FILTER,
  CONTENT_BEFORE_UPDATE_FILTER,
  CONTENT_BODY_HTML_FILTER,
  CONTENT_CREATED_EVENT,
  CONTENT_DELETED_EVENT,
  CONTENT_STATUSES_FILTER,
  CONTENT_TYPES_FILTER,
  CONTENT_UPDATED_EVENT,
  type ContentBodyHtmlPayload,
  type ContentDeletedEventPayload,
  type ContentMutationEventPayload,
  type ContentSavePayload,
  type MetadataOption
} from "../hooks/index.js";
import { validate as isUuid } from "uuid";
import {
  DEFAULT_CONTENT_STATUSES,
  DEFAULT_CONTENT_TYPES
} from "../hooks/filter/content-filter.hook.ts";
import type { ContentStatusAuthorizationGuard } from "../interfaces/module.js";

export class ContentServiceError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ContentServiceError";
    this.status = status;
    this.code = code;
  }
}

export interface ContentTermInput {
  termId: string;
  isPrimary?: boolean;
}

import type {
  ContentMediaDto,
  ContentDto,
  ContentTermDto
} from "../dto/content.dto.ts";
export type { ContentMediaDto, ContentDto, ContentTermDto };

export interface ContentMediaInput {
  mediaId: string;
  role?: string;
  position?: number;
}

export interface ListContentsQuery {
  type?: string;
  locale?: string;
  translationGroupId?: string;
  status?: string;
  termId?: string;
  q?: string;
  page?: number | string;
  perPage?: number | string;
}

export interface CreateContentInput {
  type?: string;
  locale?: string;
  translationGroupId?: string | null;
  title?: string;
  slug?: string;
  excerpt?: string | null;
  bodyText?: string;
  bodyFormat?: "markdown" | "text" | "html";
  status?: string;
  authorId?: string | null;
  publishedAt?: string | null;
  coverMediaId?: string | null;
  terms?: ContentTermInput[];
  media?: ContentMediaInput[];
}

export interface UpdateContentInput {
  type?: string;
  locale?: string;
  translationGroupId?: string | null;
  title?: string;
  slug?: string;
  excerpt?: string | null;
  bodyText?: string;
  bodyFormat?: "markdown" | "text" | "html";
  status?: string;
  authorId?: string | null;
  publishedAt?: string | null;
  coverMediaId?: string | null;
  terms?: ContentTermInput[];
  media?: ContentMediaInput[];
}

export interface ContentServiceDeps {
  db: NewsdifyDatabase;
  applyFilters?: <T>(hook: string, value: T) => Promise<T>;
  emitEvent?: (hook: string, payload: unknown) => Promise<void>;
  authorizeStatusChange?: ContentStatusAuthorizationGuard;
}

type DbTransaction = Parameters<Parameters<NewsdifyDatabase["transaction"]>[0]>[0];
type DbExecutor = NewsdifyDatabase | DbTransaction;

function isPgUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const err = error as { code?: string; cause?: { code?: string } };
  return err.code === "23505" || err.cause?.code === "23505";
}

function normalizeBodyFormat(format: unknown): "markdown" | "text" | "html" {
  if (format === "text") {
    return "text";
  }
  if (format === "html") {
    return "html";
  }
  return "markdown";
}

function parsePublishedAt(value: unknown): Date | null | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (value === null || value === "") {
    return null;
  }
  if (typeof value !== "string") {
    throw new ContentServiceError(
      400,
      "INVALID_PUBLISHED_AT",
      "publishedAt must be a valid ISO-8601 date string"
    );
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new ContentServiceError(
      400,
      "INVALID_PUBLISHED_AT",
      "publishedAt must be a valid ISO-8601 date string"
    );
  }
  return parsed;
}

function serializeContent(
  row: typeof contents.$inferSelect,
  linkedTerms: ContentTermDto[] = [],
  linkedMedia: ContentMediaDto[] = []
): ContentDto {
  return {
    id: row.id,
    type: row.type,
    locale: row.locale,
    translationGroupId: row.translationGroupId,
    slug: row.slug,
    title: row.title,
    excerpt: row.excerpt,
    body: row.body,
    bodyText: row.bodyText,
    status: row.status,
    authorId: row.authorId,
    coverMediaId: row.coverMediaId,
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    terms: linkedTerms,
    media: linkedMedia
  };
}

@Service()
export class ContentService extends BaseRepository<ContentDto> {
  private readonly db: NewsdifyDatabase;
  private applyFilters?: <T>(hook: string, value: T) => Promise<T>;
  private emitEvent?: (hook: string, payload: unknown) => Promise<void>;
  private authorizeStatusChange?: ContentStatusAuthorizationGuard;

  constructor(
    @Inject(NEWSDIFY_DB) db: NewsdifyDatabase,
    @Inject(ContentEventHook) private readonly contentEventHook?: ContentEventHook,
    @Inject(ContentFilterHook) private readonly contentFilterHook?: ContentFilterHook
  ) {
    super();
    this.db = db;
  }

  public setHooks(
    deps?: Pick<ContentServiceDeps, "applyFilters" | "emitEvent" | "authorizeStatusChange">
  ): this {
    this.applyFilters = deps?.applyFilters;
    this.emitEvent = deps?.emitEvent;
    this.authorizeStatusChange = deps?.authorizeStatusChange;
    return this;
  }

  private async getValidTypes(): Promise<MetadataOption[]> {
    if (this.applyFilters) {
      return this.applyFilters<MetadataOption[]>(CONTENT_TYPES_FILTER, [...DEFAULT_CONTENT_TYPES]);
    }
    return this.contentFilterHook ? this.contentFilterHook.getTypes() : [...DEFAULT_CONTENT_TYPES];
  }

  private async getValidStatuses(): Promise<MetadataOption[]> {
    if (this.applyFilters) {
      return this.applyFilters<MetadataOption[]>(
        CONTENT_STATUSES_FILTER,
        [...DEFAULT_CONTENT_STATUSES]
      );
    }
    return this.contentFilterHook
      ? this.contentFilterHook.getStatuses()
      : [...DEFAULT_CONTENT_STATUSES];
  }

  override getById(id: string): Promise<ContentDto | null> {
    return this.getContentById(id);
  }

  private async renderAndSanitizeBody(
    bodyText: string,
    format: "markdown" | "text" | "html",
    type: string
  ): Promise<string> {
    const initialHtml = renderContentBody(bodyText, format);
    if (!this.applyFilters) {
      return initialHtml;
    }
    const payload: ContentBodyHtmlPayload = {
      html: initialHtml,
      bodyText,
      format,
      type
    };
    const filtered = await this.applyFilters(CONTENT_BODY_HTML_FILTER, payload);
    return sanitizeHtml(filtered.html);
  }

  private async loadLinkedTermsMap(
    executor: DbExecutor,
    contentIds: string[]
  ): Promise<Map<string, ContentTermDto[]>> {
    const map = new Map<string, ContentTermDto[]>();
    if (contentIds.length === 0) {
      return map;
    }
    const rows = await executor
      .select({
        contentId: content_terms.contentId,
        isPrimary: content_terms.isPrimary,
        id: terms.id,
        taxonomy: terms.taxonomy,
        slug: terms.slug,
        name: terms.name
      })
      .from(content_terms)
      .innerJoin(terms, eq(content_terms.termId, terms.id))
      .where(inArray(content_terms.contentId, contentIds))
      .orderBy(desc(content_terms.isPrimary), asc(terms.name));

    for (const row of rows) {
      const list = map.get(row.contentId) ?? [];
      list.push({
        id: row.id,
        taxonomy: row.taxonomy,
        slug: row.slug,
        name: row.name,
        isPrimary: row.isPrimary
      });
      map.set(row.contentId, list);
    }
    return map;
  }

  private async loadLinkedMediaMap(
    executor: DbExecutor,
    contentIds: string[]
  ): Promise<Map<string, ContentMediaDto[]>> {
    const map = new Map<string, ContentMediaDto[]>();
    if (contentIds.length === 0) {
      return map;
    }
    const rows = await executor
      .select({
        contentId: content_media.contentId,
        role: content_media.role,
        position: content_media.position,
        id: media.id,
        path: media.path,
        mimeType: media.mimeType,
        width: media.width,
        height: media.height,
        alt: media.alt
      })
      .from(content_media)
      .innerJoin(media, eq(content_media.mediaId, media.id))
      .where(inArray(content_media.contentId, contentIds))
      .orderBy(asc(content_media.role), asc(content_media.position));

    for (const row of rows) {
      const list = map.get(row.contentId) ?? [];
      list.push({
        id: row.id,
        path: row.path,
        mimeType: row.mimeType,
        width: row.width,
        height: row.height,
        alt: row.alt,
        role: row.role,
        position: row.position
      });
      map.set(row.contentId, list);
    }
    return map;
  }

  private async assertMediaExists(executor: DbExecutor, mediaId: string): Promise<void> {
    if (!isUuid(mediaId)) {
      throw new ContentServiceError(400, "INVALID_MEDIA_ID", "Invalid media ID format");
    }
    const rows = await executor.select({ id: media.id }).from(media).where(eq(media.id, mediaId)).limit(1);
    if (rows.length === 0) {
      throw new ContentServiceError(400, "MEDIA_NOT_FOUND", `Media not found: ${mediaId}`);
    }
  }

  private async assertAuthorExists(executor: DbExecutor, authorId: string): Promise<void> {
    if (!isUuid(authorId)) {
      throw new ContentServiceError(400, "INVALID_AUTHOR_ID", "Invalid authorId format");
    }
    const rows = await executor.select({ id: users.id }).from(users).where(eq(users.id, authorId)).limit(1);
    if (rows.length === 0) {
      throw new ContentServiceError(400, "AUTHOR_NOT_FOUND", `Author not found: ${authorId}`);
    }
  }

  private async replaceContentTermsTx(
    tx: DbTransaction,
    contentId: string,
    termInputs: ContentTermInput[]
  ): Promise<void> {
    const deduped = new Map<string, boolean>();
    for (const item of termInputs) {
      if (!item || typeof item.termId !== "string" || !isUuid(item.termId)) {
        throw new ContentServiceError(400, "INVALID_TERM_ID", "Invalid term ID format");
      }
      deduped.set(item.termId, Boolean(item.isPrimary));
    }

    const termIds = Array.from(deduped.keys());
    if (termIds.length > 0) {
      const existing = await tx
        .select({ id: terms.id })
        .from(terms)
        .where(inArray(terms.id, termIds));
      if (existing.length !== termIds.length) {
        throw new ContentServiceError(400, "TERM_NOT_FOUND", "One or more terms do not exist");
      }
    }

    await tx.delete(content_terms).where(eq(content_terms.contentId, contentId));
    if (termIds.length > 0) {
      await tx.insert(content_terms).values(
        termIds.map((termId) => ({
          contentId,
          termId,
          isPrimary: deduped.get(termId) ?? false
        }))
      );
    }
  }

  private async replaceContentMediaTx(
    tx: DbTransaction,
    contentId: string,
    mediaInputs: ContentMediaInput[]
  ): Promise<void> {
    const deduped = new Map<string, { mediaId: string; role: string; position: number }>();
    for (let i = 0; i < mediaInputs.length; i++) {
      const item = mediaInputs[i];
      if (!item || typeof item.mediaId !== "string" || !isUuid(item.mediaId)) {
        throw new ContentServiceError(400, "INVALID_MEDIA_ID", "Invalid media ID format");
      }
      const role = typeof item.role === "string" && item.role.trim() ? item.role.trim() : "inline";
      const position =
        typeof item.position === "number" && Number.isInteger(item.position) && item.position >= 0
          ? item.position
          : i;
      deduped.set(`${item.mediaId}:${role}`, { mediaId: item.mediaId, role, position });
    }

    const values = Array.from(deduped.values());
    const uniqueMediaIds = Array.from(new Set(values.map((v) => v.mediaId)));
    if (uniqueMediaIds.length > 0) {
      const existing = await tx
        .select({ id: media.id })
        .from(media)
        .where(inArray(media.id, uniqueMediaIds));
      if (existing.length !== uniqueMediaIds.length) {
        throw new ContentServiceError(400, "MEDIA_NOT_FOUND", "One or more media items do not exist");
      }
    }

    await tx.delete(content_media).where(eq(content_media.contentId, contentId));
    if (values.length > 0) {
      await tx.insert(content_media).values(
        values.map((v) => ({
          contentId,
          mediaId: v.mediaId,
          role: v.role,
          position: v.position
        }))
      );
    }
  }

  async listContents(query: ListContentsQuery = {}): Promise<PaginatedResult<ContentDto>> {
    const { page, perPage, offset } = parsePaginationQuery(query);
    const conditions: SQL[] = [];

    if (query.type) {
      conditions.push(eq(contents.type, query.type));
    }
    if (query.locale) {
      conditions.push(eq(contents.locale, query.locale));
    }
    if (query.translationGroupId) {
      conditions.push(eq(contents.translationGroupId, query.translationGroupId));
    }
    if (query.status) {
      conditions.push(eq(contents.status, query.status));
    }
    if (query.termId) {
      if (!isUuid(query.termId)) {
        throw new ContentServiceError(400, "INVALID_TERM_ID", "Invalid termId format");
      }
      const termContentRows = await this.db
        .select({ contentId: content_terms.contentId })
        .from(content_terms)
        .where(eq(content_terms.termId, query.termId));
      const ids = termContentRows.map((r) => r.contentId);
      if (ids.length === 0) {
        return { items: [], pagination: buildPaginationMeta(page, perPage, 0) };
      }
      conditions.push(inArray(contents.id, ids));
    }
    if (query.q && query.q.trim()) {
      const search = query.q.trim();
      const pattern = `%${search}%`;
      const qCondition = or(
        sql`${contents.searchVector} @@ plainto_tsquery('simple', ${search})`,
        ilike(contents.title, pattern),
        ilike(contents.slug, pattern)
      );
      if (qCondition) {
        conditions.push(qCondition);
      }
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const [{ value: totalRaw }] = await this.db
      .select({ value: count() })
      .from(contents)
      .where(whereClause);
    const total = Number(totalRaw ?? 0);

    const rows = await this.db
      .select()
      .from(contents)
      .where(whereClause)
      .orderBy(sql`${contents.publishedAt} DESC NULLS LAST`, desc(contents.updatedAt), desc(contents.id))
      .limit(perPage)
      .offset(offset);

    const ids = rows.map((r) => r.id);
    const [termsMap, mediaMap] = await Promise.all([
      this.loadLinkedTermsMap(this.db, ids),
      this.loadLinkedMediaMap(this.db, ids)
    ]);

    return {
      items: rows.map((row) =>
        serializeContent(row, termsMap.get(row.id) ?? [], mediaMap.get(row.id) ?? [])
      ),
      pagination: buildPaginationMeta(page, perPage, total)
    };
  }

  async findByTranslationGroupId(groupId: string): Promise<ContentDto[]> {
    const result = await this.listContents({ translationGroupId: groupId, perPage: 100 });
    return result.items;
  }

  async getContentRowById(id: string): Promise<typeof contents.$inferSelect> {
    if (!isUuid(id)) {
      throw new ContentServiceError(400, "INVALID_CONTENT_ID", "Invalid content ID format");
    }
    const rows = await this.db.select().from(contents).where(eq(contents.id, id)).limit(1);
    if (rows.length === 0) {
      throw new ContentServiceError(404, "CONTENT_NOT_FOUND", "Content not found");
    }
    return rows[0];
  }

  async getContentById(id: string): Promise<ContentDto> {
    const row = await this.getContentRowById(id);
    const [termsMap, mediaMap] = await Promise.all([
      this.loadLinkedTermsMap(this.db, [row.id]),
      this.loadLinkedMediaMap(this.db, [row.id])
    ]);
    return serializeContent(row, termsMap.get(row.id) ?? [], mediaMap.get(row.id) ?? []);
  }

  async createContent(
    input: CreateContentInput,
    actorId: string,
    actorRole = ""
  ): Promise<ContentDto> {
    const type = typeof input.type === "string" ? input.type.trim() : "";
    const validTypes = await this.getValidTypes();
    const validStatuses = await this.getValidStatuses();
    if (!type || !validTypes.some((t) => t.name === type)) {
      throw new ContentServiceError(400, "INVALID_CONTENT_TYPE", `Unsupported content type: ${type || "(empty)"}`);
    }

    const status = typeof input.status === "string" && input.status.trim() ? input.status.trim() : "draft";
    if (!validStatuses.some((s) => s.name === status)) {
      throw new ContentServiceError(400, "INVALID_CONTENT_STATUS", `Unsupported content status: ${status}`);
    }

    const title = typeof input.title === "string" ? input.title.trim() : "";
    if (!title) {
      throw new ContentServiceError(400, "INVALID_TITLE", "Title is required");
    }

    const rawSlug = typeof input.slug === "string" && input.slug.trim() ? input.slug : title;
    const slug = slugify(rawSlug);
    if (!slug) {
      throw new ContentServiceError(400, "INVALID_SLUG", "Slug could not be derived from title");
    }

    const excerpt = typeof input.excerpt === "string" ? input.excerpt : "";
    const rawBodyInput = typeof input.bodyText === "string" ? input.bodyText : "";
    const bodyFormat = normalizeBodyFormat(input.bodyFormat);
    const body = await this.renderAndSanitizeBody(rawBodyInput, bodyFormat, type);
    const bodyText = bodyFormat === "html" ? stripHtmlToText(body) : rawBodyInput;
    const coverMediaId =
      input.coverMediaId === undefined || input.coverMediaId === null || input.coverMediaId === ""
        ? null
        : input.coverMediaId;

    if (coverMediaId !== null) {
      await this.assertMediaExists(this.db, coverMediaId);
    }

    const resolvedAuthorId =
      input.authorId === undefined || input.authorId === null || input.authorId === ""
        ? actorId
        : input.authorId;
    if (resolvedAuthorId !== actorId) {
      await this.assertAuthorExists(this.db, resolvedAuthorId);
    }

    const parsedPublishedAt = parsePublishedAt(input.publishedAt);

    let payload: ContentSavePayload = {
      type,
      title,
      slug,
      excerpt,
      body,
      bodyText,
      status,
      coverMediaId,
      terms: input.terms,
      media: input.media?.map((m, i) => ({
        mediaId: m.mediaId,
        role: typeof m.role === "string" && m.role.trim() ? m.role.trim() : "inline",
        position: typeof m.position === "number" && Number.isInteger(m.position) && m.position >= 0 ? m.position : i
      }))
    };

    if (this.applyFilters) {
      payload = await this.applyFilters(CONTENT_BEFORE_CREATE_FILTER, payload);
    }

    if (this.authorizeStatusChange) {
      try {
        await this.authorizeStatusChange({
          actor: { id: actorId, role: actorRole },
          contentType: payload.type,
          existingStatus: null,
          nextStatus: payload.status,
          isCreate: true
        });
      } catch (err) {
        if (err instanceof ContentServiceError) {
          throw err;
        }
        const message = err instanceof Error ? err.message : "Status transition forbidden";
        throw new ContentServiceError(403, "STATUS_TRANSITION_FORBIDDEN", message);
      }
    }

    const locale = typeof input.locale === "string" && input.locale.trim() ? input.locale.trim() : "en-US";
    const translationGroupId =
      input.translationGroupId === undefined || input.translationGroupId === null || input.translationGroupId === ""
        ? null
        : input.translationGroupId;

    const now = new Date();
    const id = randomUUID();
    const publishedAt =
      parsedPublishedAt !== undefined
        ? parsedPublishedAt
        : payload.status === "published"
          ? now
          : null;

    let createdRecord: ContentDto;
    try {
      createdRecord = await this.db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(contents)
          .values({
            id,
            type: payload.type,
            locale,
            translationGroupId,
            slug: payload.slug,
            title: payload.title,
            excerpt: payload.excerpt ?? "",
            body: sanitizeHtml(payload.body),
            bodyText: payload.bodyText,
            status: payload.status,
            authorId: resolvedAuthorId,
            coverMediaId: payload.coverMediaId,
            publishedAt,
            createdAt: now,
            updatedAt: now
          })
          .returning();

        if (payload.terms !== undefined) {
          await this.replaceContentTermsTx(tx, id, payload.terms);
        }
        if (payload.media !== undefined) {
          await this.replaceContentMediaTx(
            tx,
            id,
            payload.media.map((m) => ({ mediaId: m.mediaId, role: m.role, position: m.position }))
          );
        }

        const [termsMap, mediaMap] = await Promise.all([
          this.loadLinkedTermsMap(tx, [id]),
          this.loadLinkedMediaMap(tx, [id])
        ]);
        return serializeContent(inserted, termsMap.get(id) ?? [], mediaMap.get(id) ?? []);
      });
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        throw new ContentServiceError(
          409,
          "DUPLICATE_SLUG",
          `Content with type "${payload.type}" and slug "${payload.slug}" already exists`
        );
      }
      throw error;
    }

    if (this.emitEvent) {
      const eventPayload: ContentMutationEventPayload = {
        content: createdRecord as unknown as Record<string, unknown>,
        actorId
      };
      await this.emitEvent(CONTENT_CREATED_EVENT, eventPayload);
    }

    return createdRecord;
  }

  async updateContent(
    id: string,
    input: UpdateContentInput,
    actorId: string,
    actorRole = ""
  ): Promise<ContentDto> {
    const existing = await this.getContentRowById(id);

    const nextType = input.type !== undefined ? input.type.trim() : existing.type;
    const validTypes = await this.getValidTypes();
    const validStatuses = await this.getValidStatuses();
    if (!nextType || !validTypes.some((t) => t.name === nextType)) {
      throw new ContentServiceError(400, "INVALID_CONTENT_TYPE", `Unsupported content type: ${nextType}`);
    }

    const nextStatus = input.status !== undefined ? input.status.trim() : existing.status;
    if (!nextStatus || !validStatuses.some((s) => s.name === nextStatus)) {
      throw new ContentServiceError(400, "INVALID_CONTENT_STATUS", `Unsupported content status: ${nextStatus}`);
    }

    const nextTitle = input.title !== undefined ? input.title.trim() : existing.title;
    if (!nextTitle) {
      throw new ContentServiceError(400, "INVALID_TITLE", "Title cannot be empty");
    }

    const nextSlug = input.slug !== undefined ? slugify(input.slug) : existing.slug;
    if (!nextSlug) {
      throw new ContentServiceError(400, "INVALID_SLUG", "Slug cannot be empty");
    }

    const nextExcerpt =
      input.excerpt !== undefined ? (input.excerpt ?? "") : existing.excerpt;
    const bodyFormat = normalizeBodyFormat(input.bodyFormat);
    const rawBodyInput = input.bodyText !== undefined ? input.bodyText : existing.bodyText;
    const bodyChanged = input.bodyText !== undefined || input.bodyFormat !== undefined;
    const nextBody = bodyChanged
      ? await this.renderAndSanitizeBody(rawBodyInput, bodyFormat, nextType)
      : existing.body;
    const nextBodyText =
      bodyChanged && bodyFormat === "html" ? stripHtmlToText(nextBody) : rawBodyInput;

    const nextCoverMediaId =
      input.coverMediaId !== undefined
        ? input.coverMediaId === null || input.coverMediaId === ""
          ? null
          : input.coverMediaId
        : existing.coverMediaId;

    if (nextCoverMediaId !== null && input.coverMediaId !== undefined) {
      await this.assertMediaExists(this.db, nextCoverMediaId);
    }

    const nextAuthorId =
      input.authorId !== undefined
        ? input.authorId === null || input.authorId === ""
          ? null
          : input.authorId
        : existing.authorId;
    if (nextAuthorId !== null && input.authorId !== undefined) {
      await this.assertAuthorExists(this.db, nextAuthorId);
    }

    const parsedPublishedAt = parsePublishedAt(input.publishedAt);

    let patchPayload: Partial<ContentSavePayload> = {
      type: nextType,
      title: nextTitle,
      slug: nextSlug,
      excerpt: nextExcerpt,
      body: nextBody,
      bodyText: nextBodyText,
      status: nextStatus,
      coverMediaId: nextCoverMediaId,
      terms: input.terms,
      media: input.media?.map((m, i) => ({
        mediaId: m.mediaId,
        role: typeof m.role === "string" && m.role.trim() ? m.role.trim() : "inline",
        position: typeof m.position === "number" && Number.isInteger(m.position) && m.position >= 0 ? m.position : i
      }))
    };

    if (this.applyFilters) {
      patchPayload = await this.applyFilters(CONTENT_BEFORE_UPDATE_FILTER, patchPayload);
    }

    const nextLocale =
      input.locale !== undefined && input.locale.trim() ? input.locale.trim() : existing.locale;
    const nextTranslationGroupId =
      input.translationGroupId !== undefined
        ? input.translationGroupId === null || input.translationGroupId === ""
          ? null
          : input.translationGroupId
        : existing.translationGroupId;

    const now = new Date();
    const resolvedStatus = patchPayload.status ?? nextStatus;

    if (this.authorizeStatusChange) {
      try {
        await this.authorizeStatusChange({
          actor: { id: actorId, role: actorRole },
          contentType: patchPayload.type ?? nextType,
          existingStatus: existing.status,
          nextStatus: resolvedStatus,
          isCreate: false
        });
      } catch (err) {
        if (err instanceof ContentServiceError) {
          throw err;
        }
        const message = err instanceof Error ? err.message : "Status transition forbidden";
        throw new ContentServiceError(403, "STATUS_TRANSITION_FORBIDDEN", message);
      }
    }
    const publishedAt =
      parsedPublishedAt !== undefined
        ? parsedPublishedAt
        : resolvedStatus === "published" && existing.publishedAt === null
          ? now
          : existing.publishedAt;

    let updatedRecord: ContentDto;
    try {
      updatedRecord = await this.db.transaction(async (tx) => {
        const [updated] = await tx
          .update(contents)
          .set({
            type: patchPayload.type ?? nextType,
            locale: nextLocale,
            translationGroupId: nextTranslationGroupId,
            slug: patchPayload.slug ?? nextSlug,
            title: patchPayload.title ?? nextTitle,
            excerpt: patchPayload.excerpt ?? nextExcerpt,
            body: sanitizeHtml(patchPayload.body ?? nextBody),
            bodyText: patchPayload.bodyText ?? nextBodyText,
            status: resolvedStatus,
            authorId: nextAuthorId,
            coverMediaId:
              patchPayload.coverMediaId !== undefined
                ? patchPayload.coverMediaId
                : nextCoverMediaId,
            publishedAt,
            updatedAt: now
          })
          .where(eq(contents.id, id))
          .returning();

        if (patchPayload.terms !== undefined) {
          await this.replaceContentTermsTx(tx, id, patchPayload.terms);
        }
        if (patchPayload.media !== undefined) {
          await this.replaceContentMediaTx(
            tx,
            id,
            patchPayload.media.map((m) => ({
              mediaId: m.mediaId,
              role: m.role,
              position: m.position
            }))
          );
        }

        const [termsMap, mediaMap] = await Promise.all([
          this.loadLinkedTermsMap(tx, [id]),
          this.loadLinkedMediaMap(tx, [id])
        ]);
        return serializeContent(updated, termsMap.get(id) ?? [], mediaMap.get(id) ?? []);
      });
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        throw new ContentServiceError(
          409,
          "DUPLICATE_SLUG",
          `Content with type "${patchPayload.type ?? nextType}" and slug "${patchPayload.slug ?? nextSlug}" already exists`
        );
      }
      throw error;
    }

    if (this.emitEvent) {
      const eventPayload: ContentMutationEventPayload = {
        content: updatedRecord as unknown as Record<string, unknown>,
        actorId
      };
      await this.emitEvent(CONTENT_UPDATED_EVENT, eventPayload);
    }

    return updatedRecord;
  }

  async replaceTerms(
    id: string,
    termInputs: ContentTermInput[],
    actorId: string
  ): Promise<ContentDto> {
    const existing = await this.getContentRowById(id);
    const updatedRecord = await this.db.transaction(async (tx) => {
      await this.replaceContentTermsTx(tx, id, termInputs);
      const [termsMap, mediaMap] = await Promise.all([
        this.loadLinkedTermsMap(tx, [id]),
        this.loadLinkedMediaMap(tx, [id])
      ]);
      return serializeContent(existing, termsMap.get(id) ?? [], mediaMap.get(id) ?? []);
    });

    if (this.emitEvent) {
      const eventPayload: ContentMutationEventPayload = {
        content: updatedRecord as unknown as Record<string, unknown>,
        actorId
      };
      await this.emitEvent(CONTENT_UPDATED_EVENT, eventPayload);
    }

    return updatedRecord;
  }

  async replaceMedia(
    id: string,
    mediaInputs: ContentMediaInput[],
    actorId: string
  ): Promise<ContentDto> {
    const existing = await this.getContentRowById(id);
    const updatedRecord = await this.db.transaction(async (tx) => {
      await this.replaceContentMediaTx(tx, id, mediaInputs);
      const [termsMap, mediaMap] = await Promise.all([
        this.loadLinkedTermsMap(tx, [id]),
        this.loadLinkedMediaMap(tx, [id])
      ]);
      return serializeContent(existing, termsMap.get(id) ?? [], mediaMap.get(id) ?? []);
    });

    if (this.emitEvent) {
      const eventPayload: ContentMutationEventPayload = {
        content: updatedRecord as unknown as Record<string, unknown>,
        actorId
      };
      await this.emitEvent(CONTENT_UPDATED_EVENT, eventPayload);
    }

    return updatedRecord;
  }

  async deleteContent(id: string, actorId: string): Promise<void> {
    const existing = await this.getContentRowById(id);
    await this.db.transaction(async (tx) => {
      await tx.delete(contents).where(eq(contents.id, id));
    });

    if (this.emitEvent) {
      const eventPayload: ContentDeletedEventPayload = {
        contentId: existing.id,
        type: existing.type,
        actorId
      };
      await this.emitEvent(CONTENT_DELETED_EVENT, eventPayload);
    }
  }
}
