import type { Component } from "vue";
import NLink from "./components/NLink.vue";
import NImage from "./components/NImage.vue";
import NRichContent from "./components/NRichContent.vue";
import NArticleList from "./components/NArticleList.vue";
import NCategoryList from "./components/NCategoryList.vue";
import NPagination from "./components/NPagination.vue";
import NDate from "./components/NDate.vue";
import NBreadcrumb from "./components/NBreadcrumb.vue";
import NFilter from "./components/NFilter.vue";

export {
  NLink,
  NImage,
  NRichContent,
  NArticleList,
  NCategoryList,
  NPagination,
  NDate,
  NBreadcrumb,
  NFilter
};

export const NEWSDIFY_UI_COMPONENTS: Record<string, Component> = {
  NLink,
  NImage,
  NRichContent,
  NArticleList,
  NCategoryList,
  NPagination,
  NDate,
  NBreadcrumb,
  NFilter
};

export { NEWSDIFY_PAGE_CONTEXT } from "./types";
export {
  NEWSDIFY_HEAD_COLLECTOR,
  useBeforeHead,
  useAfterHead,
  useBeforeBody,
  useAfterBody
} from "./head";
export { sanitizeUrl } from "./utils";
export type { HeadTagPosition, HeadCollector } from "./head";
export type {
  PublicSite,
  PublicMedia,
  PublicTermSummary,
  PublicArticleSummary,
  PublicArticleDetail,
  PublicPageDetail,
  PublicPagination,
  PublicBreadcrumbItem,
  PublicRouteInfo,
  PublicPageContext
} from "./types";
