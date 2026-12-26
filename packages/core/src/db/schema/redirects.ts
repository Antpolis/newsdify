import { pgTable, smallint, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const redirects = pgTable("redirects", {
  id: uuid("id").primaryKey(),
  fromPath: text("from_path").notNull().unique(),
  toPath: text("to_path").notNull(),
  statusCode: smallint("status_code").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull()
});
