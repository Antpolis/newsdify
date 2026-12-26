import { Service } from "@tsed/di";
import { FilterHook, type FilterCallback } from "../filter.hook.ts";

export interface ContentBodyHtmlPayload {
  html: string;
  bodyText: string;
  format: "markdown" | "text" | "html";
  type: string;
}

export interface ContentSavePayload {
  type: string;
  title: string;
  slug: string;
  excerpt: string | null;
  body: string;
  bodyText: string;
  status: string;
  coverMediaId: string | null;
  terms?: Array<{ termId: string; isPrimary?: boolean }>;
  media?: Array<{ mediaId: string; role: string; position: number }>;
}

export const CONTENT_BODY_HTML_FILTER = "content.bodyHtml" as const;
export const CONTENT_BEFORE_CREATE_FILTER = "content.beforeCreate" as const;
export const CONTENT_BEFORE_UPDATE_FILTER = "content.beforeUpdate" as const;

@Service()
export class ContentFilterHook extends FilterHook {
  static readonly NAMESPACE = "content" as const;

  registerBodyHtml(
    handler: FilterCallback<ContentBodyHtmlPayload>,
    sourceId = "core",
    order = 10
  ): void {
    this.register(CONTENT_BODY_HTML_FILTER, handler, sourceId, order);
  }

  bodyHtml(payload: ContentBodyHtmlPayload): Promise<ContentBodyHtmlPayload> {
    return this.apply(CONTENT_BODY_HTML_FILTER, payload);
  }

  registerBeforeCreate(
    handler: FilterCallback<ContentSavePayload>,
    sourceId = "core",
    order = 10
  ): void {
    this.register(CONTENT_BEFORE_CREATE_FILTER, handler, sourceId, order);
  }

  beforeCreate(payload: ContentSavePayload): Promise<ContentSavePayload> {
    return this.apply(CONTENT_BEFORE_CREATE_FILTER, payload);
  }

  registerBeforeUpdate(
    handler: FilterCallback<Partial<ContentSavePayload>>,
    sourceId = "core",
    order = 10
  ): void {
    this.register(CONTENT_BEFORE_UPDATE_FILTER, handler, sourceId, order);
  }

  beforeUpdate(payload: Partial<ContentSavePayload>): Promise<Partial<ContentSavePayload>> {
    return this.apply(CONTENT_BEFORE_UPDATE_FILTER, payload);
  }
}
