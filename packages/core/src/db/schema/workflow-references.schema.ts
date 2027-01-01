import { index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { contents } from "./contents.ts";
import { media } from "./media.ts";
import { users } from "./users.ts";

export const WorkflowReferencesSchema = pgTable(
  "workflow_references",
  {
    id: uuid("id").primaryKey(),
    contentId: uuid("content_id")
      .notNull()
      .references(() => contents.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    url: text("url"),
    mediaId: uuid("media_id").references(() => media.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    note: text("note").notNull(),
    source: text("source").notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull()
  },
  (table) => [
    index("idx_workflow_references_content").on(table.contentId, table.createdAt.asc())
  ]
);
