import { Service } from "@tsed/di";
import { EventHook, type EventCallback } from "../event.hook.ts";

export interface TermMutationEventPayload {
  term: Record<string, unknown>;
  actorId: string;
}

export interface TermDeletedEventPayload {
  termId: string;
  taxonomy: string;
  actorId: string;
}

export const TERM_CREATED_EVENT = "term.created" as const;
export const TERM_UPDATED_EVENT = "term.updated" as const;
export const TERM_DELETED_EVENT = "term.deleted" as const;

@Service()
export class TermEventHook extends EventHook {
  static readonly NAMESPACE = "term" as const;

  registerCreated(
    handler: EventCallback<TermMutationEventPayload>,
    sourceId = "core",
    order = 10
  ): void {
    this.register(TERM_CREATED_EVENT, handler, sourceId, order);
  }

  created(payload: TermMutationEventPayload): Promise<void> {
    return this.emit(TERM_CREATED_EVENT, payload);
  }

  registerUpdated(
    handler: EventCallback<TermMutationEventPayload>,
    sourceId = "core",
    order = 10
  ): void {
    this.register(TERM_UPDATED_EVENT, handler, sourceId, order);
  }

  updated(payload: TermMutationEventPayload): Promise<void> {
    return this.emit(TERM_UPDATED_EVENT, payload);
  }

  registerDeleted(
    handler: EventCallback<TermDeletedEventPayload>,
    sourceId = "core",
    order = 10
  ): void {
    this.register(TERM_DELETED_EVENT, handler, sourceId, order);
  }

  deleted(payload: TermDeletedEventPayload): Promise<void> {
    return this.emit(TERM_DELETED_EVENT, payload);
  }
}
