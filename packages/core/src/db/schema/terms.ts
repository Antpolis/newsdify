import { type AnyPgColumn, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { media } from "./media.ts";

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
