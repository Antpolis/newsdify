import { type AnyPgColumn, index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { contents } from "./contents.ts";
import { users } from "./users.ts";

export const WorkflowCommentsSchema = pgTable(
  "workflow_comments",
  {
    id: uuid("id").primaryKey(),
    contentId: uuid("content_id")
      .notNull()
      .references(() => contents.id, { onDelete: "cascade" }),
    parentId: uuid("parent_id").references((): AnyPgColumn => WorkflowCommentsSchema.id, {
      onDelete: "cascade"
    }),
    authorId: uuid("author_id").references(() => users.id, { onDelete: "set null" }),
    kind: text("kind").notNull(),
    body: text("body").notNull(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedBy: uuid("resolved_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull()
  },
  (table) => [
    index("idx_workflow_comments_content_created").on(table.contentId, table.createdAt.asc())
  ]
);
