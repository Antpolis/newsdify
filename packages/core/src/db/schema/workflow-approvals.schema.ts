import { index, integer, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { contents } from "./contents.ts";
import { users } from "./users.ts";

export const WorkflowApprovalsSchema = pgTable(
  "workflow_approvals",
  {
    id: uuid("id").primaryKey(),
    contentId: uuid("content_id")
      .notNull()
      .references(() => contents.id, { onDelete: "cascade" }),
    cycleNumber: integer("cycle_number").notNull(),
    approverId: uuid("approver_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    decision: text("decision").notNull(),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull()
  },
  (table) => [
    unique("uq_workflow_approvals_content_cycle_approver").on(
      table.contentId,
      table.cycleNumber,
      table.approverId
    ),
    index("idx_workflow_approvals_content_cycle").on(table.contentId, table.cycleNumber)
  ]
);
