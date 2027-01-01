import { index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { contents } from "./contents.ts";

export const WorkflowNotificationsSchema = pgTable(
  "workflow_notifications",
  {
    id: uuid("id").primaryKey(),
    contentId: uuid("content_id").references(() => contents.id, { onDelete: "set null" }),
    eventType: text("event_type").notNull(),
    recipientEmail: text("recipient_email").notNull(),
    subject: text("subject").notNull(),
    bodyText: text("body_text").notNull(),
    status: text("status").notNull(),
    attempts: integer("attempts").notNull(),
    maxAttempts: integer("max_attempts").notNull(),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull(),
    lastError: text("last_error"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull()
  },
  (table) => [
    index("idx_workflow_notifications_dispatch").on(table.status, table.nextAttemptAt.asc())
  ]
);
