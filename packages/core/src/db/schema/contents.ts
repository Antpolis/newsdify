import { type SQL, sql } from "drizzle-orm";
import { customType, index, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { media } from "./media.ts";
import { users } from "./users.ts";

const tsvector = customType<{ data: string }>({
  dataType() {
    return "tsvector";
  }
});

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
