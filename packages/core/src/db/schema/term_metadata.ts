import { index, jsonb, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { terms } from "./terms.ts";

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
