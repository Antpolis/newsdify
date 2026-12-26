import { pgTable, primaryKey, uuid } from "drizzle-orm/pg-core";
import { media } from "./media.ts";
import { terms } from "./terms.ts";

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
