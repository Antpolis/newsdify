import {
  ModuleLockedError,
  ModuleNotFoundError,
  type CoreModuleDefinition,
  type CoreModuleState,
  type SiteConfig
} from "../interfaces/index.js";
import type { SettingsRepository } from "../repo/settings.repo.js";

export const MODULES_SETTINGS_NAMESPACE = "modules";

const MODULE_ID_PATTERN = /^[a-z0-9-]+$/;

export type ModuleSettingsStore = Pick<SettingsRepository, "getByNamespace" | "upsertNamespace">;

export interface ModuleManagerOptions {
  modules: readonly CoreModuleDefinition[];
  siteConfig: SiteConfig;
  settingsRepo?: ModuleSettingsStore;
  logger?: {
    warn?: (message: string, meta?: Record<string, unknown>) => void;
    error?: (message: string, meta?: Record<string, unknown>) => void;
  };
}

function readBooleanEnabled(entry: unknown): boolean | undefined {
  if (typeof entry !== "object" || entry === null) return undefined;
  const value = (entry as { enabled?: unknown }).enabled;
  return typeof value === "boolean" ? value : undefined;
}

export class ModuleManager {
  private readonly definitions = new Map<string, CoreModuleDefinition>();
  private readonly states = new Map<string, CoreModuleState>();
  private readonly siteConfig: SiteConfig;
  private readonly settingsRepo?: ModuleSettingsStore;
  private readonly logger?: ModuleManagerOptions["logger"];
  private dbSettings: Record<string, unknown> = {};

  constructor(options: ModuleManagerOptions) {
    this.siteConfig = options.siteConfig;
    this.settingsRepo = options.settingsRepo;
    this.logger = options.logger;

    for (const def of options.modules) {
      if (!MODULE_ID_PATTERN.test(def.id)) {
        throw new Error(`Invalid module id "${def.id}". Must match /^[a-z0-9-]+$/.`);
      }
      if (this.definitions.has(def.id)) {
        throw new Error(`Duplicate module id "${def.id}".`);
      }
      this.definitions.set(def.id, def);
      this.states.set(def.id, this.resolveModuleState(def, {}));
    }
  }

  private resolveModuleState(
    def: CoreModuleDefinition,
    persisted: Record<string, unknown>
  ): CoreModuleState {
    const configEnabled = readBooleanEnabled(this.siteConfig.modules?.[def.id]);
    if (configEnabled !== undefined) {
      return {
        id: def.id,
        name: def.name,
        description: def.description,
        version: def.version,
        enabled: configEnabled,
        source: "config",
        lockedByConfig: true
      };
    }

    const dbEnabled = readBooleanEnabled(persisted[def.id]);
    if (dbEnabled !== undefined) {
      return {
        id: def.id,
        name: def.name,
        description: def.description,
        version: def.version,
        enabled: dbEnabled,
        source: "settings",
        lockedByConfig: false
      };
    }

    return {
      id: def.id,
      name: def.name,
      description: def.description,
      version: def.version,
      enabled: false,
      source: "default",
      lockedByConfig: false
    };
  }

  async loadFromDatabase(): Promise<void> {
    if (!this.settingsRepo) return;
    try {
      const data = await this.settingsRepo.getByNamespace(MODULES_SETTINGS_NAMESPACE);
      this.dbSettings = data && typeof data === "object" ? { ...data } : {};
      for (const [id, def] of this.definitions) {
        this.states.set(id, this.resolveModuleState(def, this.dbSettings));
      }
    } catch (error) {
      this.logger?.error?.("Failed to load module settings from database", {
        namespace: MODULES_SETTINGS_NAMESPACE,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  isModuleEnabled(id: string): boolean {
    return this.states.get(id)?.enabled ?? false;
  }

  getModuleState(id: string): CoreModuleState | undefined {
    const state = this.states.get(id);
    return state ? { ...state } : undefined;
  }

  listModules(): CoreModuleState[] {
    return Array.from(this.states.values(), (state) => ({ ...state }));
  }

  async setModuleEnabled(id: string, enabled: boolean): Promise<CoreModuleState> {
    const state = this.states.get(id);
    if (!state) {
      throw new ModuleNotFoundError(id);
    }
    if (state.lockedByConfig) {
      throw new ModuleLockedError(id);
    }
    if (!this.settingsRepo) {
      throw new Error("Database unavailable: cannot persist module activation state");
    }

    const nextDbSettings: Record<string, unknown> = {
      ...this.dbSettings,
      [id]: { enabled }
    };
    await this.settingsRepo.upsertNamespace(MODULES_SETTINGS_NAMESPACE, nextDbSettings);

    this.dbSettings = nextDbSettings;
    const nextState: CoreModuleState = {
      ...state,
      enabled,
      source: "settings",
      lockedByConfig: false
    };
    this.states.set(id, nextState);
    return { ...nextState };
  }
}
