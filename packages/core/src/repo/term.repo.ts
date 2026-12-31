import { randomUUID } from "node:crypto";
import { and, count, desc, eq, ilike, or } from "drizzle-orm";
import { validate as isUuid } from "uuid";
import { Inject, Service } from "@tsed/di";
import { NEWSDIFY_DB, type NewsdifyDatabase } from "../db/client.ts";
import {
  buildPaginationMeta,
  parsePaginationQuery,
  type PaginatedResult
} from "../ulti/pagination.ulti.ts";
import { TermEventHook } from "../hooks/event/term-event.hook.ts";
import { TermFilterHook } from "../hooks/filter/term-filter.hook.ts";
import { BaseRepository } from "./base.repo.ts";
import { media, terms } from "../db/schema/index.ts";
import { slugify } from "../admin/content-format.js";
import {
  TERM_BEFORE_SAVE_FILTER,
  TERM_CREATED_EVENT,
  TERM_DELETED_EVENT,
  TERM_TAXONOMIES_FILTER,
  TERM_UPDATED_EVENT,
  type MetadataOption,
  type TermSavePayload
} from "../hooks/index.js";
import { DEFAULT_TERM_TAXONOMIES } from "../hooks/filter/term-filter.hook.ts";

export class TermServiceError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "TermServiceError";
    this.status = status;
    this.code = code;
  }
}

import type { TermDto } from "../dto/term.dto.ts";
export type { TermDto };

export interface ListTermsQuery {
  taxonomy?: string;
  locale?: string;
  translationGroupId?: string;
  q?: string;
  page?: number | string;
  perPage?: number | string;
}

export interface CreateTermInput {
  taxonomy: string;
  locale?: string;
  translationGroupId?: string | null;
  name: string;
  slug?: string;
  description?: string | null;
  parentId?: string | null;
  coverMediaId?: string | null;
}

export interface UpdateTermInput {
  locale?: string;
  translationGroupId?: string | null;
  name?: string;
  slug?: string;
  description?: string | null;
  parentId?: string | null;
  coverMediaId?: string | null;
}

export interface TermServiceDeps {
  db: NewsdifyDatabase;
  applyFilters?: <T>(hook: string, value: T) => Promise<T>;
  emitEvent?: (hook: string, payload: unknown) => Promise<void>;
}

function getPgErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object") {
    return undefined;
  }
  const direct = (error as { code?: unknown }).code;
  if (typeof direct === "string") {
    return direct;
  }
  const cause = (error as { cause?: unknown }).cause;
  if (cause && typeof cause === "object") {
    const causeCode = (cause as { code?: unknown }).code;
    if (typeof causeCode === "string") {
      return causeCode;
    }
  }
  return undefined;
}

@Service()
export class TermService extends BaseRepository<TermDto> {
  private readonly db: NewsdifyDatabase;
  private applyFilters?: <T>(hook: string, value: T) => Promise<T>;
  private emitEvent?: (hook: string, payload: unknown) => Promise<void>;

  constructor(
    @Inject(NEWSDIFY_DB) db: NewsdifyDatabase,
    @Inject(TermEventHook) private readonly termEventHook?: TermEventHook,
    @Inject(TermFilterHook) private readonly termFilterHook?: TermFilterHook
  ) {
    super();
    this.db = db;
  }

  public setHooks(deps?: Pick<TermServiceDeps, "applyFilters" | "emitEvent">): this {
    this.applyFilters = deps?.applyFilters;
    this.emitEvent = deps?.emitEvent;
    return this;
  }

  private async getValidTaxonomies(): Promise<MetadataOption[]> {
    if (this.applyFilters) {
      return this.applyFilters<MetadataOption[]>(
        TERM_TAXONOMIES_FILTER,
        [...DEFAULT_TERM_TAXONOMIES]
      );
    }
    return this.termFilterHook
      ? this.termFilterHook.getTaxonomies()
      : [...DEFAULT_TERM_TAXONOMIES];
  }

  override getById(id: string): Promise<TermDto | null> {
    return this.getTermById(id);
  }

  private async runBeforeSaveFilter(payload: TermSavePayload): Promise<TermSavePayload> {
    if (!this.applyFilters) {
      return payload;
    }
    return this.applyFilters(TERM_BEFORE_SAVE_FILTER, payload);
  }

  private async fireEvent(hookName: string, payload: unknown): Promise<void> {
    if (!this.emitEvent) {
      return;
    }
    await this.emitEvent(hookName, payload);
  }

