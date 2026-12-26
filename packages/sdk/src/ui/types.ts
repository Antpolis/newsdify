import type { InjectionKey } from "vue";

export interface PublicSite {
  name: string;
  domain?: string;
  description?: string;
}

export interface PublicMedia {
  url: string;
  alt?: string;
  width?: number;
  height?: number;
}

export interface PublicTermSummary {
  id?: string;
  name: string;
  slug: string;
  taxonomy?: string;
  description?: string;
  cover?: PublicMedia | null;
}

export interface PublicArticleSummary {
  id?: string;
  title: string;
  slug: string;
  excerpt?: string;
  publishedAt?: string | Date | null;
  cover?: PublicMedia | null;
  categories?: PublicTermSummary[];
  primaryCategory?: PublicTermSummary | null;
}

export interface PublicArticleDetail extends PublicArticleSummary {
  body: string;
  tags?: PublicTermSummary[];
}

export interface PublicPageDetail {
  id?: string;
  title: string;
  slug: string;
  body: string;
  excerpt?: string;
  cover?: PublicMedia | null;
}

export interface PublicPagination {
  page: number;
  perPage: number;
  total: number;
  totalPages: number;
}

export interface PublicBreadcrumbItem {
  label: string;
  to?: string;
}

export interface PublicRouteInfo {
  kind: "home" | "category" | "article" | "page" | "not_found";
  pathname: string;
  slug?: string;
  page?: number;
}

export interface PublicPageContext {
  site: PublicSite;
  route: PublicRouteInfo;
  article?: PublicArticleDetail | null;
  page?: PublicPageDetail | null;
  articles?: PublicArticleSummary[];
  category?: PublicTermSummary | null;
  categories?: PublicTermSummary[];
  pagination?: PublicPagination | null;
}

export const NEWSDIFY_PAGE_CONTEXT: InjectionKey<PublicPageContext> =
  Symbol.for("newsdify.page_context");
