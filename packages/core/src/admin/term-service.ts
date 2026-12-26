import { randomUUID } from "node:crypto";
import { and, asc, eq, ilike, or } from "drizzle-orm";
import type { NewsdifyDatabase } from "../db/client.js";
import { media, terms } from "../db/schema.js";
import { slugify } from "./content-format.js";
import { ADMIN_HOOKS, type TermSavePayload } from "./hooks.js";
import { termTaxonomyRegistry } from "./registries.js";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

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

export interface TermRecord {
  id: string;
  taxonomy: string;
  slug: string;
  name: string;
  description: string;
  parentId: string | null;
  coverMediaId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ListTermsQuery {
  taxonomy?: string;
  q?: string;
}

export interface CreateTermInput {
  taxonomy: string;
  name: string;
  slug?: string;
  description?: string | null;
  parentId?: string | null;
  coverMediaId?: string | null;
}

export interface UpdateTermInput {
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

export class TermService {
  private readonly db: NewsdifyDatabase;
  private readonly applyFilters?: <T>(hook: string, value: T) => Promise<T>;
  private readonly emitEvent?: (hook: string, payload: unknown) => Promise<void>;

  constructor(deps: TermServiceDeps) {
    this.db = deps.db;
    this.applyFilters = deps.applyFilters;
    this.emitEvent = deps.emitEvent;
  }

  private async runBeforeSaveFilter(payload: TermSavePayload): Promise<TermSavePayload> {
    if (!this.applyFilters) {
      return payload;
    }
    return this.applyFilters(ADMIN_HOOKS.termBeforeSave.name, payload);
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
    if (!isValidUuid(candidateParentId)) {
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
    if (!isValidUuid(coverMediaId)) {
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

  async listTerms(query: ListTermsQuery = {}): Promise<TermRecord[]> {
    const conditions = [];

    if (query.taxonomy) {
      if (!termTaxonomyRegistry.has(query.taxonomy)) {
        throw new TermServiceError(400, "INVALID_TAXONOMY", `Unknown taxonomy: ${query.taxonomy}`);
      }
      conditions.push(eq(terms.taxonomy, query.taxonomy));
    }

    const search = query.q?.trim();
    if (search) {
      const pattern = `%${search}%`;
      conditions.push(or(ilike(terms.name, pattern), ilike(terms.slug, pattern)));
    }

    return this.db
      .select()
      .from(terms)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(asc(terms.taxonomy), asc(terms.name));
  }

  async getTermById(id: string): Promise<TermRecord> {
    if (!isValidUuid(id)) {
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

  async createTerm(input: CreateTermInput, actorId: string): Promise<TermRecord> {
    const taxonomy = input.taxonomy?.trim();
    if (!taxonomy || !termTaxonomyRegistry.has(taxonomy)) {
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

    const now = new Date();
    const record: TermRecord = {
      id: randomUUID(),
      taxonomy: filtered.taxonomy,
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
      await this.fireEvent(ADMIN_HOOKS.termCreated.name, {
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

  async updateTerm(id: string, input: UpdateTermInput, actorId: string): Promise<TermRecord> {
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

    try {
      const [updated] = await this.db
        .update(terms)
        .set({
          name: filtered.name,
          slug: filtered.slug,
          description: filtered.description ?? "",
          parentId: filtered.parentId ?? null,
          coverMediaId: filtered.coverMediaId ?? null,
          updatedAt: new Date()
        })
        .where(eq(terms.id, existing.id))
        .returning();

      await this.fireEvent(ADMIN_HOOKS.termUpdated.name, {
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
    await this.fireEvent(ADMIN_HOOKS.termDeleted.name, {
      termId: existing.id,
      taxonomy: existing.taxonomy,
      actorId
    });
  }
}
