import { inject } from "vue";
import { N_HEAD_COLLECTOR, NEWSDIFY_HEAD_COLLECTOR, type HeadTagPosition } from "./types.ts";

export { N_HEAD_COLLECTOR, NEWSDIFY_HEAD_COLLECTOR };
export type { HeadCollector, HeadTag, HeadTagPosition } from "./types.ts";

function RegisterAt(position: HeadTagPosition, html: string[]): void {
  const collector = inject(N_HEAD_COLLECTOR, undefined);
  if (collector) {
    collector.push(position, html);
  }
}

/** Inserts raw HTML strings at the start of `<head>`, before core meta, title, and theme CSS. */
export function UseBeforeHead(html: string[]): void {
  RegisterAt("beforeHead", html);
}

/** Inserts raw HTML strings at the end of `<head>`, after core meta, title, and theme CSS. */
export function UseAfterHead(html: string[]): void {
  RegisterAt("afterHead", html);
}

/** Inserts raw HTML strings immediately after the opening `<body>` tag. */
export function UseBeforeBody(html: string[]): void {
  RegisterAt("beforeBody", html);
}

/** Inserts raw HTML strings immediately before the closing `</body>` tag. */
export function UseAfterBody(html: string[]): void {
  RegisterAt("afterBody", html);
}