  private async assertParentExistsAndNoCycle(
    termId: string | null,
    candidateParentId: string
  ): Promise<void> {
    if (!isUuid(candidateParentId)) {
      throw new TermServiceError(400, "INVALID_PARENT", "parentId must be a valid UUID");
    }

    if (termId && candidateParentId === termId) {
      throw new TermServiceError(409, "TERM_CYCLE", "A term cannot be its own parent");
    }

    const visited = new Set<string>();
    let currentId: string | null = candidateParentId;

    while (currentId) {
      if (termId && currentId === termId) {
        throw new TermServiceError(409, "TERM_CYCLE", "Parent assignment would create a hierarchy cycle");
      }
      if (visited.has(currentId)) {
        throw new TermServiceError(409, "TERM_CYCLE", "Existing term hierarchy contains a cycle");
      }
      visited.add(currentId);

      const [parentRow] = await this.db
        .select({ id: terms.id, parentId: terms.parentId })
        .from(terms)
        .where(eq(terms.id, currentId))
        .limit(1);

      if (!parentRow) {
        if (currentId === candidateParentId) {
          throw new TermServiceError(400, "INVALID_PARENT", "Referenced parent term does not exist");
        }
        break;
      }

      currentId = parentRow.parentId;
    }
  }

  private async assertCoverMediaExists(coverMediaId: string): Promise<void> {
    if (!isUuid(coverMediaId)) {
      throw new TermServiceError(400, "INVALID_COVER_MEDIA", "coverMediaId must be a valid UUID");
    }

    const [mediaRow] = await this.db
      .select({ id: media.id })
      .from(media)
      .where(eq(media.id, coverMediaId))
      .limit(1);

    if (!mediaRow) {
      throw new TermServiceError(400, "INVALID_COVER_MEDIA", "Referenced cover media does not exist");
    }
  }

