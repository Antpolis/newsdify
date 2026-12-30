import { type AnyPgColumn, index, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { media } from "./media.ts";

export const terms = pgTable(
  "terms",
  {
    id: uuid("id").primaryKey(),
    taxonomy: text("taxonomy").notNull(),
    locale: text("locale").notNull(),
    translationGroupId: uuid("translation_group_id"),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull(),
    parentId: uuid("parent_id").references((): AnyPgColumn => terms.id, { onDelete: "set null" }),
    coverMediaId: uuid("cover_media_id").references(() => media.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull()
  },
  (table) => [
    unique("terms_taxonomy_locale_slug_unique").on(table.taxonomy, table.locale, table.slug),
    index("idx_terms_translation_group").on(table.translationGroupId),
    index("idx_terms_taxonomy_locale").on(table.taxonomy, table.locale)
  ]
);
