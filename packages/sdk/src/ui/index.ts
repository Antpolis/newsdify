import type { Component } from "vue";
import NLink from "./components/NLink.vue";
import NImage from "./components/NImage.vue";
import NRichContent from "./components/NRichContent.vue";
import NArticleCard from "./components/NArticleCard.vue";
import NArticleList from "./components/NArticleList.vue";
import NArticleLoop from "./components/NArticleLoop.vue";
import NArticleLoopItem from "./components/NArticleLoopItem.vue";
import NCategoryList from "./components/NCategoryList.vue";
import NPagination from "./components/NPagination.vue";
import NDate from "./components/NDate.vue";
import NBreadcrumb from "./components/NBreadcrumb.vue";
import NFilter from "./components/NFilter.vue";
import NMenu from "./components/NMenu.vue";

export {
  NLink,
  NImage,
  NRichContent,
  NArticleCard,
  NArticleList,
  NArticleLoop,
  NArticleLoopItem,
  NCategoryList,
  NPagination,
  NDate,
  NBreadcrumb,
  NFilter,
  NMenu
};

export const NEWSDIFY_UI_COMPONENTS: Record<string, Component> = {
  NLink,
  NImage,
  NRichContent,
  NArticleCard,
  NArticleList,
  NArticleLoop,
  NArticleLoopItem,
  NCategoryList,
  NPagination,
  NDate,
  NBreadcrumb,
  NFilter,
  NMenu
};

export {
  N_UI_CONTEXT,
  N_HEAD_COLLECTOR,
  N_CURRENT_ARTICLE,
  N_FILTER_RUNNER,
  N_INJECTION_KEYS,
  NEWSDIFY_UI_CONTEXT,
  NEWSDIFY_HEAD_COLLECTOR,
  NEWSDIFY_CURRENT_ARTICLE,
  NEWSDIFY_FILTER_RUNNER,
  NEWSDIFY_INJECTION_KEYS
} from "./types.ts";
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
  UseT,
  UseMenu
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
  MediaDto,
  ResolvedMenuDto,
  ResolvedMenuItemDto
} from "./types.ts";
