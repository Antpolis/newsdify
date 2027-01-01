import { Inject, Service } from "@tsed/di";
import { v7 as uuidv7, validate as validateUuid } from "uuid";
import type {
  AdminMenuDto,
  AdminMenuItemDto,
  MenuDto,
  MenuItemDto,
  MenuItemTarget,
  MenuSummaryDto,
  ResolvedMenuDto,
  ResolvedMenuItemDto
} from "../dto/menu.dto.ts";
import { MenuEventHook } from "../hooks/event/menu-event.hook.ts";
import { MenuFilterHook, type MenuSavePayload } from "../hooks/filter/menu-filter.hook.ts";
import {
  MenuRepository,
  type ListMenusOptions,
  type MenuContentLookupRow,
  type MenuTermLookupRow
} from "../repo/menu.repo.ts";

export const MENU_SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const MENU_CSS_CLASS_REGEX = /^[a-zA-Z0-9_\-\s]*$/;
export const MENU_MAX_DEPTH = 5;
export const MENU_MAX_ITEMS = 200;
export const MENU_MAX_SLUG_LENGTH = 120;
export const MENU_MAX_NAME_LENGTH = 160;
export const MENU_MAX_LABEL_LENGTH = 160;
export const MENU_MAX_CSS_CLASS_LENGTH = 200;

export interface MenuServiceError extends Error {
  statusCode: number;
}

export function createMenuServiceError(message: string, statusCode = 400): MenuServiceError {
  const error = new Error(message) as MenuServiceError;
  error.name = "MenuServiceError";
  error.statusCode = statusCode;
  return error;
}

export interface CreateMenuInput {
  slug: string;
  name: string;
  description?: string;
  lang?: string | null;
  items?: MenuItemDto[];
  metadata?: Record<string, Record<string, unknown>>;
}

export interface UpdateMenuInput {
  slug?: string;
  name?: string;
  description?: string;
  lang?: string | null;
  items?: MenuItemDto[];
  metadata?: Record<string, Record<string, unknown>>;
}

/**
 * Resolve a canonical, unprefixed public URL for a linked Content or Term entity.
 * Locale prefixing is intentionally left to `<NLink>` to avoid double-prefixing.
 */
export function resolveCanonicalEntityUrl(
  kind: "content" | "term",
  typeOrTaxonomy: string,
  slug: string
): string {
  const cleanSlug = slug.replace(/^\/+|\/+$/g, "");
  if (kind === "content") {
    return typeOrTaxonomy === "page" ? `/${cleanSlug}` : `/${typeOrTaxonomy}/${cleanSlug}`;
  }
  return `/${typeOrTaxonomy}/${cleanSlug}`;
}

export function isSafeMenuUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/") || trimmed.startsWith("#")) {
    return true;
  }
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith("http://") ||
    lower.startsWith("https://") ||
    lower.startsWith("mailto:") ||
    lower.startsWith("tel:")
  ) {
    return true;
  }
  return false;
}

function countItemsRecursive(items: MenuItemDto[]): number {
  let total = 0;
  for (const item of items) {
    total += 1;
    if (Array.isArray(item.children) && item.children.length > 0) {
      total += countItemsRecursive(item.children);
    }
  }
  return total;
}

function collectEntityIds(
  items: MenuItemDto[],
  contentIds: Set<string>,
  termIds: Set<string>
): void {
  for (const item of items) {
    if (item.type === "content" && item.entityId) {
      contentIds.add(item.entityId);
    } else if (item.type === "term" && item.entityId) {
      termIds.add(item.entityId);
    }
    if (item.children?.length) {
      collectEntityIds(item.children, contentIds, termIds);
    }
  }
}

