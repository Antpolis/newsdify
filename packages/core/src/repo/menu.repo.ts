import { Inject, Service } from "@tsed/di";
import { and, desc, eq, ilike, inArray, or, count } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { NEWSDIFY_DB, type NewsdifyDatabase } from "../db/client.ts";
import { contents } from "../db/schema/contents.ts";
import { MenusSchema } from "../db/schema/menu.schema.ts";
import { terms } from "../db/schema/terms.ts";
import type { MenuDto, MenuItemDto } from "../dto/menu.dto.ts";
import { BaseRepository } from "./base.repo.ts";

export interface MenuContentLookupRow {
  id: string;
  type: string;
  slug: string;
  title: string;
  status: string;
}

export interface MenuTermLookupRow {
  id: string;
  taxonomy: string;
  slug: string;
  name: string;
}

export interface ListMenusOptions {
  q?: string;
  lang?: string;
  page?: number;
  perPage?: number;
}

function toMenuDto(row: typeof MenusSchema.$inferSelect): MenuDto {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    lang: row.lang,
    items: (row.items ?? []) as MenuItemDto[],
    metadata: (row.metadata ?? {}) as Record<string, Record<string, unknown>>,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

@Service()
export class MenuRepository extends BaseRepository<MenuDto, string> {
  constructor(@Inject(NEWSDIFY_DB) private readonly db: NewsdifyDatabase) {
    super();
  }

  override async create(input: Partial<MenuDto>): Promise<MenuDto> {
    if (!input.slug || !input.name) {
      throw new Error("MenuRepository.create requires slug and name");
    }

    const now = new Date();
    const row: typeof MenusSchema.$inferInsert = {
      id: input.id ?? uuidv7(),
      slug: input.slug,
      name: input.name,
      description: input.description ?? "",
      lang: input.lang ?? null,
      items: input.items ?? [],
      metadata: input.metadata ?? {},
      createdAt: input.createdAt ?? now,
      updatedAt: input.updatedAt ?? now
    };

    const [created] = await this.db.insert(MenusSchema).values(row).returning();
    return toMenuDto(created);
  }

  override async getById(id: string): Promise<MenuDto | null> {
    const [row] = await this.db
      .select()
      .from(MenusSchema)
      .where(eq(MenusSchema.id, id))
      .limit(1);
    return row ? toMenuDto(row) : null;
  }

  override async updateById(id: string, input: Partial<MenuDto>): Promise<MenuDto | null> {
    const patch: Partial<typeof MenusSchema.$inferInsert> = {
      updatedAt: input.updatedAt ?? new Date()
    };
    if (input.slug !== undefined) patch.slug = input.slug;
    if (input.name !== undefined) patch.name = input.name;
    if (input.description !== undefined) patch.description = input.description;
    if (input.lang !== undefined) patch.lang = input.lang;
    if (input.items !== undefined) patch.items = input.items;
    if (input.metadata !== undefined) patch.metadata = input.metadata;

    const [updated] = await this.db
      .update(MenusSchema)
      .set(patch)
      .where(eq(MenusSchema.id, id))
      .returning();
    return updated ? toMenuDto(updated) : null;
  }

  override async deleteById(id: string): Promise<boolean> {
    const deleted = await this.db
      .delete(MenusSchema)
      .where(eq(MenusSchema.id, id))
      .returning({ id: MenusSchema.id });
    return deleted.length > 0;
  }

  async findBySlug(slug: string): Promise<MenuDto | null> {
    const [row] = await this.db
      .select()
      .from(MenusSchema)
      .where(eq(MenusSchema.slug, slug))
      .limit(1);
    return row ? toMenuDto(row) : null;
  }

  async list(options?: ListMenusOptions): Promise<{
    items: MenuDto[];
    total: number;
    page: number;
    perPage: number;
  }> {
    const page = Math.max(1, Math.floor(options?.page ?? 1));
    const perPage = Math.min(100, Math.max(1, Math.floor(options?.perPage ?? 25)));
    const q = options?.q?.trim();
    const lang = options?.lang?.trim();

    const conditions = [];
    if (q) {
      conditions.push(or(ilike(MenusSchema.name, `%${q}%`), ilike(MenusSchema.slug, `%${q}%`)));
    }
    if (lang) {
      conditions.push(eq(MenusSchema.lang, lang));
    }
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [{ value: totalRaw }] = await this.db
      .select({ value: count() })
      .from(MenusSchema)
      .where(whereClause);
    const total = Number(totalRaw ?? 0);

    const rows = await this.db
      .select()
      .from(MenusSchema)
      .where(whereClause)
      .orderBy(desc(MenusSchema.updatedAt))
      .limit(perPage)
      .offset((page - 1) * perPage);

    return {
      items: rows.map(toMenuDto),
      total,
      page,
      perPage
    };
  }

  async listAll(): Promise<MenuDto[]> {
    const rows = await this.db
      .select()
      .from(MenusSchema)
      .orderBy(desc(MenusSchema.updatedAt));
    return rows.map(toMenuDto);
  }

  async findContentsByIds(ids: string[]): Promise<MenuContentLookupRow[]> {
    if (ids.length === 0) return [];
    const rows = await this.db
      .select({
        id: contents.id,
        type: contents.type,
        slug: contents.slug,
        title: contents.title,
        status: contents.status
      })
      .from(contents)
      .where(inArray(contents.id, ids));
    return rows;
  }

  async findTermsByIds(ids: string[]): Promise<MenuTermLookupRow[]> {
    if (ids.length === 0) return [];
    const rows = await this.db
      .select({
        id: terms.id,
        taxonomy: terms.taxonomy,
        slug: terms.slug,
        name: terms.name
      })
      .from(terms)
      .where(inArray(terms.id, ids));
    return rows;
  }
}
