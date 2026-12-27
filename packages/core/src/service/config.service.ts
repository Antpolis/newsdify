import { Service } from "@tsed/di";
import dotenv from "dotenv";
import type { NewsdifyDatabase } from "../db/client.ts";
import { SettingsRepository } from "../repo/settings.repo.ts";

export interface ConfigServiceOptions {
  db?: NewsdifyDatabase;
  defaults?: Record<string, Record<string, unknown>>;
  env?: NodeJS.ProcessEnv;
  loadEnv?: boolean;
}

export interface ConfigGetOptions {
  envKey?: string;
}

function toEnvKey(namespace: string, key: string): string {
  const normalize = (value: string) =>
    value
      .replace(/[^a-zA-Z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .toUpperCase();
  return `${normalize(namespace)}_${normalize(key)}`;
}

@Service()
export class ConfigService {
  private readonly repo?: SettingsRepository;
  private readonly defaults: Record<string, Record<string, unknown>>;
  private readonly env: NodeJS.ProcessEnv;

  constructor(...args: [ConfigServiceOptions?]) {
    const options = args[0] ?? {};
    if (options.loadEnv ?? !options.env) {
      dotenv.config();
    }
    this.repo = options.db ? new SettingsRepository(options.db) : undefined;
    this.defaults = options.defaults ?? {};
    this.env = options.env ?? process.env;
  }

  async getNamespace(namespace: string): Promise<Record<string, unknown>> {
    const base = { ...(this.defaults[namespace] ?? {}) };
    if (!this.repo) {
      return base;
    }

    const dbData = await this.repo.getByNamespace(namespace);
    if (!dbData) {
      return base;
    }

    return { ...base, ...dbData };
  }

  async get<T = unknown>(
    namespace: string,
    key: string,
    options: ConfigGetOptions = {}
  ): Promise<T | undefined> {
    // 1. db value
    if (this.repo) {
      const dbData = await this.repo.getByNamespace(namespace);
      if (dbData && key in dbData && dbData[key] !== undefined) {
        return dbData[key] as T;
      }
    }

    // 2. const (defaults) value
    const nsDefaults = this.defaults[namespace];
    if (nsDefaults && key in nsDefaults && nsDefaults[key] !== undefined) {
      return nsDefaults[key] as T;
    }

    // 3. env value
    const envKey = options.envKey ?? toEnvKey(namespace, key);
    const envValue = this.env[envKey];
    if (envValue !== undefined) {
      return envValue as T;
    }

    return undefined;
  }
}
