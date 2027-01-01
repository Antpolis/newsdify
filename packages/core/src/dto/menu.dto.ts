export type MenuItemType = "custom" | "content" | "term";
export type MenuItemTarget = "_self" | "_blank";
export type MenuEntityStatus = "ok" | "unpublished" | "deleted";

export interface MenuItemDto {
  id: string;
  label: string;
  type: MenuItemType;
  url?: string;
  entityId?: string;
  target?: MenuItemTarget;
  cssClass?: string;
  children: MenuItemDto[];
}

export interface MenuDto {
  id: string;
  slug: string;
  name: string;
  description: string;
  lang: string | null;
  items: MenuItemDto[];
  metadata: Record<string, Record<string, unknown>>;
  createdAt: Date;
  updatedAt: Date;
}

export interface MenuSummaryDto {
  id: string;
  slug: string;
  name: string;
  description: string;
  lang: string | null;
  itemCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface AdminMenuItemDto extends Omit<MenuItemDto, "children"> {
  entityStatus?: MenuEntityStatus;
  resolvedUrl?: string | null;
  entityTitle?: string | null;
  entityName?: string | null;
  children: AdminMenuItemDto[];
}

export interface AdminMenuDto extends Omit<MenuDto, "items"> {
  items: AdminMenuItemDto[];
}

export interface ResolvedMenuItemDto {
  id: string;
  label: string;
  url: string;
  type: MenuItemType;
  target: MenuItemTarget;
  cssClass?: string;
  children: ResolvedMenuItemDto[];
}

export interface ResolvedMenuDto {
  slug: string;
  name: string;
  lang: string | null;
  items: ResolvedMenuItemDto[];
}
