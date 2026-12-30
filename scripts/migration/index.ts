import fs from "node:fs";
import path from "node:path";
import { loadMigrationEnv, redactSecrets } from "./env.ts";
import { exportInventory } from "./inventory.ts";
import { NewsdifyClient } from "./newsdify-client.ts";
import { rollbackManifestFile } from "./rollback.ts";
import { WpClient } from "./wp-client.ts";

function findArgValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  return args[idx + 1];
}

function findLatestManifest(stateDir = path.resolve(process.cwd(), "migration-state")): string {
  if (!fs.existsSync(stateDir)) {
    throw new Error(`No migration-state directory found at ${stateDir}`);
  }
  const files = fs
    .readdirSync(stateDir)
    .filter((f) => f.endsWith(".jsonl"))
    .sort()
    .reverse();
  if (files.length === 0) {
    throw new Error(`No manifest (.jsonl) files found in ${stateDir}`);
  }
  return path.join(stateDir, files[0]);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const env = loadMigrationEnv();

  if (args.includes("--inventory")) {
    const outPath = findArgValue(args, "--out");
    const wp = new WpClient({
      baseUrl: env.wpBaseUrl,
      username: env.wpUsername,
      password: env.wpPassword,
    });
    const inventory = await exportInventory(wp, env.wpBaseUrl, outPath);
    console.log(JSON.stringify({ command: "inventory", counts: inventory.counts }, null, 2));
    return;
  }

  const rollbackPath = findArgValue(args, "--rollback");
  const rollbackUrl = findArgValue(args, "--rollback-url");
  if (rollbackPath || rollbackUrl) {
    if (!env.newsdifyEmail || !env.newsdifyPassword) {
      throw new Error("NEWSDIFY_EMAIL and NEWSDIFY_PASSWORD are required for rollback");
    }
    const manifestPath = rollbackPath ?? findLatestManifest();
    const client = new NewsdifyClient({ baseUrl: env.newsdifyBaseUrl });
    const login = await client.login(env.newsdifyEmail, env.newsdifyPassword);
    const summary = await rollbackManifestFile(manifestPath, client, {
      activeUserId: login.user?.id,
      filterUrl: rollbackUrl,
    });
    console.log(JSON.stringify({ command: "rollback", manifestPath, summary }, null, 2));
    if (summary.failed > 0) {
      process.exitCode = 1;
    }
    return;
  }

  console.error("Usage: node scripts/migration/index.ts [--inventory] [--rollback <manifest>] [--rollback-url <url>]");
  process.exitCode = 1;
}

main().catch((err: unknown) => {
  const env = loadMigrationEnv();
  const message = err instanceof Error ? err.message : String(err);
  console.error(redactSecrets(message, env.secrets));
  process.exitCode = 1;
});
