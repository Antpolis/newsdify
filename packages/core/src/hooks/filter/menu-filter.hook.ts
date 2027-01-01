import { Service } from "@tsed/di";
import type {
  MenuItemDto,
  ResolvedMenuDto,
  ResolvedMenuItemDto
} from "../../dto/menu.dto.ts";
import { FilterHook, type FilterCallback } from "../filter.hook.ts";

export interface MenuSavePayload {
  id?: string;
  slug: string;
  name: string;
  description: string;
  lang: string | null;
  items: MenuItemDto[];
  metadata: Record<string, Record<string, unknown>>;
}

export interface MenuResolvePayload {
  menus: Record<string, ResolvedMenuDto>;
  locale?: string;
  requestUrl: string;
}

export interface MenuItemsResolvedPayload {
  slug: string;
  lang: string | null;
  items: ResolvedMenuItemDto[];
  locale?: string;
}

export const MENU_BEFORE_SAVE_FILTER = "menu.beforeSave" as const;
export const MENU_RESOLVE_FILTER = "menu.resolve" as const;
export const MENU_ITEMS_RESOLVED_FILTER = "menu.items.resolved" as const;

@Service()
export class MenuFilterHook extends FilterHook {
  static readonly NAMESPACE = "menu" as const;

  registerBeforeSave(
    handler: FilterCallback<MenuSavePayload>,
    sourceId = "core",
    order = 10
  ): void {
    this.register(MENU_BEFORE_SAVE_FILTER, handler, sourceId, order);
  }

  beforeSave(payload: MenuSavePayload): Promise<MenuSavePayload> {
    return this.apply(MENU_BEFORE_SAVE_FILTER, payload);
  }

  registerResolve(
    handler: FilterCallback<MenuResolvePayload>,
    sourceId = "core",
    order = 10
  ): void {
    this.register(MENU_RESOLVE_FILTER, handler, sourceId, order);
  }

  resolve(payload: MenuResolvePayload): Promise<MenuResolvePayload> {
    return this.apply(MENU_RESOLVE_FILTER, payload);
  }

  registerItemsResolved(
    handler: FilterCallback<MenuItemsResolvedPayload>,
    sourceId = "core",
    order = 10
  ): void {
    this.register(MENU_ITEMS_RESOLVED_FILTER, handler, sourceId, order);
  }

  itemsResolved(payload: MenuItemsResolvedPayload): Promise<MenuItemsResolvedPayload> {
    return this.apply(MENU_ITEMS_RESOLVED_FILTER, payload);
  }
}
