import { Service } from "@tsed/di";
import { FilterHook, type FilterCallback } from "../filter.hook.ts";

export interface MediaBeforeUploadPayload {
  alt: string | null;
  mimeType: string;
  sizeBytes: number;
  termIds: string[];
}

export const MEDIA_BEFORE_UPLOAD_FILTER = "media.beforeUpload" as const;

@Service()
export class MediaFilterHook extends FilterHook {
  static readonly NAMESPACE = "media" as const;

  registerBeforeUpload(
    handler: FilterCallback<MediaBeforeUploadPayload>,
    sourceId = "core",
    order = 10
  ): void {
    this.register(MEDIA_BEFORE_UPLOAD_FILTER, handler, sourceId, order);
  }

  beforeUpload(payload: MediaBeforeUploadPayload): Promise<MediaBeforeUploadPayload> {
    return this.apply(MEDIA_BEFORE_UPLOAD_FILTER, payload);
  }
}
