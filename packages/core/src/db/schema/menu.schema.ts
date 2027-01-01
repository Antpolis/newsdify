import { index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import type { MenuItemDto } from "../../dto/menu.dto.ts";

export const MenusSchema = pgTable(
  "menus",
  {
    id: uuid("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    description: text("description").notNull(),
    lang: text("lang"),
    items: jsonb("items").$type<MenuItemDto[]>().notNull(),
    metadata: jsonb("metadata").$type<Record<string, Record<string, unknown>>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull()
  },
  (table) => [index("idx_menus_lang").on(table.lang)]
);
