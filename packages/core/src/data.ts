import { randomUUID } from "node:crypto";
import type { DataRecord, ScopedDataStore } from "@newsdify/sdk";

export class PermissionError extends Error {
  constructor(
    public readonly pluginId: string,
    message: string
  ) {
    super(`[plugin:${pluginId}] Permission denied: ${message}`);
    this.name = "PermissionError";
  }
}

export class CoreDataStore {
  private readonly collections = new Map<string, DataRecord[]>();

  async find(collection: string): Promise<DataRecord[]> {
    return [...(this.collections.get(collection) ?? [])];
  }

  async insert(
    collection: string,
    record: Omit<DataRecord, "id">
  ): Promise<DataRecord> {
    const list = this.collections.get(collection) ?? [];
    const created: DataRecord = { id: randomUUID(), ...record };
    list.push(created);
    this.collections.set(collection, list);
    return created;
  }

  createScoped(pluginId: string, allowedCollections: string[]): ScopedDataStore {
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
        return this.find(collection);
      },
      insert: async (collection, record) => {
        assertAllowed(collection);
        return this.insert(collection, record);
      }
    };
  }
}
