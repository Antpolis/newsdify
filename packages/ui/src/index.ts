import type { Component } from "vue";
import NLink from "./components/NLink.vue";
import NImage from "./components/NImage.vue";
import NRichContent from "./components/NRichContent.vue";
import NArticleList from "./components/NArticleList.vue";
import NCategoryList from "./components/NCategoryList.vue";
import NPagination from "./components/NPagination.vue";
import NDate from "./components/NDate.vue";
import NBreadcrumb from "./components/NBreadcrumb.vue";

export {
  NLink,
  NImage,
  NRichContent,
  NArticleList,
  NCategoryList,
  NPagination,
  NDate,
  NBreadcrumb
};

export const NEWSDIFY_UI_COMPONENTS: Record<string, Component> = {
  NLink,
  NImage,
  NRichContent,
  NArticleList,
  NCategoryList,
  NPagination,
  NDate,
  NBreadcrumb
};

export { NEWSDIFY_PAGE_CONTEXT } from "./types";
export { sanitizeUrl } from "./utils";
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
