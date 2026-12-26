import { Service } from "@tsed/di";

export type EventCallback<T = unknown> = (payload: T) => void | Promise<void>;

export interface RegisteredEventHandler {
  sourceId: string;
  order: number;
  handler: EventCallback<unknown>;
}

export type HookErrorHandler = (error: Error, sourceId: string, namespace: string) => void;

@Service()
export class EventHook {
  private readonly handlers = new Map<string, RegisteredEventHandler[]>();
  private errorHandler?: HookErrorHandler;

  onError(handler: HookErrorHandler): this {
    this.errorHandler = handler;
    return this;
  }

  register<T = unknown>(
    namespace: string,
    handler: EventCallback<T>,
    sourceId = "core",
    order = 10
  ): void {
    const list = this.handlers.get(namespace) ?? [];
    list.push({ sourceId, order, handler: handler as EventCallback<unknown> });
    list.sort((a, b) => a.order - b.order);
    this.handlers.set(namespace, list);
  }

  async emit<T = unknown>(namespace: string, payload: T): Promise<void> {
    const list = this.handlers.get(namespace) ?? [];
    for (const { sourceId, handler } of list) {
      try {
        await handler(payload);
      } catch (err) {
        this.errorHandler?.(err instanceof Error ? err : new Error(String(err)), sourceId, namespace);
      }
    }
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
