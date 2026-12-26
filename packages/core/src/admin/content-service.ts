import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import type { NewsdifyDatabase } from "../db/client.js";
import { content_media, content_terms, contents, media, terms } from "../db/schema.js";
import { renderContentBody, sanitizeHtml, slugify, stripHtmlToText } from "./content-format.js";
import {
  ADMIN_HOOKS,
  type ContentBodyHtmlPayload,
  type ContentDeletedEventPayload,
  type ContentMutationEventPayload,
  type ContentSavePayload
} from "./hooks.js";
import { isValidUuid } from "./media-service.js";
import { contentStatusRegistry, contentTypeRegistry } from "./registries.js";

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

export interface ContentTermSummary {
  id: string;
  taxonomy: string;
  slug: string;
  name: string;
  isPrimary: boolean;
}

export interface ContentMediaInput {
  mediaId: string;
  role?: string;
  position?: number;
}

export interface ContentMediaSummary {
  id: string;
  path: string;
  mimeType: string;
  width: number | null;
  height: number | null;
  alt: string;
  role: string;
  position: number;
}

export interface ContentRecord {
  id: string;
  type: string;
  slug: string;
  title: string;
  excerpt: string;
  body: string;
  bodyText: string;
  status: string;
  authorId: string | null;
  coverMediaId: string | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  terms: ContentTermSummary[];
  media: ContentMediaSummary[];
}

export interface ListContentsQuery {
  type?: string;
  status?: string;
  termId?: string;
  q?: string;
}

export interface CreateContentInput {
  type?: string;
  title?: string;
  slug?: string;
  excerpt?: string | null;
  bodyText?: string;
  bodyFormat?: "markdown" | "text" | "html";
  status?: string;
  coverMediaId?: string | null;
  terms?: ContentTermInput[];
  media?: ContentMediaInput[];
}

export interface UpdateContentInput {
  type?: string;
  title?: string;
  slug?: string;
  excerpt?: string | null;
  bodyText?: string;
  bodyFormat?: "markdown" | "text" | "html";
  status?: string;
  coverMediaId?: string | null;
  terms?: ContentTermInput[];
  media?: ContentMediaInput[];
}

export interface ContentServiceDeps {
  db: NewsdifyDatabase;
  applyFilters?: <T>(hook: string, value: T) => Promise<T>;
  emitEvent?: (hook: string, payload: unknown) => Promise<void>;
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

function serializeContent(
  row: typeof contents.$inferSelect,
  linkedTerms: ContentTermSummary[] = [],
  linkedMedia: ContentMediaSummary[] = []
): ContentRecord {
  return {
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
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    terms: linkedTerms,
    media: linkedMedia
  };
}

export class ContentService {
  private readonly db: NewsdifyDatabase;
  private readonly applyFilters?: <T>(hook: string, value: T) => Promise<T>;
  private readonly emitEvent?: (hook: string, payload: unknown) => Promise<void>;

  constructor(deps: ContentServiceDeps) {
    this.db = deps.db;
    this.applyFilters = deps.applyFilters;
    this.emitEvent = deps.emitEvent;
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
    const filtered = await this.applyFilters(ADMIN_HOOKS.contentBodyHtml.name, payload);
    return sanitizeHtml(filtered.html);
  }

  private async loadLinkedTermsMap(
    executor: DbExecutor,
    contentIds: string[]
  ): Promise<Map<string, ContentTermSummary[]>> {
    const map = new Map<string, ContentTermSummary[]>();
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
  ): Promise<Map<string, ContentMediaSummary[]>> {
    const map = new Map<string, ContentMediaSummary[]>();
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
    if (!isValidUuid(mediaId)) {
      throw new ContentServiceError(400, "INVALID_MEDIA_ID", "Invalid media ID format");
    }
    const rows = await executor.select({ id: media.id }).from(media).where(eq(media.id, mediaId)).limit(1);
    if (rows.length === 0) {
      throw new ContentServiceError(400, "MEDIA_NOT_FOUND", `Media not found: ${mediaId}`);
    }
  }

