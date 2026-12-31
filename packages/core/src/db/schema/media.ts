import { bigint, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const media = pgTable("media", {
  id: uuid("id").primaryKey(),
  path: text("path").notNull().unique(),
  mimeType: text("mime_type").notNull(),
  sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
  width: integer("width"),
  height: integer("height"),
  alt: text("alt").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull()
});
