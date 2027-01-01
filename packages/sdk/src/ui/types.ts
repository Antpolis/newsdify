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
  MediaDto,
  ResolvedMenuDto,
  ResolvedMenuItemDto
} from "@newsdify/core";

export type FilterRunner = (name: string, value: unknown) => unknown;

export const N_UI_CONTEXT: InjectionKey<UiContext> = Symbol.for(
  "newsdify.ui_context"
);

export const N_HEAD_COLLECTOR: InjectionKey<HeadCollector> = Symbol.for(
  "newsdify.head_collector"
);

export const N_CURRENT_ARTICLE: InjectionKey<Ref<ContentDto>> = Symbol.for(
  "newsdify.current_article"
);

export const N_FILTER_RUNNER: InjectionKey<FilterRunner> = Symbol.for(
  "newsdify.filter_runner"
);

export const N_INJECTION_KEYS = {
  UI_CONTEXT: N_UI_CONTEXT,
  HEAD_COLLECTOR: N_HEAD_COLLECTOR,
  CURRENT_ARTICLE: N_CURRENT_ARTICLE,
  FILTER_RUNNER: N_FILTER_RUNNER
} as const;

export const NEWSDIFY_UI_CONTEXT = N_UI_CONTEXT;
export const NEWSDIFY_HEAD_COLLECTOR = N_HEAD_COLLECTOR;
export const NEWSDIFY_CURRENT_ARTICLE = N_CURRENT_ARTICLE;
export const NEWSDIFY_FILTER_RUNNER = N_FILTER_RUNNER;
export const NEWSDIFY_INJECTION_KEYS = N_INJECTION_KEYS;
