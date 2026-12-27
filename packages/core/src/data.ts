import { randomUUID } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { DataRecord, ScopedDataStore } from "./interfaces/index.js";
import { plugin_records, type schema } from "./db/schema/index.ts";

export class PermissionError extends Error {
  constructor(
    public readonly pluginId: string,
    message: string
  ) {
    super(`[plugin:${pluginId}] Permission denied: ${message}`);
    this.name = "PermissionError";
  }
}

export interface PluginDataStore {
  find(pluginId: string, collection: string): Promise<DataRecord[]>;
  insert(
    pluginId: string,
    collection: string,
    record: Omit<DataRecord, "id">
  ): Promise<DataRecord>;
  createScoped(pluginId: string, allowedCollections: string[]): ScopedDataStore;
}

function createScopedDataStore(
  store: PluginDataStore,
  pluginId: string,
  allowedCollections: string[]
): ScopedDataStore {
  const allowed = new Set(allowedCollections);
  const assertAllowed = (collection: string) => {
    if (!allowed.has(collection)) {
      throw new PermissionError(
        pluginId,
        `collection "${collection}" is not declared in plugin.json`
      );
    }
  };

  return {
    find: async (collection) => {
      assertAllowed(collection);
      return store.find(pluginId, collection);
    },
    insert: async (collection, record) => {
      assertAllowed(collection);
      return store.insert(pluginId, collection, record);
    }
  };
}

export class InMemoryDataStore implements PluginDataStore {
  private readonly plugins = new Map<string, Map<string, DataRecord[]>>();

  async find(pluginId: string, collection: string): Promise<DataRecord[]> {
    const collections = this.plugins.get(pluginId);
    if (!collections) return [];
    return [...(collections.get(collection) ?? [])];
  }

  async insert(
    pluginId: string,
    collection: string,
    record: Omit<DataRecord, "id">
  ): Promise<DataRecord> {
    let collections = this.plugins.get(pluginId);
    if (!collections) {
      collections = new Map<string, DataRecord[]>();
      this.plugins.set(pluginId, collections);
    }

    const list = collections.get(collection) ?? [];
    const created: DataRecord = {
      ...(record as Record<string, unknown>),
      id: randomUUID()
    };
    list.push(created);
    collections.set(collection, list);
    return created;
  }

  createScoped(pluginId: string, allowedCollections: string[]): ScopedDataStore {
    return createScopedDataStore(this, pluginId, allowedCollections);
  }
}

export { InMemoryDataStore as CoreDataStore };

export class PostgresDataStore implements PluginDataStore {
  constructor(private readonly db: NodePgDatabase<typeof schema>) {}

  async find(pluginId: string, collection: string): Promise<DataRecord[]> {
    const rows = await this.db
      .select({
        id: plugin_records.id,
        data: plugin_records.data
      })
      .from(plugin_records)
      .where(
        and(
          eq(plugin_records.pluginId, pluginId),
          eq(plugin_records.collection, collection)
        )
      )
      .orderBy(asc(plugin_records.createdAt));

    return rows.map((row) => ({
      ...(row.data as Record<string, unknown>),
      id: row.id
    }));
  }

  async insert(
    pluginId: string,
    collection: string,
    record: Omit<DataRecord, "id">
  ): Promise<DataRecord> {
    const id = randomUUID();
    const now = new Date();
    const payload = record as Record<string, unknown>;

    const [inserted] = await this.db
      .insert(plugin_records)
      .values({
        id,
        pluginId,
        collection,
        data: payload,
        createdAt: now,
        updatedAt: now
      })
      .returning({
        id: plugin_records.id,
        data: plugin_records.data
      });

    return {
      ...(inserted.data as Record<string, unknown>),
      id: inserted.id
    };
  }

  createScoped(pluginId: string, allowedCollections: string[]): ScopedDataStore {
    return createScopedDataStore(this, pluginId, allowedCollections);
  }
}
