import type { Component } from "vue";
import NLink from "./components/NLink.vue";
import NImage from "./components/NImage.vue";
import NRichContent from "./components/NRichContent.vue";
import NArticleList from "./components/NArticleList.vue";
import NArticleLoop from "./components/NArticleLoop.vue";
import NArticleLoopItem from "./components/NArticleLoopItem.vue";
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
  NArticleLoop,
  NArticleLoopItem,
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
  NArticleLoop,
  NArticleLoopItem,
  NCategoryList,
  NPagination,
  NDate,
  NBreadcrumb,
  NFilter
};

export {
  NEWSDIFY_UI_CONTEXT,
  NEWSDIFY_HEAD_COLLECTOR,
  NEWSDIFY_CURRENT_ARTICLE
} from "./types.ts";
export {
  UseUiContext,
  UseArticle,
  UseArticle as useArticle,
  UseCurrentArticle,
  IsContentContext,
  IsTermContext,
  IsNotFoundContext,
  BuildSeoMeta,
  UseSeoMeta,
  BuildBreadcrumbs,
  BuildPaginationLinks,
  GetCoverMedia,
  GetPrimaryTerm,
  UseLocale,
  UseLocaleSwitcher,
  UseT
} from "./helpers.ts";
export {
  UseBeforeHead,
  UseAfterHead,
  UseBeforeBody,
  UseAfterBody
} from "./head.ts";
export { SanitizeUrl } from "./utils.ts";
export type {
  BaseUiContext,
  ContentContext,
  TermContext,
  NotFoundContext,
  UiContext,
  UiSiteInfo,
  UiPagination,
  UiBreadcrumbItem,
  UiRedirectTarget,
  UiLocaleSwitcherItem,
  UiSeoMeta,
  HeadCollector,
  HeadTag,
  HeadTagPosition,
  ContentDto,
  ContentTermDto,
  ContentMediaDto,
  TermDto,
  MediaDto
} from "./types.ts";
