#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  resolveDatabaseConfig,
  runMigrations,
  startWebsiteServer
} from "@newsdify/core";
import { NEWSDIFY_UI_COMPONENTS } from "@newsdify/sdk/ui";
import { buildAndScanPlugin } from "./plugin-build.js";
import { buildAndScanTheme } from "./theme-build.js";
import { createThemeDevLoader } from "./theme-dev.js";

const args = process.argv.slice(2).filter((a) => a !== "--");
const command = args[0];

function getFlag(name: string): string | undefined {
  const idx = args.indexOf(name);
  if (idx !== -1 && args[idx + 1]) {
    return args[idx + 1];
  }
  return undefined;
}

function sanitizeMessage(message: string, secrets: Array<string | undefined>): string {
  let result = message;
  for (const secret of secrets) {
    if (secret && secret.length > 0) {
      result = result.replaceAll(secret, "[REDACTED]");
    }
  }
  return result;
}

function printHelp() {
  console.log(`newsdify CLI

Usage:
  newsdify start [--site ./site] [--plugins-dir <dir>] [--uploads-dir <dir>] [--public-dir <dir>] [--db-host <host>] [--db-port 5432] [--db-user <user>] [--db-password <pass>] [--db-name <db>] [--port 3000]
  newsdify dev   [--site ./site] [--plugins-dir <dir>] [--uploads-dir <dir>] [--public-dir <dir>] [--db-host <host>] [--db-port 5432] [--db-user <user>] [--db-password <pass>] [--db-name <db>] [--port 3000]
  newsdify db migrate [--db-host <host>] [--db-port 5432] [--db-user <user>] [--db-password <pass>] [--db-name <db>]
  newsdify plugin build <plugin-dir> [--out <site/plugins/id>]
  newsdify theme build <theme-dir> [--out <site/themes/id>]
`);
}

if (!command || command === "--help" || command === "-h") {
  printHelp();
  process.exit(0);
}

if (command === "start" || command === "dev") {
  const siteDir = getFlag("--site") ?? process.env.SITE_DIR ?? "./site";
  const pluginsDir = getFlag("--plugins-dir") ?? process.env.PLUGINS_DIR;
  const uploadsDir = getFlag("--uploads-dir") ?? process.env.UPLOADS_DIR;
  const publicDir = getFlag("--public-dir") ?? process.env.PUBLIC_DIR;
  const dbHost = getFlag("--db-host");
  const dbPortFlag = getFlag("--db-port");
  const dbUser = getFlag("--db-user");
  const dbPassword = getFlag("--db-password");
  const dbName = getFlag("--db-name");
  const portFlag = getFlag("--port");
  const port = portFlag ? Number(portFlag) : undefined;

  let themeDevLoader: Awaited<ReturnType<typeof createThemeDevLoader>> | undefined;
  let activeTheme = "default";
  if (command === "dev") {
    try {
      const raw = await readFile(path.join(siteDir, "newsdify.config.json"), "utf-8");
      const parsed = JSON.parse(raw) as { theme?: string };
      if (parsed.theme) activeTheme = parsed.theme;
    } catch {
      // Optional config
    }
    const themeDir = path.join(siteDir, "themes", activeTheme);
    try {
      themeDevLoader = await createThemeDevLoader(themeDir);
      console.info(`[newsdify dev] Vite theme dev loader active for "${activeTheme}" (${themeDir})`);
    } catch {
      // Fall back to pre-built theme if themeDir or index.vue is absent
    }
  }

  const started = await startWebsiteServer({
    siteDir,
    pluginsDir,
    uploadsDir,
    publicDir,
    devThemeLoader: themeDevLoader
      ? { id: activeTheme, loadTheme: () => themeDevLoader!.loadTheme() }
      : undefined,
    database: dbHost
      ? {
          host: dbHost,
          port: dbPortFlag ? Number(dbPortFlag) : 5432,
          username: dbUser ?? "",
          password: dbPassword ?? "",
          database: dbName ?? ""
        }
      : undefined,
    port,
    logger: true,
    uiComponents: NEWSDIFY_UI_COMPONENTS
  });

  if (themeDevLoader) {
    const loader = themeDevLoader;
    const closeLoader = () => {
      loader.close().catch(() => {});
    };
    process.once("SIGTERM", closeLoader);
    process.once("SIGINT", closeLoader);
    void started;
  }
} else if (command === "db" && args[1] === "migrate") {
  const dbHost = getFlag("--db-host");
  const dbPortFlag = getFlag("--db-port");
  const dbUser = getFlag("--db-user");
  const dbPassword = getFlag("--db-password");
  const dbName = getFlag("--db-name");
  const secrets = [dbPassword, process.env.NEWSDIFY_SECRET_DB_PASSWORD];

  try {
    const dbConfig = resolveDatabaseConfig({
      ...(dbHost !== undefined ? { host: dbHost } : {}),
      ...(dbPortFlag !== undefined ? { port: Number(dbPortFlag) } : {}),
      ...(dbUser !== undefined ? { username: dbUser } : {}),
      ...(dbPassword !== undefined ? { password: dbPassword } : {}),
      ...(dbName !== undefined ? { database: dbName } : {})
    });

    await runMigrations(dbConfig);
    console.log(
      `Migrations applied successfully for database "${dbConfig.database}" on ${dbConfig.host}:${dbConfig.port}.`
    );
  } catch (err: unknown) {
    const rawMessage = err instanceof Error ? err.message : String(err);
    const causeMessage =
      err instanceof Error && err.cause instanceof Error
        ? ` (${err.cause.message})`
        : err instanceof Error && err.cause
          ? ` (${String(err.cause)})`
          : "";
    console.error(sanitizeMessage(`${rawMessage}${causeMessage}`, secrets));
    process.exit(1);
  }
} else if (command === "plugin" && args[1] === "build") {
  const targetDir = args[2];
  if (!targetDir) {
    console.error("Missing <plugin-dir>. Example: newsdify plugin build plugins/commerce");
    process.exit(1);
  }
  const outDir = getFlag("--out");
  const { bundlePath } = await buildAndScanPlugin(targetDir, outDir);
  console.log(`Built and verified plugin bundle: ${bundlePath}`);
  if (outDir) {
    console.log(`Installed bundle into: ${outDir}`);
  }
} else if (command === "theme" && args[1] === "build") {
  const targetDir = args[2];
  if (!targetDir) {
    console.error("Missing <theme-dir>. Example: newsdify theme build themes/default");
    process.exit(1);
  }
  const outDir = getFlag("--out");
  try {
    const { bundlePath, cssPath } = await buildAndScanTheme(targetDir, outDir);
    console.log(`Built and verified theme bundle: ${bundlePath}`);
    if (cssPath) {
      console.log(`Extracted theme CSS: ${cssPath}`);
    }
    if (outDir) {
      console.log(`Installed theme into: ${outDir}`);
    }
  } catch (err: unknown) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
} else {
  console.error(`Unknown command: ${args.join(" ")}`);
  printHelp();
  process.exit(1);
}
