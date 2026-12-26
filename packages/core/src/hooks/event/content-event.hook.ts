import { Service } from "@tsed/di";
import { EventHook, type EventCallback } from "../event.hook.ts";

export interface ContentMutationEventPayload {
  content: Record<string, unknown>;
  actorId: string;
}

export interface ContentDeletedEventPayload {
  contentId: string;
  type: string;
  actorId: string;
}

export const CONTENT_CREATED_EVENT = "content.created" as const;
export const CONTENT_UPDATED_EVENT = "content.updated" as const;
export const CONTENT_DELETED_EVENT = "content.deleted" as const;

@Service()
export class ContentEventHook extends EventHook {
  static readonly NAMESPACE = "content" as const;

  registerCreated(
    handler: EventCallback<ContentMutationEventPayload>,
    sourceId = "core",
    order = 10
  ): void {
    this.register(CONTENT_CREATED_EVENT, handler, sourceId, order);
  }

  created(payload: ContentMutationEventPayload): Promise<void> {
    return this.emit(CONTENT_CREATED_EVENT, payload);
  }

  registerUpdated(
    handler: EventCallback<ContentMutationEventPayload>,
    sourceId = "core",
    order = 10
  ): void {
    this.register(CONTENT_UPDATED_EVENT, handler, sourceId, order);
  }

  updated(payload: ContentMutationEventPayload): Promise<void> {
    return this.emit(CONTENT_UPDATED_EVENT, payload);
  }

  registerDeleted(
    handler: EventCallback<ContentDeletedEventPayload>,
    sourceId = "core",
    order = 10
  ): void {
    this.register(CONTENT_DELETED_EVENT, handler, sourceId, order);
  }

  deleted(payload: ContentDeletedEventPayload): Promise<void> {
    return this.emit(CONTENT_DELETED_EVENT, payload);
  }
}
