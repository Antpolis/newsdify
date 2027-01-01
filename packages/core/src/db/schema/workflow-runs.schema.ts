import { index, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { contents } from "./contents.ts";
import { users } from "./users.ts";
import { WorkflowDefinitionsSchema } from "./workflow-definitions.schema.ts";

export const WorkflowRunsSchema = pgTable(
  "workflow_runs",
  {
    id: uuid("id").primaryKey(),
    definitionId: uuid("definition_id").references(() => WorkflowDefinitionsSchema.id, {
      onDelete: "set null"
    }),
    definitionVersion: integer("definition_version").notNull(),
    graphSnapshot: jsonb("graph_snapshot").notNull(),
    triggerSource: text("trigger_source").notNull(),
    dedupeKey: text("dedupe_key").unique("uq_workflow_runs_dedupe_key"),
    status: text("status").notNull(),
    currentNodeId: text("current_node_id"),
    context: jsonb("context").notNull(),
    contentId: uuid("content_id").references(() => contents.id, { onDelete: "set null" }),
    assignedTo: uuid("assigned_to").references(() => users.id, { onDelete: "set null" }),
    stepCount: integer("step_count").notNull(),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true })
  },
  (table) => [
    index("idx_workflow_runs_status_updated").on(table.status, table.updatedAt.desc()),
    index("idx_workflow_runs_assigned").on(table.assignedTo, table.status)
  ]
);
