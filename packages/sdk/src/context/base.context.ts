import type { EventCallback, FilterCallback } from "../hooks/index.ts";

export interface PluginLogger {
  info(msg: string, meta?: Record<string, unknown>): void;
  warn(msg: string, meta?: Record<string, unknown>): void;
  error(msg: string, meta?: Record<string, unknown>): void;
}

export interface BaseContext {
  events: {
    on<T = unknown>(event: string, handler: EventCallback<T>): void;
    emit<T = unknown>(event: string, payload: T): Promise<void>;
    list?(event?: string): Array<{ sourceId: string; order: number }>;
    remove?<T = unknown>(event: string, handler: EventCallback<T>, sourceId?: string): boolean;
  };
  filters: {
    register<T = unknown>(hook: string, handler: FilterCallback<T>): void;
    apply<T = unknown>(hook: string, initialValue: T): Promise<T>;
    list?(hook?: string): Array<{ sourceId: string; order: number }>;
    remove?<T = unknown>(hook: string, handler: FilterCallback<T>, sourceId?: string): boolean;
  };
  logger: PluginLogger;
}
