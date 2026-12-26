import type { EventCallback, FilterCallback } from "../hooks/index";

export const THEME_FILTER_BEFORE_HEAD = "theme.before_head" as const;
export const THEME_FILTER_AFTER_HEAD = "theme.after_head" as const;
export const THEME_FILTER_BEFORE_HEADER_SCRIPT = "theme.before_header_script" as const;
export const THEME_FILTER_AFTER_HEADER_SCRIPT = "theme.after_header_script" as const;
export const THEME_FILTER_BEFORE_BODY = "theme.before_body" as const;
export const THEME_FILTER_AFTER_BODY = "theme.after_body" as const;

export interface ThemeEventEntry<T = unknown> {
  namespace: string;
  value: EventCallback<T>;
}

export interface ThemeFilterEntry<TInput = unknown, TOutput = TInput> {
  namespace: string;
  value: FilterCallback<TInput, TOutput>;
}

export interface ThemeContext {
  // Intentionally empty for now; will be scoped with theme capabilities.
}
