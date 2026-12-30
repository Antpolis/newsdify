import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";
import {
  ModuleLockedError,
  ModuleNotFoundError,
  type CoreModuleDefinition,
  type SiteConfig
} from "../src/interfaces/index.js";
import { BUILT_IN_MODULES, ModuleManager, type ModuleSettingsStore } from "../src/modules/index.js";

function createTestModule(id: string, name = `Module ${id}`): CoreModuleDefinition {
  return {
    id,
    name,
    description: `Test module ${id}`,
    version: "1.0.0",
    setup: () => {}
  };
}

function createMockSettingsRepo(initialData: Record<string, unknown> | null = null): {
  repo: ModuleSettingsStore;
  getCalls: string[];
  upsertCalls: Array<{ namespace: string; data: Record<string, unknown> }>;
  setNextUpsertError: (err: Error | null) => void;
} {
  let store = initialData;
  let nextUpsertError: Error | null = null;
  const getCalls: string[] = [];
  const upsertCalls: Array<{ namespace: string; data: Record<string, unknown> }> = [];

  return {
    repo: {
      async getByNamespace(namespace: string) {
        getCalls.push(namespace);
        return store;
      },
      async upsertNamespace(namespace: string, data: Record<string, unknown>) {
        upsertCalls.push({ namespace, data });
        if (nextUpsertError) {
          const err = nextUpsertError;
          nextUpsertError = null;
          throw err;
        }
        store = data;
        return data;
      }
    },
    getCalls,
    upsertCalls,
    setNextUpsertError(err: Error | null) {
      nextUpsertError = err;
    }
  };
}