  async listTerms(query: ListTermsQuery = {}): Promise<PaginatedResult<TermDto>> {
    const { page, perPage, offset } = parsePaginationQuery(query);
    const conditions = [];

    if (query.taxonomy) {
      const validTaxonomies = await this.getValidTaxonomies();
      if (!validTaxonomies.some((t) => t.name === query.taxonomy)) {
        throw new TermServiceError(400, "INVALID_TAXONOMY", `Unknown taxonomy: ${query.taxonomy}`);
      }
      conditions.push(eq(terms.taxonomy, query.taxonomy));
    }
    if (query.locale) {
      conditions.push(eq(terms.locale, query.locale));
    }
    if (query.translationGroupId) {
      conditions.push(eq(terms.translationGroupId, query.translationGroupId));
    }

    const search = query.q?.trim();
    if (search) {
      const pattern = `%${search}%`;
      conditions.push(or(ilike(terms.name, pattern), ilike(terms.slug, pattern)));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const [{ value: totalRaw }] = await this.db
      .select({ value: count() })
      .from(terms)
      .where(whereClause);
    const total = Number(totalRaw ?? 0);

    const items = await this.db
      .select()
      .from(terms)
      .where(whereClause)
      .orderBy(desc(terms.updatedAt), desc(terms.id))
      .limit(perPage)
      .offset(offset);

    return {
      items,
      pagination: buildPaginationMeta(page, perPage, total)
    };
  }

  async findByTranslationGroupId(groupId: string): Promise<TermDto[]> {
    const result = await this.listTerms({ translationGroupId: groupId, perPage: 100 });
    return result.items;
  }

  async getTermById(id: string): Promise<TermDto> {
    if (!isUuid(id)) {
      throw new TermServiceError(400, "INVALID_ID", "Term id must be a valid UUID");
    }

    const [row] = await this.db
      .select()
      .from(terms)
      .where(eq(terms.id, id))
      .limit(1);

    if (!row) {
      throw new TermServiceError(404, "NOT_FOUND", "Term not found");
    }

    return row;
  }

  async createTerm(input: CreateTermInput, actorId: string): Promise<TermDto> {
    const taxonomy = input.taxonomy?.trim();
    const validTaxonomies = await this.getValidTaxonomies();
    if (!taxonomy || !validTaxonomies.some((t) => t.name === taxonomy)) {
      throw new TermServiceError(400, "INVALID_TAXONOMY", `Unknown taxonomy: ${input.taxonomy}`);
    }

    const name = input.name?.trim();
    if (!name) {
      throw new TermServiceError(400, "INVALID_NAME", "Term name is required");
    }

    const slug = slugify(input.slug?.trim() || name);
    if (!slug) {
      throw new TermServiceError(400, "INVALID_SLUG", "Term slug is required");
    }

    const parentId = input.parentId ?? null;
    if (parentId !== null) {
      await this.assertParentExistsAndNoCycle(null, parentId);
    }

    const coverMediaId = input.coverMediaId ?? null;
    if (coverMediaId !== null) {
      await this.assertCoverMediaExists(coverMediaId);
    }

    const filtered = await this.runBeforeSaveFilter({
      taxonomy,
      name,
      slug,
      description: input.description ?? "",
      parentId,
      coverMediaId
    });

    const locale = input.locale?.trim() || "en-US";
    const translationGroupId = input.translationGroupId?.trim() || null;

    const now = new Date();
    const record: TermDto = {
      id: randomUUID(),
      taxonomy: filtered.taxonomy,
      locale,
      translationGroupId,
      slug: filtered.slug,
      name: filtered.name,
      description: filtered.description ?? "",
      parentId: filtered.parentId ?? null,
      coverMediaId: filtered.coverMediaId ?? null,
      createdAt: now,
      updatedAt: now
    };

    try {
      const [inserted] = await this.db.insert(terms).values(record).returning();
      await this.fireEvent(TERM_CREATED_EVENT, {
        term: inserted as unknown as Record<string, unknown>,
        actorId
      });
      return inserted;
    } catch (error) {
      const code = getPgErrorCode(error);
      if (code === "23505") {
        throw new TermServiceError(
          409,
          "DUPLICATE_SLUG",
          `A term with slug "${record.slug}" already exists in taxonomy "${record.taxonomy}"`
        );
      }
      if (code === "23503") {
        throw new TermServiceError(400, "INVALID_REFERENCE", "Referenced parent term or cover media does not exist");
      }
      throw error;
    }
  }

  async updateTerm(id: string, input: UpdateTermInput, actorId: string): Promise<TermDto> {
    const existing = await this.getTermById(id);

    const nextName = input.name !== undefined ? input.name.trim() : existing.name;
    if (!nextName) {
      throw new TermServiceError(400, "INVALID_NAME", "Term name cannot be empty");
    }

    const nextSlug =
      input.slug !== undefined ? slugify(input.slug.trim()) : existing.slug;
    if (!nextSlug) {
      throw new TermServiceError(400, "INVALID_SLUG", "Term slug cannot be empty");
    }

    const nextParentId =
      input.parentId !== undefined ? input.parentId : existing.parentId;
    if (nextParentId !== null) {
      await this.assertParentExistsAndNoCycle(existing.id, nextParentId);
    }

    const nextCoverMediaId =
      input.coverMediaId !== undefined ? input.coverMediaId : existing.coverMediaId;
    if (nextCoverMediaId !== null) {
      await this.assertCoverMediaExists(nextCoverMediaId);
    }

    const filtered = await this.runBeforeSaveFilter({
      taxonomy: existing.taxonomy,
      name: nextName,
      slug: nextSlug,
      description: input.description !== undefined ? (input.description ?? "") : existing.description,
      parentId: nextParentId,
      coverMediaId: nextCoverMediaId
    });

    const nextLocale = input.locale !== undefined && input.locale.trim() ? input.locale.trim() : existing.locale;
    const nextTranslationGroupId =
      input.translationGroupId !== undefined
        ? input.translationGroupId?.trim() || null
        : existing.translationGroupId;

    try {
      const [updated] = await this.db
        .update(terms)
        .set({
          locale: nextLocale,
          translationGroupId: nextTranslationGroupId,
          name: filtered.name,
          slug: filtered.slug,
          description: filtered.description ?? "",
          parentId: filtered.parentId ?? null,
          coverMediaId: filtered.coverMediaId ?? null,
          updatedAt: new Date()
        })
        .where(eq(terms.id, existing.id))
        .returning();

      await this.fireEvent(TERM_UPDATED_EVENT, {
        term: updated as unknown as Record<string, unknown>,
        actorId
      });
      return updated;
    } catch (error) {
      const code = getPgErrorCode(error);
      if (code === "23505") {
        throw new TermServiceError(
          409,
          "DUPLICATE_SLUG",
          `A term with slug "${filtered.slug}" already exists in taxonomy "${existing.taxonomy}"`
        );
      }
      if (code === "23503") {
        throw new TermServiceError(400, "INVALID_REFERENCE", "Referenced parent term or cover media does not exist");
      }
      throw error;
    }
  }

  async deleteTerm(id: string, actorId: string): Promise<void> {
    const existing = await this.getTermById(id);

    await this.db.delete(terms).where(eq(terms.id, existing.id));
    await this.fireEvent(TERM_DELETED_EVENT, {
      termId: existing.id,
      taxonomy: existing.taxonomy,
      actorId
    });
  }
}
