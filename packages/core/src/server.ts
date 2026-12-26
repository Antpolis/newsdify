import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { captureAndStripSecrets } from "./secrets.js";
import { createWebsiteRuntime, type WebsiteRuntime } from "./runtime.js";
import type { DatabaseConfig, SiteConfig, StartServerOptions } from "./interfaces/index.js";

export async function startWebsiteServer(
  options: StartServerOptions
): Promise<{
  runtime: WebsiteRuntime;
  config: SiteConfig;
  paths: { siteDir: string; pluginsDir: string; uploadsDir: string };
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
  const database: DatabaseConfig | undefined = options.database
    ? {
        host: options.database.host,
        port: options.database.port ?? 5432,
        username: options.database.username,
        password: options.database.password,
        database: options.database.database
      }
    : secrets.has("NEWSDIFY_SECRET_DB_HOST")
      ? {
          host: secrets.get("NEWSDIFY_SECRET_DB_HOST")!,
          port: Number(secrets.get("NEWSDIFY_SECRET_DB_PORT") ?? 5432),
          username: secrets.get("NEWSDIFY_SECRET_DB_USERNAME") ?? "",
          password: secrets.get("NEWSDIFY_SECRET_DB_PASSWORD") ?? "",
          database: secrets.get("NEWSDIFY_SECRET_DB_NAME") ?? ""
        }
      : undefined;

  let config: SiteConfig = {};
  try {
    const rawConfig = await readFile(path.join(resolvedSiteDir, "newsdify.config.json"), "utf-8");
    config = JSON.parse(rawConfig) as SiteConfig;
  } catch {
    // Optional newsdify.config.json
  }

  const runtime = createWebsiteRuntime({ logger: options.logger ?? true });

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

  runtime.markReady();

  const port = options.port ?? Number(process.env.PORT ?? 3000);
  const host = options.host ?? "0.0.0.0";
  await runtime.listen(port, host);
  if (options.logger ?? true) {
    console.info(
      JSON.stringify({
        level: "info",
        msg: "Newsdify website runtime ready",
        site: config.name ?? path.basename(resolvedSiteDir),
        siteDir: resolvedSiteDir,
        pluginsDir: resolvedPluginsDir,
        uploadsDir: resolvedUploadsDir,
        database: database
          ? { host: database.host, port: database.port, database: database.database }
          : null,
        secretsLoaded: secrets.size,
        plugins: Array.from(runtime.loadedPlugins.keys())
      })
    );
  }

  // Graceful shutdown for supervisor-driven process replacement
  const shutdown = async () => {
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
      uploadsDir: resolvedUploadsDir
    }
  };
}
