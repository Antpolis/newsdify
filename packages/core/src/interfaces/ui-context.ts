import type { InjectionKey } from "vue";
import type { ContentDto } from "../dto/content.dto.ts";
import type { ResolvedMenuDto } from "../dto/menu.dto.ts";
import type { TermDto } from "../dto/term.dto.ts";

export interface UiSiteInfo {
  name: string;
  domain?: string;
  description?: string;
}

export interface UiPagination {
  page: number;
  perPage: number;
  total: number;
  totalPages: number;
}

export interface UiBreadcrumbItem {
  label: string;
  to?: string;
}

export interface UiRedirectTarget {
  toPath: string;
  statusCode: number;
}

export interface UiLocaleSwitcherItem {
  code: string;
  label: string;
  dir: "ltr" | "rtl";
  url: string;
  isCurrent: boolean;
}

export interface UiSeoMeta {
  title?: string;
  description?: string;
  robots?: string;
  ogTitle?: string;
  ogDescription?: string;
  ogImage?: string;
  ogUrl?: string;
  ogType?: string;
  canonicalUrl?: string;
}

export interface BaseUiContext<TData = unknown> {
  kind: "content" | "term" | "not_found";
  statusCode: number;
  requestUrl: string;
  canonicalUrl: string;
  redirect?: UiRedirectTarget;
  site: UiSiteInfo;
  seo: UiSeoMeta;
  categories: TermDto[];
  menus?: Record<string, ResolvedMenuDto>;
  locale?: string;
  dir?: "ltr" | "rtl";
  locales?: UiLocaleSwitcherItem[];
  translations?: Record<string, string>;
  data: TData;
}

export interface ContentContext extends BaseUiContext<ContentDto | null> {
  kind: "content";
  type: "home" | "page" | "article" | (string & {});
  items?: ContentDto[];
  pagination?: UiPagination | null;
}

export interface TermContext extends BaseUiContext<TermDto> {
  kind: "term";
  taxonomy: "category" | "tag" | (string & {});
  items: ContentDto[];
  pagination: UiPagination;
}

export interface NotFoundContext extends BaseUiContext<null> {
  kind: "not_found";
  statusCode: 404;
  data: null;
}

export type UiContext = ContentContext | TermContext | NotFoundContext;

export type HeadTagPosition = "beforeHead" | "afterHead" | "beforeBody" | "afterBody";

export interface HeadTag {
  position: HeadTagPosition;
  html: string;
}

export interface HeadCollector {
  push(position: HeadTagPosition, html: string[]): void;
  get(position: HeadTagPosition): string[];
}

export const NEWSDIFY_UI_CONTEXT: InjectionKey<UiContext> = Symbol.for("newsdify.ui_context");

export const NEWSDIFY_HEAD_COLLECTOR: InjectionKey<HeadCollector> =
  Symbol.for("newsdify.head_collector");

declare global {
  namespace Express {
    interface Request {
      uiContext?: UiContext;
    }
  }
}
