import { index, integer, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { contents } from "./contents.ts";
import { media } from "./media.ts";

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
