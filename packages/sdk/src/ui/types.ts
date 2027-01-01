import type { InjectionKey, Ref } from "vue";
import type { ContentDto, HeadCollector, UiContext } from "@newsdify/core";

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
} from "@newsdify/core";

export const NEWSDIFY_UI_CONTEXT: InjectionKey<UiContext> = Symbol.for(
  "newsdify.ui_context"
);

export const NEWSDIFY_HEAD_COLLECTOR: InjectionKey<HeadCollector> = Symbol.for(
  "newsdify.head_collector"
);

export const NEWSDIFY_CURRENT_ARTICLE: InjectionKey<Ref<ContentDto>> = Symbol.for(
  "newsdify.current_article"
);

export const NEWSDIFY_INJECTION_KEYS = {
  UI_CONTEXT: NEWSDIFY_UI_CONTEXT,
  HEAD_COLLECTOR: NEWSDIFY_HEAD_COLLECTOR,
  CURRENT_ARTICLE: NEWSDIFY_CURRENT_ARTICLE
} as const;
