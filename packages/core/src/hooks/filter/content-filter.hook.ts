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

export interface MetadataOption {
  readonly name: string;
  readonly label: string;
  readonly pluralLabel?: string;
  readonly description?: string;
}

export const DEFAULT_CONTENT_TYPES: readonly MetadataOption[] = [
  { name: "article", label: "Article", pluralLabel: "Articles" },
  { name: "page", label: "Page", pluralLabel: "Pages" }
];

export const DEFAULT_CONTENT_STATUSES: readonly MetadataOption[] = [
  { name: "draft", label: "Draft" },
  { name: "published", label: "Published" }
];

export const CONTENT_TYPES_FILTER = "content.types" as const;
export const CONTENT_STATUSES_FILTER = "content.statuses" as const;
export const CONTENT_BODY_HTML_FILTER = "content.bodyHtml" as const;
export const CONTENT_BEFORE_CREATE_FILTER = "content.beforeCreate" as const;
export const CONTENT_BEFORE_UPDATE_FILTER = "content.beforeUpdate" as const;

@Service()
export class ContentFilterHook extends FilterHook {
  static readonly NAMESPACE = "content" as const;

  registerTypes(
    handler: FilterCallback<MetadataOption[]>,
    sourceId = "core",
    order = 10
  ): void {
    this.register(CONTENT_TYPES_FILTER, handler, sourceId, order);
  }

  getTypes(): Promise<MetadataOption[]> {
    return this.apply(CONTENT_TYPES_FILTER, [...DEFAULT_CONTENT_TYPES]);
  }

  registerStatuses(
    handler: FilterCallback<MetadataOption[]>,
    sourceId = "core",
    order = 10
  ): void {
    this.register(CONTENT_STATUSES_FILTER, handler, sourceId, order);
  }

  getStatuses(): Promise<MetadataOption[]> {
    return this.apply(CONTENT_STATUSES_FILTER, [...DEFAULT_CONTENT_STATUSES]);
  }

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
