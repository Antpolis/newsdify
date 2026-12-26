import { index, jsonb, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { contents } from "./contents.ts";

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
