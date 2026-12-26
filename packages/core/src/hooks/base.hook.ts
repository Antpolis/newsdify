export type HookErrorHandler = (error: Error, sourceId: string, namespace: string) => void;

export type BaseHookCallback<TInput = unknown, TOutput = TInput | void | null> = (
  value: TInput
) => TOutput | Promise<TOutput>;

export interface RegisteredHookHandler {
  sourceId: string;
  order: number;
  handler: BaseHookCallback<unknown, unknown>;
}

export abstract class BaseHook {
  protected readonly handlers: Map<string, RegisteredHookHandler[]> = new Map();
  protected errorHandler?: HookErrorHandler;

  onError(handler: HookErrorHandler): this {
    this.errorHandler = handler;
    return this;
  }

  protected addHandler(
    namespace: string,
    handler: BaseHookCallback<unknown, unknown>,
    sourceId = "core",
    order = 10
  ): void {
    const list = this.handlers.get(namespace) ?? [];
    list.push({ sourceId, order, handler });
    list.sort((a, b) => a.order - b.order);
    this.handlers.set(namespace, list);
  }

  list(namespace?: string): RegisteredHookHandler[] {
    if (namespace !== undefined) {
      return [...(this.handlers.get(namespace) ?? [])];
    }
    return Array.from(this.handlers.values()).flat();
  }

  remove(namespace: string, handler: BaseHookCallback<unknown, unknown>): boolean {
    const list = this.handlers.get(namespace);
    if (!list) {
      return false;
    }
    const remaining = list.filter((entry) => entry.handler !== handler);
    if (remaining.length === list.length) {
      return false;
    }
    if (remaining.length === 0) {
      this.handlers.delete(namespace);
    } else {
      this.handlers.set(namespace, remaining);
    }
    return true;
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
