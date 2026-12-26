export interface BaseHook<TInput = unknown, TOutput = null> {
  readonly name: string;
  readonly kind: TOutput extends null ? "event" : "filter";
  readonly _input?: TInput;
  readonly _output?: TOutput;
}

export type HookCallback<TInput = unknown, TOutput = null> =
  TOutput extends null
    ? (payload: TInput) => void | null | Promise<void | null>
    : (value: TInput) => TOutput | Promise<TOutput>;

export type EventHook<TInput = unknown> = BaseHook<TInput, null>;
export type FilterHook<TInput = unknown, TOutput = TInput> = BaseHook<TInput, TOutput>;

export type EventCallback<T = unknown> = (payload: T) => void | Promise<void>;
export type FilterCallback<T = unknown> = (value: T) => T | Promise<T>;

export function resolveUserSourceId(sourceId = "user"): string {
  if (sourceId === "core") {
    throw new Error('Userspace hooks cannot use reserved sourceId "core".');
  }
  return sourceId;
}

import type { BaseContext } from "../context/base.context.ts";

export function registerEvent<T = unknown>(
  ctx: Pick<BaseContext, "events">,
  event: string,
  handler: EventCallback<T>,
  sourceId = "user"
): void {
  resolveUserSourceId(sourceId);
  ctx.events.on(event, handler);
}

export function listEvents(
  ctx: Pick<BaseContext, "events">,
  event?: string
): Array<{ sourceId: string; order: number }> {
  return ctx.events.list?.(event) ?? [];
}

export function removeEvent<T = unknown>(
  ctx: Pick<BaseContext, "events">,
  event: string,
  handler: EventCallback<T>,
  sourceId = "user"
): boolean {
  resolveUserSourceId(sourceId);
  return ctx.events.remove?.(event, handler, sourceId) ?? false;
}

export function registerFilter<T = unknown>(
  ctx: Pick<BaseContext, "filters">,
  hook: string,
  handler: FilterCallback<T>,
  sourceId = "user"
): void {
  resolveUserSourceId(sourceId);
  ctx.filters.register(hook, handler);
}

export function listFilters(
  ctx: Pick<BaseContext, "filters">,
  hook?: string
): Array<{ sourceId: string; order: number }> {
  return ctx.filters.list?.(hook) ?? [];
}

export function removeFilter<T = unknown>(
  ctx: Pick<BaseContext, "filters">,
  hook: string,
  handler: FilterCallback<T>,
  sourceId = "user"
): boolean {
  resolveUserSourceId(sourceId);
  return ctx.filters.remove?.(hook, handler, sourceId) ?? false;
}

export function emitEvent<T = unknown>(
  ctx: Pick<BaseContext, "events">,
  event: string,
  payload: T
): Promise<void> {
  return ctx.events.emit(event, payload);
}

export function applyFilter<T = unknown>(
  ctx: Pick<BaseContext, "filters">,
  hook: string,
  initialValue: T
): Promise<T> {
  return ctx.filters.apply(hook, initialValue);
}
