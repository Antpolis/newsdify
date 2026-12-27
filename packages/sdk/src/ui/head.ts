import { inject, type InjectionKey } from "vue";

export type HeadTagPosition = "beforeHead" | "afterHead" | "beforeBody" | "afterBody";

export interface HeadCollector {
  push(position: HeadTagPosition, html: string[]): void;
  get(position: HeadTagPosition): string[];
}

export const NEWSDIFY_HEAD_COLLECTOR: InjectionKey<HeadCollector> = Symbol.for(
  "newsdify.head_collector"
);

function registerAt(position: HeadTagPosition, html: string[]): void {
  const collector = inject(NEWSDIFY_HEAD_COLLECTOR, undefined);
  if (collector) {
    collector.push(position, html);
  }
}

/** Inserts raw HTML strings at the start of `<head>`, before core meta, title, and theme CSS. */
export function useBeforeHead(html: string[]): void {
  registerAt("beforeHead", html);
}

/** Inserts raw HTML strings at the end of `<head>`, after core meta, title, and theme CSS. */
export function useAfterHead(html: string[]): void {
  registerAt("afterHead", html);
}

/** Inserts raw HTML strings immediately after the opening `<body>` tag. */
export function useBeforeBody(html: string[]): void {
  registerAt("beforeBody", html);
}

/** Inserts raw HTML strings immediately before the closing `</body>` tag. */
export function useAfterBody(html: string[]): void {
  registerAt("afterBody", html);
}
