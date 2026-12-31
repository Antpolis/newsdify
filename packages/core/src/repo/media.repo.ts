import { randomUUID } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { and, count, desc, eq, ilike, inArray, or } from "drizzle-orm";
import { validate as isUuid } from "uuid";
import { Inject, Service } from "@tsed/di";
import { NEWSDIFY_DB, type NewsdifyDatabase } from "../db/client.ts";
import { ConfigService } from "../service/config.service.ts";
import {
  buildPaginationMeta,
  parsePaginationQuery,
  type PaginatedResult
} from "../ulti/pagination.ulti.ts";
import { BaseRepository } from "./base.repo.ts";
import { content_media, media, media_terms, terms } from "../db/schema/index.ts";
import {
  MEDIA_BEFORE_UPLOAD_FILTER,
  MediaEventHook,
  MediaFilterHook,
  type MediaBeforeUploadPayload
} from "../hooks/index.ts";
import {
  validateMediaFile,
  type AllowedMediaMimeType,
  type ImageDimensions
} from "../ulti/media.ulti.ts";

export const MAX_MEDIA_UPLOAD_BYTES = 50 * 1024 * 1024;

export class MediaError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly details?: Record<string, unknown>;

  constructor(
    status: number,
    message: string,
    code?: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "MediaError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface ValidatedUpload {
  mimeType: AllowedMediaMimeType;
  extension: string;
  dimensions: ImageDimensions;
}

import type { MediaDto, MediaTermSummaryDto } from "../dto/media.dto.ts";
export type { MediaDto, MediaTermSummaryDto };

export interface MediaServiceDeps {
  db: NewsdifyDatabase;
  uploadsDir: string;
  emitEvent?: <T = unknown>(event: string, payload: T) => Promise<void>;
  applyFilters?: <T = unknown>(hook: string, initialValue: T) => Promise<T>;
}

export function generateUploadRelativePath(extension: string, now = new Date()): string {
  const year = String(now.getUTCFullYear());
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  const safeExt = extension.replace(/[^a-z0-9]/gi, "").toLowerCase();
  return `${year}/${month}/${randomUUID()}.${safeExt}`;
}

export function resolveSafeUploadPath(uploadsDir: string, relativePath: string): string {
  if (!relativePath || path.isAbsolute(relativePath) || relativePath.includes("\0")) {
    throw new MediaError(400, "Invalid upload path", "INVALID_PATH");
  }
  const baseDir = path.resolve(uploadsDir);
  const resolved = path.resolve(baseDir, relativePath);
  const relativeCheck = path.relative(baseDir, resolved);
  if (
    !relativeCheck ||
    relativeCheck.startsWith("..") ||
    path.isAbsolute(relativeCheck)
  ) {
    throw new MediaError(400, "Invalid upload path", "INVALID_PATH");
  }
  return resolved;
}

export function validateUploadInput(buffer: Buffer, declaredMimeType: string): ValidatedUpload {
  if (!buffer || buffer.length === 0) {
    throw new MediaError(400, "Uploaded file is empty", "EMPTY_FILE");
  }
  if (buffer.length > MAX_MEDIA_UPLOAD_BYTES) {
    throw new MediaError(
      413,
      `Uploaded file exceeds maximum size of ${MAX_MEDIA_UPLOAD_BYTES} bytes`,
      "PAYLOAD_TOO_LARGE"
    );
  }
  const check = validateMediaFile(buffer, declaredMimeType);
  if (!check.ok || !check.mimeType || !check.extension || !check.dimensions) {
    throw new MediaError(
      415,
      check.error ?? "Unsupported media type",
      "UNSUPPORTED_MEDIA_TYPE"
    );
  }
  return {
    mimeType: check.mimeType,
    extension: check.extension,
    dimensions: check.dimensions
  };
}

