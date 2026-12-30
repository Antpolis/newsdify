import fs from "node:fs";
import path from "node:path";
import { WpClient } from "./wp-client.ts";

export interface WpInventory {
  generatedAt: string;
  sourceUrl: string;
  counts: {
    authors: number;
    categories: number;
    tags: number;
    posts: number;
    pages: number;
  };
  authors: unknown[];
  categories: unknown[];
  tags: unknown[];
  posts: unknown[];
  pages: unknown[];
}

const ALL_STATUSES = "publish,draft,private,pending,future";

export async function exportInventory(
  wpClient: WpClient,
  sourceUrl: string,
  outPath = path.resolve(process.cwd(), "migration-state", "inventory.json"),
): Promise<WpInventory> {
  const [authors, categories, tags, posts, pages] = await Promise.all([
    wpClient.getAll("users"),
    wpClient.getAll("categories"),
    wpClient.getAll("tags"),
    wpClient.getAll("posts", { status: ALL_STATUSES, context: "edit" }),
    wpClient.getAll("pages", { status: ALL_STATUSES, context: "edit" }),
  ]);

  const inventory: WpInventory = {
    generatedAt: new Date().toISOString(),
    sourceUrl,
    counts: {
      authors: authors.length,
      categories: categories.length,
      tags: tags.length,
      posts: posts.length,
      pages: pages.length,
    },
    authors,
    categories,
    tags,
    posts,
    pages,
  };

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify(inventory, null, 2)}\n`, "utf8");
  return inventory;
}
