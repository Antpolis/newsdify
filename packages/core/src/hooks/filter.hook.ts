import { Service } from "@tsed/di";
import type { HookErrorHandler } from "./event.hook.ts";

export type FilterCallback<TInput = unknown, TOutput = TInput> = (
  value: TInput
) => TOutput | Promise<TOutput>;

export interface RegisteredFilterHandler {
  sourceId: string;
  order: number;
  handler: FilterCallback<unknown, unknown>;
}

@Service()
export class FilterHook {
  private readonly handlers = new Map<string, RegisteredFilterHandler[]>();
  private errorHandler?: HookErrorHandler;

  onError(handler: HookErrorHandler): this {
    this.errorHandler = handler;
    return this;
  }

  register<TInput = unknown, TOutput = TInput>(
    namespace: string,
    handler: FilterCallback<TInput, TOutput>,
    sourceId = "core",
    order = 10
  ): void {
    const list = this.handlers.get(namespace) ?? [];
    list.push({ sourceId, order, handler: handler as FilterCallback<unknown, unknown> });
    list.sort((a, b) => a.order - b.order);
    this.handlers.set(namespace, list);
  }

  async apply<TInput = unknown, TOutput = TInput>(
    namespace: string,
    initialValue: TInput
  ): Promise<TOutput> {
    const list = this.handlers.get(namespace) ?? [];
    let current: unknown = initialValue;
    for (const { sourceId, handler } of list) {
      try {
        current = await handler(current);
      } catch (err) {
        this.errorHandler?.(err instanceof Error ? err : new Error(String(err)), sourceId, namespace);
      }
    }
    return current as TOutput;
  }

  clear(sourceId?: string): void {
    if (!sourceId) {
      this.handlers.clear();
      return;
    }
    for (const [namespace, list] of this.handlers.entries()) {
      const remaining = list.filter((entry) => entry.sourceId !== sourceId);
      if (remaining.length === 0) {
        this.handlers.delete(namespace);
      } else {
        this.handlers.set(namespace, remaining);
      }
    }
  }
}
