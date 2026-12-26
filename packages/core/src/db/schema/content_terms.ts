import { boolean, pgTable, primaryKey, uuid } from "drizzle-orm/pg-core";
import { contents } from "./contents.ts";
import { terms } from "./terms.ts";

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