function getPgErrorCode(err: unknown): string | undefined {
  if (!err || typeof err !== "object") return undefined;
  const direct = (err as { code?: unknown }).code;
  if (typeof direct === "string") return direct;
  const cause = (err as { cause?: unknown }).cause;
  if (cause && typeof cause === "object") {
    const causeCode = (cause as { code?: unknown }).code;
    if (typeof causeCode === "string") return causeCode;
  }
  return undefined;
}

function toMediaDto(
  row: typeof media.$inferSelect,
  termIds: string[],
  termSummaries?: MediaTermSummaryDto[]
): MediaDto {
  return {
    id: row.id,
    path: row.path,
    url: `/uploads/${row.path}`,
    mimeType: row.mimeType,
    sizeBytes: Number(row.sizeBytes),
    width: row.width,
    height: row.height,
    alt: row.alt,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    termIds,
    ...(termSummaries ? { terms: termSummaries } : {})
  };
}

@Service()
export class MediaRepository extends BaseRepository<MediaDto> {
  constructor(
    @Inject(NEWSDIFY_DB) private readonly db: NewsdifyDatabase,
    @Inject(ConfigService) private readonly configService: ConfigService,
    @Inject(MediaEventHook) private readonly mediaEventHook?: MediaEventHook,
    @Inject(MediaFilterHook) private readonly mediaFilterHook?: MediaFilterHook
  ) {
    super();
  }

  override getById(id: string): Promise<MediaDto | null> {
    return this.getMediaById(id);
  }

  override updateById(id: string, input: Partial<MediaDto>): Promise<MediaDto | null> {
    return this.updateMediaAlt(id, input.alt ?? "");
  }

  override async deleteById(id: string): Promise<boolean> {
    const result = await this.deleteMedia(id, "system");
    return result.deleted;
  }

  private applyFilters?: <T = unknown>(hook: string, initialValue: T) => Promise<T>;
  private uploadsDirOverride?: string;

  configure(options: {
    uploadsDir?: string;
    applyFilters?: <T = unknown>(hook: string, initialValue: T) => Promise<T>;
  }): this {
    this.uploadsDirOverride = options.uploadsDir;
    this.applyFilters = options.applyFilters;
    return this;
  }

  private generateUploadRelativePath(extension: string, now = new Date()): string {
    return generateUploadRelativePath(extension, now);
  }

  private async getUploadsDir(): Promise<string> {
    if (this.uploadsDirOverride !== undefined) {
      return this.uploadsDirOverride;
    }
    return (await this.configService.get<string>("NEWSDIFY", "UPLOADS_DIR")) ?? "";
  }

