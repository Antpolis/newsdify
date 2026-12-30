import { appendManifestEntry } from "./manifest.ts";

export interface WpTerm {
  id: number;
  name: string;
  slug: string;
  description?: string;
  parent?: number;
  link?: string;
}

export interface NewsdifyTerm {
  id: string;
  taxonomy: string;
  name: string;
  slug: string;
  description?: string | null;
  parentId?: string | null;
}

export interface TaxonomyWpClient {
  getAll<T>(endpoint: string, query?: Record<string, string | number | undefined>): Promise<T[]>;
}

export interface TaxonomyNewsdifyClient {
  get<T>(apiPath: string): Promise<{ status: number; data: T }>;
  post<T>(apiPath: string, body?: unknown): Promise<{ status: number; data: T }>;
}

export interface TaxonomyMigrationOptions {
  manifestPath: string;
}

export interface TaxonomyMigrationResult {
  categoryIdMap: Map<number, string>;
  tagIdMap: Map<number, string>;
  termIdMap: Map<number, string>;
  created: number;
  reused: number;
}

/**
 * Sorts categories so parents appear before their children.
 * Handles multi-level nesting, orphan parent IDs (treated as roots),
 * and cyclic parent references without looping infinitely.
 */
export function sortCategoriesTopologically(categories: WpTerm[]): WpTerm[] {
  const byId = new Map<number, WpTerm>();
  for (const cat of categories) {
    byId.set(cat.id, cat);
  }

  const visited = new Set<number>();
  const visiting = new Set<number>();
  const ordered: WpTerm[] = [];

  const visit = (term: WpTerm): void => {
    if (visited.has(term.id) || visiting.has(term.id)) {
      return;
    }
    visiting.add(term.id);
    const parentId = term.parent ?? 0;
    if (parentId > 0 && parentId !== term.id) {
      const parent = byId.get(parentId);
      if (parent) {
        visit(parent);
      }
    }
    visiting.delete(term.id);
    visited.add(term.id);
    ordered.push(term);
  };

  for (const cat of categories) {
    visit(cat);
  }

  return ordered;
}

function termKey(taxonomy: string, slug: string): string {
  return `${taxonomy}:${slug.trim().toLowerCase()}`;
}

export async function migrateTaxonomies(
  wp: TaxonomyWpClient,
  newsdify: TaxonomyNewsdifyClient,
  options: TaxonomyMigrationOptions,
): Promise<TaxonomyMigrationResult> {
  const [rawCategories, wpTags] = await Promise.all([
    wp.getAll<WpTerm>("categories"),
    wp.getAll<WpTerm>("tags"),
  ]);

  const existingRes = await newsdify.get<{ terms?: NewsdifyTerm[] }>("/api/admin/terms");
  if (existingRes.status < 200 || existingRes.status >= 300) {
    throw new Error(`Failed to list Newsdify terms (${existingRes.status})`);
  }

  const existingByKey = new Map<string, NewsdifyTerm>();
  for (const term of existingRes.data?.terms ?? []) {
    if (term.taxonomy && term.slug) {
      existingByKey.set(termKey(term.taxonomy, term.slug), term);
    }
  }

  const categoryIdMap = new Map<number, string>();
  const tagIdMap = new Map<number, string>();
  const termIdMap = new Map<number, string>();
  let created = 0;
  let reused = 0;

  const sortedCategories = sortCategoriesTopologically(rawCategories);
  for (const cat of sortedCategories) {
    const key = termKey("category", cat.slug);
    const existing = existingByKey.get(key);
    if (existing) {
      categoryIdMap.set(cat.id, existing.id);
      termIdMap.set(cat.id, existing.id);
      reused += 1;
      appendManifestEntry(options.manifestPath, {
        timestamp: new Date().toISOString(),
        entityType: "term",
        action: "reused",
        wpId: cat.id,
        newsdifyId: existing.id,
        slug: cat.slug,
        url: cat.link ?? "",
      });
      continue;
    }

    const parentId = cat.parent && cat.parent > 0 ? categoryIdMap.get(cat.parent) : undefined;
    const payload: Record<string, unknown> = {
      taxonomy: "category",
      name: cat.name,
      slug: cat.slug,
      description: cat.description ?? "",
    };
    if (parentId) {
      payload.parentId = parentId;
    }

    const createRes = await newsdify.post<NewsdifyTerm>("/api/admin/terms", payload);
    if (createRes.status < 200 || createRes.status >= 300 || !createRes.data?.id) {
      throw new Error(
        `Failed to create Newsdify category for WP term ${cat.id} (${createRes.status})`,
      );
    }

    const createdTerm = createRes.data;
    existingByKey.set(key, createdTerm);
    categoryIdMap.set(cat.id, createdTerm.id);
    termIdMap.set(cat.id, createdTerm.id);
    created += 1;
    appendManifestEntry(options.manifestPath, {
      timestamp: new Date().toISOString(),
      entityType: "term",
      action: "created",
      wpId: cat.id,
      newsdifyId: createdTerm.id,
      slug: cat.slug,
      url: cat.link ?? "",
    });
  }

  for (const tag of wpTags) {
    const key = termKey("tag", tag.slug);
    const existing = existingByKey.get(key);
    if (existing) {
      tagIdMap.set(tag.id, existing.id);
      termIdMap.set(tag.id, existing.id);
      reused += 1;
      appendManifestEntry(options.manifestPath, {
        timestamp: new Date().toISOString(),
        entityType: "term",
        action: "reused",
        wpId: tag.id,
        newsdifyId: existing.id,
        slug: tag.slug,
        url: tag.link ?? "",
      });
      continue;
    }

    const createRes = await newsdify.post<NewsdifyTerm>("/api/admin/terms", {
      taxonomy: "tag",
      name: tag.name,
      slug: tag.slug,
      description: tag.description ?? "",
    });
    if (createRes.status < 200 || createRes.status >= 300 || !createRes.data?.id) {
      throw new Error(`Failed to create Newsdify tag for WP term ${tag.id} (${createRes.status})`);
    }

    const createdTerm = createRes.data;
    existingByKey.set(key, createdTerm);
    tagIdMap.set(tag.id, createdTerm.id);
    termIdMap.set(tag.id, createdTerm.id);
    created += 1;
    appendManifestEntry(options.manifestPath, {
      timestamp: new Date().toISOString(),
      entityType: "term",
      action: "created",
      wpId: tag.id,
      newsdifyId: createdTerm.id,
      slug: tag.slug,
      url: tag.link ?? "",
    });
  }

  return { categoryIdMap, tagIdMap, termIdMap, created, reused };
}