function normalizeAndValidateItems(
  rawItems: unknown,
  depth: number,
  seenIds: Set<string>,
  counter: { count: number }
): MenuItemDto[] {
  if (!Array.isArray(rawItems)) {
    throw createMenuServiceError("Menu items must be an array", 400);
  }
  if (depth > MENU_MAX_DEPTH && rawItems.length > 0) {
    throw createMenuServiceError(`Menu nesting depth cannot exceed ${MENU_MAX_DEPTH} levels`, 400);
  }

  const result: MenuItemDto[] = [];
  for (const raw of rawItems) {
    if (!raw || typeof raw !== "object") {
      throw createMenuServiceError("Each menu item must be an object", 400);
    }
    counter.count += 1;
    if (counter.count > MENU_MAX_ITEMS) {
      throw createMenuServiceError(`Menu cannot contain more than ${MENU_MAX_ITEMS} items`, 400);
    }

    const item = raw as Record<string, unknown>;
    const id = typeof item.id === "string" && item.id.trim() ? item.id.trim() : uuidv7();
    if (seenIds.has(id)) {
      throw createMenuServiceError(`Duplicate menu item id: ${id}`, 400);
    }
    seenIds.add(id);

    const label = typeof item.label === "string" ? item.label.trim() : "";
    if (!label || label.length > MENU_MAX_LABEL_LENGTH) {
      throw createMenuServiceError(
        `Menu item label is required and must be at most ${MENU_MAX_LABEL_LENGTH} characters`,
        400
      );
    }

    const type = item.type;
    if (type !== "custom" && type !== "content" && type !== "term") {
      throw createMenuServiceError(`Invalid menu item type: ${String(type)}`, 400);
    }

    let url: string | undefined;
    let entityId: string | undefined;

    if (type === "custom") {
      const rawUrl = typeof item.url === "string" ? item.url.trim() : "";
      if (!isSafeMenuUrl(rawUrl)) {
        throw createMenuServiceError(`Invalid or unsafe custom menu URL: ${rawUrl}`, 400);
      }
      url = rawUrl;
    } else {
      const rawEntityId = typeof item.entityId === "string" ? item.entityId.trim() : "";
      if (!rawEntityId || !validateUuid(rawEntityId)) {
        throw createMenuServiceError(
          `Menu item of type "${type}" requires a valid UUID entityId`,
          400
        );
      }
      entityId = rawEntityId;
    }

    const targetRaw = item.target ?? "_self";
    if (targetRaw !== "_self" && targetRaw !== "_blank") {
      throw createMenuServiceError(`Invalid menu item target: ${String(targetRaw)}`, 400);
    }
    const target: MenuItemTarget = targetRaw;

    let cssClass: string | undefined;
    if (item.cssClass !== undefined && item.cssClass !== null) {
      if (typeof item.cssClass !== "string") {
        throw createMenuServiceError("Menu item cssClass must be a string", 400);
      }
      const trimmedClass = item.cssClass.trim();
      if (trimmedClass.length > MENU_MAX_CSS_CLASS_LENGTH) {
        throw createMenuServiceError(
          `Menu item cssClass must be at most ${MENU_MAX_CSS_CLASS_LENGTH} characters`,
          400
        );
      }
      if (!MENU_CSS_CLASS_REGEX.test(trimmedClass)) {
        throw createMenuServiceError(
          `Menu item cssClass contains invalid characters: ${trimmedClass}`,
          400
        );
      }
      if (trimmedClass) {
        cssClass = trimmedClass;
      }
    }

    const childrenRaw = item.children ?? [];
    if (depth >= MENU_MAX_DEPTH && Array.isArray(childrenRaw) && childrenRaw.length > 0) {
      throw createMenuServiceError(`Menu nesting depth cannot exceed ${MENU_MAX_DEPTH} levels`, 400);
    }
    const children = normalizeAndValidateItems(childrenRaw, depth + 1, seenIds, counter);

    result.push({
      id,
      label,
      type,
      ...(url !== undefined ? { url } : {}),
      ...(entityId !== undefined ? { entityId } : {}),
      target,
      ...(cssClass !== undefined ? { cssClass } : {}),
      children
    });
  }

  return result;
}

function resolveItemsForPublic(
  items: MenuItemDto[],
  contentMap: Map<string, MenuContentLookupRow>,
  termMap: Map<string, MenuTermLookupRow>
): ResolvedMenuItemDto[] {
  const resolved: ResolvedMenuItemDto[] = [];
  for (const item of items) {
    let url: string | null = null;
    if (item.type === "custom") {
      url = item.url && isSafeMenuUrl(item.url) ? item.url : null;
    } else if (item.type === "content" && item.entityId) {
      const content = contentMap.get(item.entityId);
      if (content && content.status === "published") {
        url = resolveCanonicalEntityUrl("content", content.type, content.slug);
      }
    } else if (item.type === "term" && item.entityId) {
      const term = termMap.get(item.entityId);
      if (term) {
        url = resolveCanonicalEntityUrl("term", term.taxonomy, term.slug);
      }
    }

    if (!url) {
      // Omit deleted/unpublished/invalid items along with their entire subtree.
      continue;
    }

    resolved.push({
      id: item.id,
      label: item.label,
      url,
      type: item.type,
      target: item.target ?? "_self",
      ...(item.cssClass ? { cssClass: item.cssClass } : {}),
      children: resolveItemsForPublic(item.children ?? [], contentMap, termMap)
    });
  }
  return resolved;
}

