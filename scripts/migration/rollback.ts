import { readManifest, type ManifestEntityType, type ManifestEntry } from "./manifest.ts";

export interface DeleteCapableClient {
  delete(apiPath: string): Promise<{ status: number }>;
}

export interface RollbackOptions {
  activeUserId?: string;
  filterUrl?: string;
}

export interface RollbackSummary {
  deleted: number;
  alreadyGone: number;
  skippedReused: number;
  skippedActiveUser: number;
  failed: number;
  errors: string[];
}

const ROLLBACK_ORDER: ManifestEntityType[] = ["content", "term", "media", "user"];

const ENDPOINT_BY_TYPE: Record<ManifestEntityType, string> = {
  content: "/api/admin/contents",
  term: "/api/admin/terms",
  media: "/api/admin/media",
  user: "/api/admin/users",
};

export async function rollbackEntries(
  entries: ManifestEntry[],
  client: DeleteCapableClient,
  options: RollbackOptions = {},
): Promise<RollbackSummary> {
  const summary: RollbackSummary = {
    deleted: 0,
    alreadyGone: 0,
    skippedReused: 0,
    skippedActiveUser: 0,
    failed: 0,
    errors: [],
  };

  const scoped = options.filterUrl
    ? entries.filter((entry) => entry.url === options.filterUrl)
    : entries;

  for (const entityType of ROLLBACK_ORDER) {
    const group = scoped.filter((entry) => entry.entityType === entityType).reverse();
    for (const entry of group) {
      if (entry.action !== "created") {
        summary.skippedReused += 1;
        continue;
      }
      if (entityType === "user" && options.activeUserId && entry.newsdifyId === options.activeUserId) {
        summary.skippedActiveUser += 1;
        continue;
      }

      const apiPath = `${ENDPOINT_BY_TYPE[entityType]}/${entry.newsdifyId}`;
      const res = await client.delete(apiPath);
      if (res.status === 404) {
        summary.alreadyGone += 1;
      } else if (res.status >= 200 && res.status < 300) {
        summary.deleted += 1;
      } else {
        summary.failed += 1;
        summary.errors.push(`DELETE ${apiPath} failed with status ${res.status}`);
      }
    }
  }

  return summary;
}

export async function rollbackManifestFile(
  manifestPath: string,
  client: DeleteCapableClient,
  options: RollbackOptions = {},
): Promise<RollbackSummary> {
  const entries = readManifest(manifestPath);
  return rollbackEntries(entries, client, options);
}
