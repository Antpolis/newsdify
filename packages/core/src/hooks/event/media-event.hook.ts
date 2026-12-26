import { Service } from "@tsed/di";
import { EventHook, type EventCallback } from "../event.hook.ts";

export interface MediaUploadedEventPayload {
  media: Record<string, unknown>;
  actorId: string;
}

export interface MediaDeletedEventPayload {
  mediaId: string;
  path: string;
  actorId: string;
}

export const MEDIA_BEFORE_UPLOAD_EVENT = "media.beforeUpload" as const;
export const MEDIA_AFTER_UPLOAD_EVENT = "media.afterUpload" as const;
export const MEDIA_BEFORE_DELETE_EVENT = "media.beforeDelete" as const;
export const MEDIA_AFTER_DELETE_EVENT = "media.afterDelete" as const;

export const MEDIA_UPLOADED_EVENT = MEDIA_AFTER_UPLOAD_EVENT;
export const MEDIA_DELETED_EVENT = MEDIA_AFTER_DELETE_EVENT;

@Service()
export class MediaEventHook extends EventHook {
  static readonly NAMESPACE = "media" as const;

  registerBeforeUpload(
    handler: EventCallback<MediaUploadedEventPayload>,
    sourceId = "core",
    order = 10
  ): void {
    this.register(MEDIA_BEFORE_UPLOAD_EVENT, handler, sourceId, order);
  }

  beforeUpload(): Promise<void> {
    return this.emit(MEDIA_BEFORE_UPLOAD_EVENT, undefined);
  }

  registerAfterUpload(
    handler: EventCallback<MediaUploadedEventPayload>,
    sourceId = "core",
    order = 10
  ): void {
    this.register(MEDIA_AFTER_UPLOAD_EVENT, handler, sourceId, order);
  }

  afterUpload(): Promise<void> {
    return this.emit(MEDIA_AFTER_UPLOAD_EVENT, undefined);
  }

  registerBeforeDelete(
    handler: EventCallback<MediaDeletedEventPayload>,
    sourceId = "core",
    order = 10
  ): void {
    this.register(MEDIA_BEFORE_DELETE_EVENT, handler, sourceId, order);
  }

  beforeDelete(): Promise<void> {
    return this.emit(MEDIA_BEFORE_DELETE_EVENT, undefined);
  }

  registerAfterDelete(
    handler: EventCallback<MediaDeletedEventPayload>,
    sourceId = "core",
    order = 10
  ): void {
    this.register(MEDIA_AFTER_DELETE_EVENT, handler, sourceId, order);
  }

  afterDelete(): Promise<void> {
    return this.emit(MEDIA_AFTER_DELETE_EVENT, undefined);
  }
}
