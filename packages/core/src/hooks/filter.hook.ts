import { Service } from "@tsed/di";
import {
  BaseHook,
  type BaseHookCallback,
  type RegisteredHookHandler
} from "./base.hook.ts";

export type FilterCallback<TInput = unknown, TOutput = TInput> = BaseHookCallback<TInput, TOutput>;

@Service()
export class FilterHook extends BaseHook {
  private static readonly filterHandlers = new Map<string, RegisteredHookHandler[]>();
  protected override readonly handlers = FilterHook.filterHandlers;
  register<TInput = unknown, TOutput = TInput>(
    namespace: string,
    handler: FilterCallback<TInput, TOutput>,
    sourceId = "core",
    order = 10
  ): void {
    this.addHandler(namespace, handler as BaseHookCallback<unknown, unknown>, sourceId, order);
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
}
