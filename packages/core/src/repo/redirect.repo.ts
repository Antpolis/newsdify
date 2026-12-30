import { Inject, Service } from "@tsed/di";
import { asc, count, eq, ilike, or } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { NEWSDIFY_DB, type NewsdifyDatabase } from "../db/client.ts";
import { redirects } from "../db/schema/redirects.ts";
import { BaseRepository } from "./base.repo.ts";

export type RedirectRecord = typeof redirects.$inferSelect;
export type CreateRedirectInput = Omit<RedirectRecord, "id" | "createdAt"> & {
  id?: string;
  createdAt?: Date;
};

function normalizeRedirectPath(rawPath: string): string {
  const withLeadingSlash = rawPath.startsWith("/") ? rawPath : `/${rawPath}`;
  if (withLeadingSlash.length > 1 && withLeadingSlash.endsWith("/")) {
    return withLeadingSlash.slice(0, -1);
  }
  return withLeadingSlash;
}

@Service()
export class RedirectRepository extends BaseRepository<RedirectRecord> {
  constructor(@Inject(NEWSDIFY_DB) private readonly db: NewsdifyDatabase) {
    super();
  }

  override async create(input: Partial<RedirectRecord>): Promise<RedirectRecord> {
    if (!input.fromPath || !input.toPath || input.statusCode === undefined) {
      throw new Error("RedirectRepository.create requires fromPath, toPath, and statusCode");
    }

    const row: typeof redirects.$inferInsert = {
      id: input.id ?? uuidv7(),
      fromPath: normalizeRedirectPath(input.fromPath),
      toPath: input.toPath,
      statusCode: input.statusCode,
      createdAt: input.createdAt ?? new Date()
    };

    const [created] = await this.db.insert(redirects).values(row).returning();
    return created;
  }

  override async getById(id: string): Promise<RedirectRecord | null> {
    const [row] = await this.db
      .select()
      .from(redirects)
      .where(eq(redirects.id, id))
      .limit(1);
    return row ?? null;
  }

  override async updateById(
    id: string,
    input: Partial<RedirectRecord>
  ): Promise<RedirectRecord | null> {
    const patch: Partial<typeof redirects.$inferInsert> = {};
    if (input.fromPath !== undefined) {
      patch.fromPath = normalizeRedirectPath(input.fromPath);
    }
    if (input.toPath !== undefined) {
      patch.toPath = input.toPath;
    }
    if (input.statusCode !== undefined) {
      patch.statusCode = input.statusCode;
    }

    const [updated] = await this.db
      .update(redirects)
      .set(patch)
      .where(eq(redirects.id, id))
      .returning();
    return updated ?? null;
  }

  override async deleteById(id: string): Promise<boolean> {
    const deleted = await this.db
      .delete(redirects)
      .where(eq(redirects.id, id))
      .returning({ id: redirects.id });
    return deleted.length > 0;
  }

  async findByFromPath(fromPath: string): Promise<RedirectRecord | null> {
    const normalized = normalizeRedirectPath(fromPath);
    const [row] = await this.db
      .select()
      .from(redirects)
      .where(eq(redirects.fromPath, normalized))
      .limit(1);
    return row ?? null;
  }

  async list(options?: { search?: string; page?: number; perPage?: number }): Promise<{
    items: RedirectRecord[];
    pagination: { page: number; perPage: number; total: number; totalPages: number };
  }> {
    const page = Math.max(1, Math.floor(options?.page ?? 1));
    const perPage = Math.min(100, Math.max(1, Math.floor(options?.perPage ?? 25)));
    const search = options?.search?.trim();

    const whereClause = search
      ? or(ilike(redirects.fromPath, `%${search}%`), ilike(redirects.toPath, `%${search}%`))
      : undefined;

    const [{ value: totalRaw }] = await this.db
      .select({ value: count() })
      .from(redirects)
      .where(whereClause);
    const total = Number(totalRaw ?? 0);

    const items = await this.db
      .select()
      .from(redirects)
      .where(whereClause)
      .orderBy(asc(redirects.fromPath))
      .limit(perPage)
      .offset((page - 1) * perPage);

    return {
      items,
      pagination: {
        page,
        perPage,
        total,
        totalPages: Math.max(1, Math.ceil(total / perPage))
      }
    };
  }

  async listAll(): Promise<RedirectRecord[]> {
    return this.db.select().from(redirects).orderBy(asc(redirects.fromPath));
  }
}
