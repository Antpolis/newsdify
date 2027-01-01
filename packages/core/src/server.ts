import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { captureAndStripSecrets } from "./secrets.js";
import { PostgresDataStore } from "./data.js";
import { ensureBootstrapAdmin } from "./admin/index.js";
import { createDatabase, resolveDatabaseConfig, type DatabaseConnection } from "./db/index.js";
import { createWebsiteRuntime, type WebsiteRuntime } from "./runtime.js";
import type { DatabaseConfig, SiteConfig, StartServerOptions } from "./interfaces/index.js";

export async function startWebsiteServer(
  options: StartServerOptions
): Promise<{
  runtime: WebsiteRuntime;
  config: SiteConfig;
  paths: {
    siteDir: string;
    pluginsDir: string;
    uploadsDir: string;
    themesDir: string;
    publicDir: string;
  };
}> {
  // Strip secrets from process.env before importing any plugin code
  const secrets = captureAndStripSecrets();

  const resolvedSiteDir = path.resolve(options.siteDir);
  const resolvedPluginsDir = path.resolve(
    options.pluginsDir ?? path.join(resolvedSiteDir, "plugins")
  );
  const resolvedUploadsDir = path.resolve(
    options.uploadsDir ?? path.join(resolvedSiteDir, "uploads")
  );
  const resolvedThemesDir = path.resolve(
    options.themesDir ?? path.join(resolvedSiteDir, "themes")
  );
  const resolvedPublicDir = path.resolve(
    options.publicDir ?? path.join(resolvedSiteDir, "public")
  );

  const hasDbConfig =
    options.database !== undefined ||
    secrets.has("NEWSDIFY_SECRET_DB_HOST") ||
    secrets.has("NEWSDIFY_SECRET_DB_DATABASE") ||
    secrets.has("NEWSDIFY_SECRET_DB_USERNAME") ||
    secrets.has("NEWSDIFY_SECRET_DB_PASSWORD") ||
    secrets.has("NEWSDIFY_SECRET_DB_PORT");

  const database: DatabaseConfig | undefined = hasDbConfig
    ? resolveDatabaseConfig(options.database, secrets)
    : undefined;

  let config: SiteConfig = {};
  try {
    const rawConfig = await readFile(path.join(resolvedSiteDir, "newsdify.config.json"), "utf-8");
    config = JSON.parse(rawConfig) as SiteConfig;
  } catch {
    // Optional newsdify.config.json
  }

  let dbConnection: DatabaseConnection | undefined;
  if (database) {
    dbConnection = createDatabase(database);
    try {
      await dbConnection.ping();
      await ensureBootstrapAdmin(dbConnection.db, {
        email: secrets.get("NEWSDIFY_SECRET_ADMIN_EMAIL"),
        password: secrets.get("NEWSDIFY_SECRET_ADMIN_PASSWORD"),
        logger: (msg) => {
          if (options.logger ?? true) {
            console.warn(msg);
          }
        }
      });
    } catch (err) {
      await dbConnection.close().catch(() => {});
      throw err;
    }
  }

  const runtime = createWebsiteRuntime({
    logger: options.logger ?? true,
    db: dbConnection,
    dataStore: dbConnection ? new PostgresDataStore(dbConnection.db) : undefined,
    uploadsDir: resolvedUploadsDir,
    themesDir: resolvedThemesDir,
    publicDir: resolvedPublicDir,
    devThemeLoader: options.devThemeLoader,
    siteConfig: config,
    adminDistDir: options.adminDistDir,
    uiComponents: options.uiComponents,
    secrets
  });

  try {
    try {
      const entries = await readdir(resolvedPluginsDir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isDirectory()) {
          await runtime.loadPluginFromDir(path.join(resolvedPluginsDir, entry.name));
        }
      }
    } catch {
      // No plugins directory yet; boot core cleanly
    }

    if (config.theme && !options.devThemeLoader) {
      try {
        await runtime.loadTheme(config.theme);
      } catch (err) {
        if (options.logger ?? true) {
          console.warn(
            JSON.stringify({
              level: "warn",
              msg: "Configured theme could not be loaded",
              theme: config.theme,
              themesDir: resolvedThemesDir,
              error: err instanceof Error ? err.message : String(err)
            })
          );
        }
      }
    }

    await runtime.moduleManager.loadFromDatabase();
    runtime.markReady();

    const port = options.port ?? Number(process.env.PORT ?? 3000);
    const host = options.host ?? "0.0.0.0";
    await runtime.listen(port, host);
  } catch (err) {
    await runtime.close().catch(() => {});
    throw err;
  }

  if (options.logger ?? true) {
    console.info(
      JSON.stringify({
        level: "info",
        msg: "Newsdify website runtime ready",
        site: config.name ?? path.basename(resolvedSiteDir),
        siteDir: resolvedSiteDir,
        pluginsDir: resolvedPluginsDir,
        uploadsDir: resolvedUploadsDir,
        themesDir: resolvedThemesDir,
        publicDir: resolvedPublicDir,
        theme: options.devThemeLoader?.id ?? runtime.loadedTheme?.id ?? null,
        database: database
          ? { host: database.host, port: database.port, database: database.database }
          : null,
        secretsLoaded: secrets.size,
        plugins: Array.from(runtime.loadedPlugins.keys())
      })
    );
  }

  // Graceful shutdown for supervisor-driven process replacement
  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    await runtime.close();
    process.exit(0);
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);

  return {
    runtime,
    config,
    paths: {
      siteDir: resolvedSiteDir,
      pluginsDir: resolvedPluginsDir,
      uploadsDir: resolvedUploadsDir,
      themesDir: resolvedThemesDir,
      publicDir: resolvedPublicDir
    }
  };
}
