export interface RegistryEntry {
  readonly name: string;
  readonly label: string;
  readonly description?: string;
}

export interface ExtensibleRegistry<T extends RegistryEntry = RegistryEntry> {
  register(entry: T): void;
  has(name: string): boolean;
  get(name: string): T | undefined;
  list(): T[];
}

export function createRegistry<T extends RegistryEntry>(
  initialEntries: readonly T[] = []
): ExtensibleRegistry<T> {
  const entries = new Map<string, T>();
  for (const entry of initialEntries) {
    entries.set(entry.name, entry);
  }

  return {
    register(entry: T): void {
      entries.set(entry.name, entry);
    },
    has(name: string): boolean {
      return entries.has(name);
    },
    get(name: string): T | undefined {
      return entries.get(name);
    },
    list(): T[] {
      return Array.from(entries.values());
    }
  };
}

export const contentTypeRegistry = createRegistry([
  { name: "article", label: "Article" },
  { name: "page", label: "Page" }
]);

export const contentStatusRegistry = createRegistry([
  { name: "draft", label: "Draft" },
  { name: "published", label: "Published" }
]);

export const termTaxonomyRegistry = createRegistry([
  { name: "category", label: "Category" },
  { name: "tag", label: "Tag" }
]);

export const userRoleRegistry = createRegistry([
  { name: "admin", label: "Administrator" },
  { name: "editor", label: "Editor" },
  { name: "author", label: "Author" }
]);
