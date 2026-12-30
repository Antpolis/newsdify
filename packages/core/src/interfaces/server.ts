import type { Component } from "vue";
import type { ModuleConfigEntry } from "./module.js";

export interface SiteConfig {
  name?: string;
  domain?: string;
  theme?: string;
  modules?: Record<string, ModuleConfigEntry>;
}

export interface DatabaseConfig {
  host: string;
  port?: number;
  username: string;
  password: string;
  database: string;
}

export interface DevThemeLoader {
  id: string;
  loadTheme(): Promise<{
    layout?: unknown;
    setup?: (ctx: unknown) => void | Promise<void>;
    templates: Record<string, unknown>;
  }>;
}

export interface StartServerOptions {
  siteDir: string;
  pluginsDir?: string;
  uploadsDir?: string;
  themesDir?: string;
  publicDir?: string;
  adminDistDir?: string;
  devThemeLoader?: DevThemeLoader;
  database?: DatabaseConfig;
  port?: number;
  host?: string;
  logger?: boolean;
  uiComponents?: Record<string, Component>;
}