  private async replaceContentTermsTx(
    tx: DbTransaction,
    contentId: string,
    termInputs: ContentTermInput[]
  ): Promise<void> {
    const deduped = new Map<string, boolean>();
    for (const item of termInputs) {
      if (!item || typeof item.termId !== "string" || !isValidUuid(item.termId)) {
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
      if (!item || typeof item.mediaId !== "string" || !isValidUuid(item.mediaId)) {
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

  async listContents(query: ListContentsQuery = {}): Promise<ContentRecord[]> {
    const conditions: SQL[] = [];

    if (query.type) {
      conditions.push(eq(contents.type, query.type));
    }
    if (query.status) {
      conditions.push(eq(contents.status, query.status));
    }
    if (query.termId) {
      if (!isValidUuid(query.termId)) {
        throw new ContentServiceError(400, "INVALID_TERM_ID", "Invalid termId format");
      }
      const termContentRows = await this.db
        .select({ contentId: content_terms.contentId })
        .from(content_terms)
        .where(eq(content_terms.termId, query.termId));
      const ids = termContentRows.map((r) => r.contentId);
      if (ids.length === 0) {
        return [];
      }
      conditions.push(inArray(contents.id, ids));
    }
    if (query.q && query.q.trim()) {
      const search = query.q.trim();
      conditions.push(sql`${contents.searchVector} @@ plainto_tsquery('simple', ${search})`);
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const rows = await this.db
      .select()
      .from(contents)
      .where(whereClause)
      .orderBy(desc(contents.updatedAt));

    const ids = rows.map((r) => r.id);
    const [termsMap, mediaMap] = await Promise.all([
      this.loadLinkedTermsMap(this.db, ids),
      this.loadLinkedMediaMap(this.db, ids)
    ]);

    return rows.map((row) =>
      serializeContent(row, termsMap.get(row.id) ?? [], mediaMap.get(row.id) ?? [])
    );
  }

  async getContentRowById(id: string): Promise<typeof contents.$inferSelect> {
    if (!isValidUuid(id)) {
      throw new ContentServiceError(400, "INVALID_CONTENT_ID", "Invalid content ID format");
    }
    const rows = await this.db.select().from(contents).where(eq(contents.id, id)).limit(1);
    if (rows.length === 0) {
      throw new ContentServiceError(404, "CONTENT_NOT_FOUND", "Content not found");
    }
    return rows[0];
  }

  async getContentById(id: string): Promise<ContentRecord> {
    const row = await this.getContentRowById(id);
    const [termsMap, mediaMap] = await Promise.all([
      this.loadLinkedTermsMap(this.db, [row.id]),
      this.loadLinkedMediaMap(this.db, [row.id])
    ]);
    return serializeContent(row, termsMap.get(row.id) ?? [], mediaMap.get(row.id) ?? []);
  }

  async createContent(input: CreateContentInput, actorId: string): Promise<ContentRecord> {
    const type = typeof input.type === "string" ? input.type.trim() : "";
    if (!type || !contentTypeRegistry.has(type)) {
      throw new ContentServiceError(400, "INVALID_CONTENT_TYPE", `Unsupported content type: ${type || "(empty)"}`);
    }

    const status = typeof input.status === "string" && input.status.trim() ? input.status.trim() : "draft";
    if (!contentStatusRegistry.has(status)) {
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
      payload = await this.applyFilters(ADMIN_HOOKS.contentBeforeCreate.name, payload);
    }

    const now = new Date();
    const id = randomUUID();
    const publishedAt = payload.status === "published" ? now : null;

    let createdRecord: ContentRecord;
    try {
      createdRecord = await this.db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(contents)
          .values({
            id,
            type: payload.type,
            slug: payload.slug,
            title: payload.title,
            excerpt: payload.excerpt ?? "",
            body: sanitizeHtml(payload.body),
            bodyText: payload.bodyText,
            status: payload.status,
            authorId: actorId,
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
      await this.emitEvent(ADMIN_HOOKS.contentCreated.name, eventPayload);
    }

    return createdRecord;
  }

  async updateContent(
    id: string,
    input: UpdateContentInput,
    actorId: string
  ): Promise<ContentRecord> {
    const existing = await this.getContentRowById(id);

    const nextType = input.type !== undefined ? input.type.trim() : existing.type;
    if (!nextType || !contentTypeRegistry.has(nextType)) {
      throw new ContentServiceError(400, "INVALID_CONTENT_TYPE", `Unsupported content type: ${nextType}`);
    }

    const nextStatus = input.status !== undefined ? input.status.trim() : existing.status;
    if (!nextStatus || !contentStatusRegistry.has(nextStatus)) {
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
      patchPayload = await this.applyFilters(ADMIN_HOOKS.contentBeforeUpdate.name, patchPayload);
    }

    const now = new Date();
    const resolvedStatus = patchPayload.status ?? nextStatus;
    const publishedAt =
      resolvedStatus === "published" && existing.publishedAt === null
        ? now
        : existing.publishedAt;

    let updatedRecord: ContentRecord;
    try {
      updatedRecord = await this.db.transaction(async (tx) => {
        const [updated] = await tx
          .update(contents)
          .set({
            type: patchPayload.type ?? nextType,
            slug: patchPayload.slug ?? nextSlug,
            title: patchPayload.title ?? nextTitle,
            excerpt: patchPayload.excerpt ?? nextExcerpt,
            body: sanitizeHtml(patchPayload.body ?? nextBody),
            bodyText: patchPayload.bodyText ?? nextBodyText,
            status: resolvedStatus,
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
      await this.emitEvent(ADMIN_HOOKS.contentUpdated.name, eventPayload);
    }

    return updatedRecord;
  }

  async replaceTerms(
    id: string,
    termInputs: ContentTermInput[],
    actorId: string
  ): Promise<ContentRecord> {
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
      await this.emitEvent(ADMIN_HOOKS.contentUpdated.name, eventPayload);
    }

    return updatedRecord;
  }

  async replaceMedia(
    id: string,
    mediaInputs: ContentMediaInput[],
    actorId: string
  ): Promise<ContentRecord> {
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
      await this.emitEvent(ADMIN_HOOKS.contentUpdated.name, eventPayload);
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
      await this.emitEvent(ADMIN_HOOKS.contentDeleted.name, eventPayload);
    }
  }
}
