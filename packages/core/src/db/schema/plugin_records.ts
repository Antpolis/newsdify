import { index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const plugin_records = pgTable(
  "plugin_records",
  {
    id: uuid("id").primaryKey(),
    pluginId: text("plugin_id").notNull(),
    collection: text("collection").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull()
  },
  (table) => [
    index("idx_plugin_records_scope").on(table.pluginId, table.collection),
    index("idx_plugin_records_data").using("gin", table.data.op("jsonb_path_ops"))
  ]
);
