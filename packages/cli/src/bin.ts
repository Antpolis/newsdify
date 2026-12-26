#!/usr/bin/env node
import {
  resolveDatabaseConfig,
  runMigrations,
  startWebsiteServer
} from "@newsdify/core";
import { buildAndScanPlugin } from "./plugin-build.js";
import { buildAndScanTheme } from "./theme-build.js";
import { lintSdkComponentsInWorkspace } from "./sdk-component-lint.js";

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
  newsdify start [--site ./site/default] [--plugins-dir <dir>] [--uploads-dir <dir>] [--db-host <host>] [--db-port 5432] [--db-user <user>] [--db-password <pass>] [--db-name <db>] [--port 3000]
  newsdify dev   [--site ./site/default] [--plugins-dir <dir>] [--uploads-dir <dir>] [--db-host <host>] [--db-port 5432] [--db-user <user>] [--db-password <pass>] [--db-name <db>] [--port 3000]
  newsdify db migrate [--db-host <host>] [--db-port 5432] [--db-user <user>] [--db-password <pass>] [--db-name <db>]
  newsdify plugin build <plugin-dir> [--out <site/default/plugins/id>]
  newsdify theme build <theme-dir> [--out <site/default/themes/id>]
  newsdify lint [--root <workspace-dir>]
`);
}

if (!command || command === "--help" || command === "-h") {
  printHelp();
  process.exit(0);
}

if (command === "start" || command === "dev") {
  const siteDir = getFlag("--site") ?? process.env.SITE_DIR ?? "./site/default";
  const pluginsDir = getFlag("--plugins-dir") ?? process.env.PLUGINS_DIR;
  const uploadsDir = getFlag("--uploads-dir") ?? process.env.UPLOADS_DIR;
  const dbHost = getFlag("--db-host");
  const dbPortFlag = getFlag("--db-port");
  const dbUser = getFlag("--db-user");
  const dbPassword = getFlag("--db-password");
  const dbName = getFlag("--db-name");
  const portFlag = getFlag("--port");
  const port = portFlag ? Number(portFlag) : undefined;
  await startWebsiteServer({
    siteDir,
    pluginsDir,
    uploadsDir,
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
    logger: true
  });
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
    console.error(sanitizeMessage(rawMessage, secrets));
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
} else if (command === "lint") {
  const rootDir = getFlag("--root") ?? process.cwd();
  const findings = await lintSdkComponentsInWorkspace(rootDir);
  if (findings.length > 0) {
    console.error("SDK component lint failed:");
    for (const f of findings) {
      console.error(`  [${f.rule}] ${f.file}: ${f.message}`);
    }
    process.exit(1);
  }
  console.log("SDK component lint passed: all SDK components follow the N prefix convention.");
} else {
  console.error(`Unknown command: ${args.join(" ")}`);
  printHelp();
  process.exit(1);
}