function annotateItemsForAdmin(
  items: MenuItemDto[],
  contentMap: Map<string, MenuContentLookupRow>,
  termMap: Map<string, MenuTermLookupRow>
): AdminMenuItemDto[] {
  return items.map((item) => {
    const base: AdminMenuItemDto = {
      id: item.id,
      label: item.label,
      type: item.type,
      ...(item.url !== undefined ? { url: item.url } : {}),
      ...(item.entityId !== undefined ? { entityId: item.entityId } : {}),
      target: item.target ?? "_self",
      ...(item.cssClass !== undefined ? { cssClass: item.cssClass } : {}),
      children: annotateItemsForAdmin(item.children ?? [], contentMap, termMap)
    };

    if (item.type === "custom") {
      base.entityStatus = "ok";
      base.resolvedUrl = item.url ?? null;
    } else if (item.type === "content" && item.entityId) {
      const content = contentMap.get(item.entityId);
      if (!content) {
        base.entityStatus = "deleted";
        base.resolvedUrl = null;
        base.entityTitle = null;
      } else {
        base.entityStatus = content.status === "published" ? "ok" : "unpublished";
        base.resolvedUrl = resolveCanonicalEntityUrl("content", content.type, content.slug);
        base.entityTitle = content.title;
      }
    } else if (item.type === "term" && item.entityId) {
      const term = termMap.get(item.entityId);
      if (!term) {
        base.entityStatus = "deleted";
        base.resolvedUrl = null;
        base.entityName = null;
      } else {
        base.entityStatus = "ok";
        base.resolvedUrl = resolveCanonicalEntityUrl("term", term.taxonomy, term.slug);
        base.entityName = term.name;
      }
    }

    return base;
  });
}

@Service()
export class MenuService {
  constructor(
    @Inject(MenuRepository) private readonly menuRepo: MenuRepository,
    @Inject(MenuEventHook) private readonly menuEvents: MenuEventHook,
    @Inject(MenuFilterHook) private readonly menuFilters: MenuFilterHook
  ) {}

  private validateSlug(slug: string): string {
    const normalized = slug.trim();
    if (!normalized || normalized.length > MENU_MAX_SLUG_LENGTH || !MENU_SLUG_REGEX.test(normalized)) {
      throw createMenuServiceError(
        `Invalid menu slug "${slug}". Use lowercase letters, numbers, and hyphens (max ${MENU_MAX_SLUG_LENGTH} chars).`,
        400
      );
    }
    return normalized;
  }

  private validateName(name: string): string {
    const normalized = name.trim();
    if (!normalized || normalized.length > MENU_MAX_NAME_LENGTH) {
      throw createMenuServiceError(
        `Menu name is required and must be at most ${MENU_MAX_NAME_LENGTH} characters.`,
        400
      );
    }
    return normalized;
  }

  async listMenus(options?: ListMenusOptions): Promise<{
    items: MenuSummaryDto[];
    total: number;
    page: number;
    perPage: number;
  }> {
    const res = await this.menuRepo.list(options);
    return {
      items: res.items.map((m) => ({
        id: m.id,
        slug: m.slug,
        name: m.name,
        description: m.description,
        lang: m.lang,
        itemCount: countItemsRecursive(m.items),
        createdAt: m.createdAt,
        updatedAt: m.updatedAt
      })),
      total: res.total,
      page: res.page,
      perPage: res.perPage
    };
  }

  async getAdminMenuById(id: string): Promise<AdminMenuDto | null> {
    const menu = await this.menuRepo.getById(id);
    if (!menu) return null;

    const contentIds = new Set<string>();
    const termIds = new Set<string>();
    collectEntityIds(menu.items, contentIds, termIds);

    const [contentRows, termRows] = await Promise.all([
      contentIds.size > 0 ? this.menuRepo.findContentsByIds([...contentIds]) : Promise.resolve([]),
      termIds.size > 0 ? this.menuRepo.findTermsByIds([...termIds]) : Promise.resolve([])
    ]);

    const contentMap = new Map(contentRows.map((c) => [c.id, c]));
    const termMap = new Map(termRows.map((t) => [t.id, t]));

    return {
      ...menu,
      items: annotateItemsForAdmin(menu.items, contentMap, termMap)
    };
  }

