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

export { NEWSDIFY_UI_CONTEXT, NEWSDIFY_HEAD_COLLECTOR } from "./types.ts";
export {
  UseUiContext,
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