describe("ModuleManager", () => {
  it("exports an empty BUILT_IN_MODULES array by default", () => {
    assert.ok(Array.isArray(BUILT_IN_MODULES));
    assert.equal(BUILT_IN_MODULES.length, 0);
  });

  it("defaults modules to disabled (false) with source 'default' when unconfigured", () => {
    const manager = new ModuleManager({
      modules: [createTestModule("seo")],
      siteConfig: {}
    });

    assert.equal(manager.isModuleEnabled("seo"), false);
    assert.deepEqual(manager.getModuleState("seo"), {
      id: "seo",
      name: "Module seo",
      description: "Test module seo",
      version: "1.0.0",
      enabled: false,
      source: "default",
      lockedByConfig: false
    });
    assert.equal(manager.isModuleEnabled("unknown"), false);
    assert.equal(manager.getModuleState("unknown"), undefined);
  });

  it("rejects invalid module IDs and duplicate module IDs", () => {
    assert.throws(
      () =>
        new ModuleManager({
          modules: [createTestModule("Invalid_ID")],
          siteConfig: {}
        }),
      /Invalid module id/i
    );

    assert.throws(
      () =>
        new ModuleManager({
          modules: [createTestModule("seo"), createTestModule("seo")],
          siteConfig: {}
        }),
      /Duplicate module id/i
    );
  });

  it("ignores unknown module IDs in siteConfig and database settings", async () => {
    const mock = createMockSettingsRepo({
      unknownDb: { enabled: true },
      seo: { enabled: true }
    });
    const manager = new ModuleManager({
      modules: [createTestModule("seo")],
      siteConfig: {
        modules: {
          unknownConfig: { enabled: true }
        }
      },
      settingsRepo: mock.repo
    });

    await manager.loadFromDatabase();
    assert.equal(manager.listModules().length, 1);
    assert.equal(manager.isModuleEnabled("seo"), true);
    assert.equal(manager.isModuleEnabled("unknownConfig"), false);
    assert.equal(manager.isModuleEnabled("unknownDb"), false);
  });

  it("enforces activation precedence: config explicit boolean > settings > default false", async () => {
    const mock = createMockSettingsRepo({
      "cfg-true": { enabled: false },
      "cfg-false": { enabled: true },
      "cfg-undef": { enabled: true },
      "cfg-null": { enabled: true },
      "db-false": { enabled: false }
    });

    const siteConfig: SiteConfig = {
      modules: {
        "cfg-true": { enabled: true },
        "cfg-false": { enabled: false },
        "cfg-undef": { enabled: undefined },
        "cfg-null": { enabled: null }
      }
    };

    const manager = new ModuleManager({
      modules: [
        createTestModule("cfg-true"),
        createTestModule("cfg-false"),
        createTestModule("cfg-undef"),
        createTestModule("cfg-null"),
        createTestModule("db-false"),
        createTestModule("unset")
      ],
      siteConfig,
      settingsRepo: mock.repo
    });

    await manager.loadFromDatabase();

    assert.deepEqual(mock.getCalls, ["modules"]);
    assert.equal(manager.getModuleState("cfg-true")?.enabled, true);
    assert.equal(manager.getModuleState("cfg-true")?.source, "config");
    assert.equal(manager.getModuleState("cfg-true")?.lockedByConfig, true);

    assert.equal(manager.getModuleState("cfg-false")?.enabled, false);
    assert.equal(manager.getModuleState("cfg-false")?.source, "config");
    assert.equal(manager.getModuleState("cfg-false")?.lockedByConfig, true);

    assert.equal(manager.getModuleState("cfg-undef")?.enabled, true);
    assert.equal(manager.getModuleState("cfg-undef")?.source, "settings");
    assert.equal(manager.getModuleState("cfg-undef")?.lockedByConfig, false);

    assert.equal(manager.getModuleState("cfg-null")?.enabled, true);
    assert.equal(manager.getModuleState("cfg-null")?.source, "settings");
    assert.equal(manager.getModuleState("cfg-null")?.lockedByConfig, false);

    assert.equal(manager.getModuleState("db-false")?.enabled, false);
    assert.equal(manager.getModuleState("db-false")?.source, "settings");
    assert.equal(manager.getModuleState("db-false")?.lockedByConfig, false);

    assert.equal(manager.getModuleState("unset")?.enabled, false);
    assert.equal(manager.getModuleState("unset")?.source, "default");
    assert.equal(manager.getModuleState("unset")?.lockedByConfig, false);
  });

  it("throws ModuleNotFoundError when toggling an unknown module", async () => {
    const mock = createMockSettingsRepo();
    const manager = new ModuleManager({
      modules: [createTestModule("seo")],
      siteConfig: {},
      settingsRepo: mock.repo
    });

    await assert.rejects(
      () => manager.setModuleEnabled("missing", true),
      (err) => err instanceof ModuleNotFoundError && err.moduleId === "missing"
    );
    assert.equal(mock.upsertCalls.length, 0);
  });

  it("throws ModuleLockedError when toggling a config-locked module", async () => {
    const mock = createMockSettingsRepo();
    const manager = new ModuleManager({
      modules: [createTestModule("seo")],
      siteConfig: { modules: { seo: { enabled: false } } },
      settingsRepo: mock.repo
    });

    await assert.rejects(
      () => manager.setModuleEnabled("seo", true),
      (err) => err instanceof ModuleLockedError && err.moduleId === "seo"
    );
    assert.equal(manager.isModuleEnabled("seo"), false);
    assert.equal(mock.upsertCalls.length, 0);
  });

  it("persists to DB before updating in-memory state and rolls back on write error", async () => {
    const mock = createMockSettingsRepo({ seo: { enabled: false }, other: { enabled: true } });
    const manager = new ModuleManager({
      modules: [createTestModule("seo")],
      siteConfig: {},
      settingsRepo: mock.repo
    });

    await manager.loadFromDatabase();
    assert.equal(manager.isModuleEnabled("seo"), false);

    mock.setNextUpsertError(new Error("DB write failed"));
    await assert.rejects(() => manager.setModuleEnabled("seo", true), /DB write failed/);
    assert.equal(manager.isModuleEnabled("seo"), false);

    const updated = await manager.setModuleEnabled("seo", true);
    assert.equal(updated.id, "seo");
    assert.equal(updated.enabled, true);
    assert.equal(updated.source, "settings");
    assert.equal(updated.lockedByConfig, false);
    assert.equal(manager.isModuleEnabled("seo"), true);
    assert.deepEqual(mock.upsertCalls.at(-1), {
      namespace: "modules",
      data: {
        seo: { enabled: true },
        other: { enabled: true }
      }
    });
  });

  it("loads safely as a no-op when settingsRepo is absent", async () => {
    const manager = new ModuleManager({
      modules: [createTestModule("seo")],
      siteConfig: {}
    });

    await manager.loadFromDatabase();
    await assert.rejects(() => manager.setModuleEnabled("seo", true), /database unavailable/i);
  });

  it("ships starter site/newsdify.config.json with modules.seo.enabled = true", () => {
    const configPath = resolve(process.cwd(), "../../site/newsdify.config.json");
    const raw = readFileSync(configPath, "utf8");
    const config = JSON.parse(raw) as SiteConfig;

    assert.equal(config.modules?.seo?.enabled, true);
  });
});
