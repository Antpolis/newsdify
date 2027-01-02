import { boolean, index, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./users.ts";

export const WorkflowDefinitionsSchema = pgTable(
  "workflow_definitions",
  {
    id: uuid("id").primaryKey(),
    slug: text("slug").notNull().unique("uq_workflow_definitions_slug"),
    name: text("name").notNull(),
    description: text("description").notNull(),
    isTemplate: boolean("is_template").notNull(),
    enabled: boolean("enabled").notNull(),
    version: integer("version").notNull(),
    graph: jsonb("graph").notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull()
  },
  (table) => [
    index("idx_workflow_definitions_enabled").on(table.enabled, table.isTemplate)
  ]
);
