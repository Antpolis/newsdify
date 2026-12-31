import type { InjectionKey } from "vue";
import type { HeadCollector, UiContext } from "@newsdify/core";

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
