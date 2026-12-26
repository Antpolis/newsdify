import { type SQL, sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uuid
} from "drizzle-orm/pg-core";

const tsvector = customType<{ data: string }>({
  dataType() {
    return "tsvector";
  }
});

// Core Entities

export const users = pgTable("users", {
  id: uuid("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  role: text("role").notNull(),
  passwordHash: text("password_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull()
});

export const user_sessions = pgTable(
  "user_sessions",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull()
  },
  (table) => [
    index("idx_user_sessions_user").on(table.userId),
    index("idx_user_sessions_expires").on(table.expiresAt)
  ]
);

export const user_tokens = pgTable(
  "user_tokens",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    name: text("name").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    scopes: jsonb("scopes").$type<string[]>().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull()
  },
  (table) => [
    index("idx_user_tokens_user_type").on(table.userId, table.type),
    index("idx_user_tokens_expires").on(table.expiresAt)
  ]
);

export const media = pgTable("media", {
  id: uuid("id").primaryKey(),
  path: text("path").notNull().unique(),
  mimeType: text("mime_type").notNull(),
  sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
  width: integer("width"),
  height: integer("height"),
  alt: text("alt").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull()
});

export const terms = pgTable(
  "terms",
  {
    id: uuid("id").primaryKey(),
    taxonomy: text("taxonomy").notNull(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull(),
    parentId: uuid("parent_id").references((): AnyPgColumn => terms.id, { onDelete: "set null" }),
    coverMediaId: uuid("cover_media_id").references(() => media.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull()
  },
  (table) => [unique("terms_taxonomy_slug_unique").on(table.taxonomy, table.slug)]
);

export const contents = pgTable(
  "contents",
  {
    id: uuid("id").primaryKey(),
    type: text("type").notNull(),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    excerpt: text("excerpt").notNull(),
    body: text("body").notNull(),
    bodyText: text("body_text").notNull(),
    searchVector: tsvector("search_vector").generatedAlwaysAs(
      (): SQL =>
        sql`setweight(to_tsvector('simple', coalesce(${contents.title}, '')), 'A') || setweight(to_tsvector('simple', coalesce(${contents.excerpt}, '')), 'B') || setweight(to_tsvector('simple', coalesce(${contents.bodyText}, '')), 'C')`
    ),
    status: text("status").notNull(),
    authorId: uuid("author_id").references(() => users.id, { onDelete: "set null" }),
    coverMediaId: uuid("cover_media_id").references(() => media.id, { onDelete: "set null" }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull()
  },
  (table) => [
    unique("contents_type_slug_unique").on(table.type, table.slug),
    index("idx_contents_search").using("gin", table.searchVector),
    index("idx_contents_status_published").on(table.type, table.status, table.publishedAt.desc())
  ]
);

// Namespaced Metadata & Relationships

export const content_metadata = pgTable(
  "content_metadata",
  {
    contentId: uuid("content_id")
      .notNull()
      .references(() => contents.id, { onDelete: "cascade" }),
    namespace: text("namespace").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull()
  },
  (table) => [
    primaryKey({ columns: [table.contentId, table.namespace] }),
    index("idx_content_metadata_ns").on(table.namespace)
  ]
);

export const term_metadata = pgTable(
  "term_metadata",
  {
    termId: uuid("term_id")
      .notNull()
      .references(() => terms.id, { onDelete: "cascade" }),
    namespace: text("namespace").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull()
  },
  (table) => [
    primaryKey({ columns: [table.termId, table.namespace] }),
    index("idx_term_metadata_ns").on(table.namespace)
  ]
);

export const content_terms = pgTable(
  "content_terms",
  {
    contentId: uuid("content_id")
      .notNull()
      .references(() => contents.id, { onDelete: "cascade" }),
    termId: uuid("term_id")
      .notNull()
      .references(() => terms.id, { onDelete: "cascade" }),
    isPrimary: boolean("is_primary").notNull()
  },
  (table) => [primaryKey({ columns: [table.contentId, table.termId] })]
);

export const content_media = pgTable(
  "content_media",
  {
    contentId: uuid("content_id")
      .notNull()
      .references(() => contents.id, { onDelete: "cascade" }),
    mediaId: uuid("media_id")
      .notNull()
      .references(() => media.id, { onDelete: "restrict" }),
    role: text("role").notNull(),
    position: integer("position").notNull()
  },
  (table) => [
    primaryKey({ columns: [table.contentId, table.mediaId, table.role] }),
    index("idx_content_media_media").on(table.mediaId)
  ]
);

export const media_terms = pgTable(
  "media_terms",
  {
    mediaId: uuid("media_id")
      .notNull()
      .references(() => media.id, { onDelete: "cascade" }),
    termId: uuid("term_id")
      .notNull()
      .references(() => terms.id, { onDelete: "cascade" })
  },
  (table) => [primaryKey({ columns: [table.mediaId, table.termId] })]
);

// Settings, Routing & Plugin Collections

export const settings = pgTable("settings", {
  namespace: text("namespace").primaryKey(),
  data: jsonb("data").$type<Record<string, unknown>>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull()
});

export const redirects = pgTable("redirects", {
  id: uuid("id").primaryKey(),
  fromPath: text("from_path").notNull().unique(),
  toPath: text("to_path").notNull(),
  statusCode: smallint("status_code").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull()
});

export const plugin_records = pgTable(
  "plugin_records",
  {
    id: uuid("id").primaryKey(),
    pluginId: text("plugin_id").notNull(),
    collection: text("collection").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull()
  },
  (table) => [
    index("idx_plugin_records_scope").on(table.pluginId, table.collection),
    index("idx_plugin_records_data").using("gin", table.data.op("jsonb_path_ops"))
  ]
);

export const schema = {
  users,
  user_sessions,
  user_tokens,
  media,
  terms,
  contents,
  content_metadata,
  term_metadata,
  content_terms,
  content_media,
  media_terms,
  settings,
  redirects,
  plugin_records
};