  async createMenu(input: CreateMenuInput, actorId: string): Promise<AdminMenuDto> {
    const slug = this.validateSlug(input.slug ?? "");
    const name = this.validateName(input.name ?? "");
    const existing = await this.menuRepo.findBySlug(slug);
    if (existing) {
      throw createMenuServiceError(`Menu slug "${slug}" already exists.`, 409);
    }

    const items = normalizeAndValidateItems(input.items ?? [], 1, new Set(), { count: 0 });
    const payload: MenuSavePayload = {
      slug,
      name,
      description: input.description ?? "",
      lang: input.lang ?? null,
      items,
      metadata: input.metadata ?? {}
    };

    const filtered = await this.menuFilters.beforeSave(payload);
    const created = await this.menuRepo.create({
      slug: this.validateSlug(filtered.slug),
      name: this.validateName(filtered.name),
      description: filtered.description,
      lang: filtered.lang,
      items: normalizeAndValidateItems(filtered.items, 1, new Set(), { count: 0 }),
      metadata: filtered.metadata
    });

    await this.menuEvents.created({ menu: created, actorId });
    return (await this.getAdminMenuById(created.id))!;
  }

  async updateMenu(
    id: string,
    input: UpdateMenuInput,
    actorId: string
  ): Promise<AdminMenuDto | null> {
    const existing = await this.menuRepo.getById(id);
    if (!existing) return null;

    const nextSlug = input.slug !== undefined ? this.validateSlug(input.slug) : existing.slug;
    if (nextSlug !== existing.slug) {
      const collision = await this.menuRepo.findBySlug(nextSlug);
      if (collision && collision.id !== id) {
        throw createMenuServiceError(`Menu slug "${nextSlug}" already exists.`, 409);
      }
    }

    const nextName = input.name !== undefined ? this.validateName(input.name) : existing.name;
    const nextItems =
      input.items !== undefined
        ? normalizeAndValidateItems(input.items, 1, new Set(), { count: 0 })
        : existing.items;

    const payload: MenuSavePayload = {
      id,
      slug: nextSlug,
      name: nextName,
      description: input.description !== undefined ? input.description : existing.description,
      lang: input.lang !== undefined ? input.lang : existing.lang,
      items: nextItems,
      metadata: input.metadata !== undefined ? input.metadata : existing.metadata
    };

    const filtered = await this.menuFilters.beforeSave(payload);
    const updated = await this.menuRepo.updateById(id, {
      slug: this.validateSlug(filtered.slug),
      name: this.validateName(filtered.name),
      description: filtered.description,
      lang: filtered.lang,
      items: normalizeAndValidateItems(filtered.items, 1, new Set(), { count: 0 }),
      metadata: filtered.metadata
    });
    if (!updated) return null;

    await this.menuEvents.updated({ menu: updated, actorId });
    return this.getAdminMenuById(updated.id);
  }

  async deleteMenu(id: string, actorId: string): Promise<boolean> {
    const existing = await this.menuRepo.getById(id);
    if (!existing) return false;

    const deleted = await this.menuRepo.deleteById(id);
    if (deleted) {
      await this.menuEvents.deleted({ menuId: id, slug: existing.slug, actorId });
    }
    return deleted;
  }

  /**
   * Resolve all menus for public SSR in at most 3 SQL queries total:
   * (1) fetch menus, (2) batch-fetch referenced contents, (3) batch-fetch referenced terms.
   */
  async resolvePublicMenus(opts: {
    locale?: string;
    requestUrl: string;
  }): Promise<Record<string, ResolvedMenuDto>> {
    const allMenus = await this.menuRepo.listAll();
    const contentIds = new Set<string>();
    const termIds = new Set<string>();
    for (const menu of allMenus) {
      collectEntityIds(menu.items, contentIds, termIds);
    }

    const [contentRows, termRows] = await Promise.all([
      contentIds.size > 0 ? this.menuRepo.findContentsByIds([...contentIds]) : Promise.resolve([]),
      termIds.size > 0 ? this.menuRepo.findTermsByIds([...termIds]) : Promise.resolve([])
    ]);

    const contentMap = new Map(contentRows.map((c) => [c.id, c]));
    const termMap = new Map(termRows.map((t) => [t.id, t]));

    const resolvedMap: Record<string, ResolvedMenuDto> = {};
    for (const menu of allMenus) {
      const items = resolveItemsForPublic(menu.items, contentMap, termMap);
      const filteredItems = await this.menuFilters.itemsResolved({
        slug: menu.slug,
        lang: menu.lang,
        items,
        locale: opts.locale
      });
      resolvedMap[menu.slug] = {
        slug: menu.slug,
        name: menu.name,
        lang: menu.lang,
        items: filteredItems.items
      };
    }

    const filtered = await this.menuFilters.resolve({
      menus: resolvedMap,
      locale: opts.locale,
      requestUrl: opts.requestUrl
    });
    return filtered.menus;
  }
}
