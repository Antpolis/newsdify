import { Service } from "@tsed/di";
import {
  BaseHook,
  type BaseHookCallback,
  type HookErrorHandler,
  type RegisteredHookHandler
} from "./base.hook.ts";

export type { HookErrorHandler };

export type EventCallback<T = unknown> = BaseHookCallback<T, void | null | undefined>;

@Service()
export class EventHook extends BaseHook {
  private static readonly eventHandlers = new Map<string, RegisteredHookHandler[]>();
  protected override readonly handlers = EventHook.eventHandlers;
  register<T = unknown>(
    namespace: string,
    handler: EventCallback<T>,
    sourceId = "core",
    order = 10
  ): void {
    this.addHandler(namespace, handler as BaseHookCallback<unknown, unknown>, sourceId, order);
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
}
