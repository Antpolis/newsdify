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

export interface HookRegistrationContext {
  events: {
    on<T = unknown>(event: string, handler: EventCallback<T>): void;
  };
  filters: {
    register<T = unknown>(hook: string, handler: FilterCallback<T>): void;
  };
}

export function registerEvent<T = unknown>(
  ctx: HookRegistrationContext,
  event: string,
  handler: EventCallback<T>,
  sourceId = "user"
): void {
  resolveUserSourceId(sourceId);
  ctx.events.on(event, handler);
}

export function registerFilter<T = unknown>(
  ctx: HookRegistrationContext,
  hook: string,
  handler: FilterCallback<T>,
  sourceId = "user"
): void {
  resolveUserSourceId(sourceId);
  ctx.filters.register(hook, handler);
}