  async listMedia(
    filters: { termId?: string; q?: string; page?: number | string; perPage?: number | string } = {}
  ): Promise<PaginatedResult<MediaDto>> {
    const db = this.db;
    const { page, perPage, offset } = parsePaginationQuery(filters);
    let allowedIds: string[] | null = null;
    if (filters.termId) {
      if (!isUuid(filters.termId)) {
        throw new MediaError(400, "Invalid termId", "INVALID_UUID");
      }
      const links = await db
        .select({ mediaId: media_terms.mediaId })
        .from(media_terms)
        .where(eq(media_terms.termId, filters.termId));
      allowedIds = links.map((l) => l.mediaId);
      if (allowedIds.length === 0) {
        return { items: [], pagination: buildPaginationMeta(page, perPage, 0) };
      }
    }

    const conditions = [];
    if (allowedIds) {
      conditions.push(inArray(media.id, allowedIds));
    }
    if (filters.q && filters.q.trim().length > 0) {
      const pattern = `%${filters.q.trim()}%`;
      conditions.push(or(ilike(media.alt, pattern), ilike(media.path, pattern)));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const [{ value: totalRaw }] = await db
      .select({ value: count() })
      .from(media)
      .where(whereClause);
    const total = Number(totalRaw ?? 0);

    const rows = await db
      .select()
      .from(media)
      .where(whereClause)
      .orderBy(desc(media.updatedAt), desc(media.id))
      .limit(perPage)
      .offset(offset);

    if (rows.length === 0) {
      return { items: [], pagination: buildPaginationMeta(page, perPage, total) };
    }

    const rowIds = rows.map((r) => r.id);
    const allLinks = await db
      .select({
        mediaId: media_terms.mediaId,
        id: terms.id,
        taxonomy: terms.taxonomy,
        slug: terms.slug,
        name: terms.name
      })
      .from(media_terms)
      .innerJoin(terms, eq(media_terms.termId, terms.id))
      .where(inArray(media_terms.mediaId, rowIds));

    const termIdsByMedia = new Map<string, string[]>();
    const termsByMedia = new Map<string, MediaTermSummaryDto[]>();
    for (const link of allLinks) {
      const existingIds = termIdsByMedia.get(link.mediaId) ?? [];
      existingIds.push(link.id);
      termIdsByMedia.set(link.mediaId, existingIds);

      const existingTerms = termsByMedia.get(link.mediaId) ?? [];
      existingTerms.push({
        id: link.id,
        taxonomy: link.taxonomy,
        slug: link.slug,
        name: link.name
      });
      termsByMedia.set(link.mediaId, existingTerms);
    }

    return {
      items: rows.map((row) =>
        toMediaDto(row, termIdsByMedia.get(row.id) ?? [], termsByMedia.get(row.id) ?? [])
      ),
      pagination: buildPaginationMeta(page, perPage, total)
    };
  }

  async getMediaById(id: string): Promise<MediaDto> {
    const db = this.db;
    if (!isUuid(id)) {
      throw new MediaError(400, "Invalid media id", "INVALID_UUID");
    }
    const [row] = await db.select().from(media).where(eq(media.id, id)).limit(1);
    if (!row) {
      throw new MediaError(404, "Media not found", "NOT_FOUND");
    }

    const linkedTerms = await db
      .select({
        id: terms.id,
        taxonomy: terms.taxonomy,
        slug: terms.slug,
        name: terms.name
      })
      .from(media_terms)
      .innerJoin(terms, eq(media_terms.termId, terms.id))
      .where(eq(media_terms.mediaId, id));

    return toMediaDto(
      row,
      linkedTerms.map((t) => t.id),
      linkedTerms
    );
  }

  async uploadMedia(input: {
    buffer: Buffer;
    declaredMimeType: string;
    alt?: string;
    termIds?: string[];
    actorId: string;
  }): Promise<MediaDto> {
    const db = this.db;
    const uploadsDir = await this.getUploadsDir();
    const validated = validateUploadInput(input.buffer, input.declaredMimeType);
    const initialTermIds = Array.from(new Set(input.termIds ?? []));
    for (const termId of initialTermIds) {
      if (!isUuid(termId)) {
        throw new MediaError(400, `Invalid termId: ${termId}`, "INVALID_UUID");
      }
    }

    let hookPayload: MediaBeforeUploadPayload = {
      alt: input.alt ?? null,
      mimeType: validated.mimeType,
      sizeBytes: input.buffer.length,
      termIds: initialTermIds
    };
    if (this.applyFilters) {
      hookPayload = await this.applyFilters(MEDIA_BEFORE_UPLOAD_FILTER, hookPayload);
    }

    const finalAlt = typeof hookPayload.alt === "string" ? hookPayload.alt : "";
    const finalTermIds = Array.from(new Set(hookPayload.termIds ?? []));
    for (const termId of finalTermIds) {
      if (!isUuid(termId)) {
        throw new MediaError(400, `Invalid termId: ${termId}`, "INVALID_UUID");
      }
    }

    const relativePath = this.generateUploadRelativePath(validated.extension);
    const absolutePath = resolveSafeUploadPath(uploadsDir, relativePath);
    await mkdir(path.dirname(absolutePath), { recursive: true });
    await writeFile(absolutePath, input.buffer);

    const id = randomUUID();
    const createdAt = new Date();
    let inserted: typeof media.$inferSelect;
    try {
      inserted = await db.transaction(async (tx) => {
        const [row] = await tx
          .insert(media)
          .values({
            id,
            path: relativePath,
            mimeType: validated.mimeType,
            sizeBytes: input.buffer.length,
            width: validated.dimensions.width,
            height: validated.dimensions.height,
            alt: finalAlt,
            createdAt,
            updatedAt: createdAt
          })
          .returning();

        if (finalTermIds.length > 0) {
          await tx
            .insert(media_terms)
            .values(finalTermIds.map((termId) => ({ mediaId: id, termId })));
        }
        return row;
      });
    } catch (err) {
      await unlink(absolutePath).catch(() => {});
      throw err;
    }

    const dto = toMediaDto(inserted, finalTermIds);
    await this.mediaEventHook?.afterUpload();

    return dto;
  }

  async updateMediaAlt(id: string, alt: string): Promise<MediaDto> {
    const db = this.db;
    if (!isUuid(id)) {
      throw new MediaError(400, "Invalid media id", "INVALID_UUID");
    }
    const [updated] = await db
      .update(media)
      .set({ alt, updatedAt: new Date() })
      .where(eq(media.id, id))
      .returning();
    if (!updated) {
      throw new MediaError(404, "Media not found", "NOT_FOUND");
    }
    const links = await db
      .select({ termId: media_terms.termId })
      .from(media_terms)
      .where(eq(media_terms.mediaId, id));
    return toMediaDto(
      updated,
      links.map((l) => l.termId)
    );
  }

  async replaceMediaTerms(id: string, termIds: string[]): Promise<MediaDto> {
    const db = this.db;
    if (!isUuid(id)) {
      throw new MediaError(400, "Invalid media id", "INVALID_UUID");
    }
    const uniqueTermIds = Array.from(new Set(termIds));
    for (const termId of uniqueTermIds) {
      if (!isUuid(termId)) {
        throw new MediaError(400, `Invalid termId: ${termId}`, "INVALID_UUID");
      }
    }

    const [existing] = await db.select().from(media).where(eq(media.id, id)).limit(1);
    if (!existing) {
      throw new MediaError(404, "Media not found", "NOT_FOUND");
    }

    const updatedRow = await db.transaction(async (tx) => {
      await tx.delete(media_terms).where(eq(media_terms.mediaId, id));
      if (uniqueTermIds.length > 0) {
        await tx
          .insert(media_terms)
          .values(uniqueTermIds.map((termId) => ({ mediaId: id, termId })));
      }
      const [row] = await tx
        .update(media)
        .set({ updatedAt: new Date() })
        .where(eq(media.id, id))
        .returning();
      return row;
    });

    return toMediaDto(updatedRow, uniqueTermIds);
  }

  async deleteMedia(id: string, actorId: string): Promise<{ deleted: true; id: string }> {
    const db = this.db;
    const uploadsDir = await this.getUploadsDir();
    if (!isUuid(id)) {
      throw new MediaError(400, "Invalid media id", "INVALID_UUID");
    }

    let deletedRow: typeof media.$inferSelect | undefined;
    try {
      const [row] = await db.delete(media).where(eq(media.id, id)).returning();
      deletedRow = row;
    } catch (err) {
      if (getPgErrorCode(err) === "23503") {
        const refs = await db
          .select({ contentId: content_media.contentId })
          .from(content_media)
          .where(eq(content_media.mediaId, id));
        const referencedByContentIds = Array.from(new Set(refs.map((r) => r.contentId)));
        throw new MediaError(
          409,
          "Media is currently referenced by content and cannot be deleted",
          "MEDIA_IN_USE",
          { referencedByContentIds }
        );
      }
      throw err;
    }

    if (!deletedRow) {
      throw new MediaError(404, "Media not found", "NOT_FOUND");
    }

    try {
      const absPath = resolveSafeUploadPath(uploadsDir, deletedRow.path);
      await unlink(absPath).catch((err: NodeJS.ErrnoException) => {
        if (err.code !== "ENOENT") {
          throw err;
        }
      });
    } catch {
      // Physical file cleanup failure must not fail after DB delete succeeded.
    }

    await this.mediaEventHook?.afterDelete();

    return { deleted: true, id: deletedRow.id };
  }
}
