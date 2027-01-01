import { index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { contents } from "./contents.ts";
import { users } from "./users.ts";

export const WorkflowAuditLogsSchema = pgTable(
  "workflow_audit_logs",
  {
    id: uuid("id").primaryKey(),
    contentId: uuid("content_id")
      .notNull()
      .references(() => contents.id, { onDelete: "cascade" }),
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    actorType: text("actor_type").notNull(),
    action: text("action").notNull(),
    fromStatus: text("from_status"),
    toStatus: text("to_status"),
    metadata: jsonb("metadata").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull()
  },
  (table) => [
    index("idx_workflow_audit_content_created").on(table.contentId, table.createdAt.desc())
  ]
);
