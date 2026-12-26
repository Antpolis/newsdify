import type { EventHook, FilterHook } from "@newsdify/sdk";

export interface AuthLoggedInPayload {
  userId: string;
  email: string;
  role: string;
  ipAddress: string | null;
}

export interface AuthLoggedOutPayload {
  userId: string;
  sessionId: string;
}

export interface TermSavePayload {
  taxonomy: string;
  name: string;
  slug: string;
  description: string | null;
  parentId: string | null;
  coverMediaId: string | null;
}

export interface TermMutationEventPayload {
  term: Record<string, unknown>;
  actorId: string;
}

export interface TermDeletedEventPayload {
  termId: string;
  taxonomy: string;
  actorId: string;
}

export interface MediaBeforeUploadPayload {
  alt: string | null;
  mimeType: string;
  sizeBytes: number;
  termIds: string[];
}

export interface MediaUploadedEventPayload {
  media: Record<string, unknown>;
  actorId: string;
}

export interface MediaDeletedEventPayload {
  mediaId: string;
  path: string;
  actorId: string;
}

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

export interface ContentMutationEventPayload {
  content: Record<string, unknown>;
  actorId: string;
}

export interface ContentDeletedEventPayload {
  contentId: string;
  type: string;
  actorId: string;
}

function eventHook<TInput>(name: string): EventHook<TInput> {
  return { name, kind: "event" } as EventHook<TInput>;
}

function filterHook<TInput, TOutput = TInput>(name: string): FilterHook<TInput, TOutput> {
  return { name, kind: "filter" } as FilterHook<TInput, TOutput>;
}

export const ADMIN_HOOKS = {
  authLoggedIn: eventHook<AuthLoggedInPayload>("auth.loggedIn"),
  authLoggedOut: eventHook<AuthLoggedOutPayload>("auth.loggedOut"),
  termBeforeSave: filterHook<TermSavePayload>("term.beforeSave"),
  termCreated: eventHook<TermMutationEventPayload>("term.created"),
  termUpdated: eventHook<TermMutationEventPayload>("term.updated"),
  termDeleted: eventHook<TermDeletedEventPayload>("term.deleted"),
  mediaBeforeUpload: filterHook<MediaBeforeUploadPayload>("media.beforeUpload"),
  mediaUploaded: eventHook<MediaUploadedEventPayload>("media.uploaded"),
  mediaDeleted: eventHook<MediaDeletedEventPayload>("media.deleted"),
  contentBodyHtml: filterHook<ContentBodyHtmlPayload>("content.bodyHtml"),
  contentBeforeCreate: filterHook<ContentSavePayload>("content.beforeCreate"),
  contentBeforeUpdate: filterHook<Partial<ContentSavePayload>>("content.beforeUpdate"),
  contentCreated: eventHook<ContentMutationEventPayload>("content.created"),
  contentUpdated: eventHook<ContentMutationEventPayload>("content.updated"),
  contentDeleted: eventHook<ContentDeletedEventPayload>("content.deleted")
} as const;
