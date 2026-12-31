import fs from "node:fs";
import path from "node:path";
import { migrateAuthors } from "./authors.ts";
import { migrateContents } from "./content.ts";
import { loadMigrationEnv, redactSecrets } from "./env.ts";
import {
  DEFAULT_DELAY_MS,
  DEFAULT_REPO,
  DEFAULT_STATE_PATH,
  GhCliSubIssueClient,
  closeMigratedSubIssues,
  syncSubIssues,
} from "./github-sync.ts";
import { exportInventory, type WpInventory } from "./inventory.ts";
import { createRunManifestPath } from "./manifest.ts";
import { NewsdifyClient } from "./newsdify-client.ts";
import { rollbackManifestFile } from "./rollback.ts";
import { migrateTaxonomies } from "./taxonomies.ts";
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

  const migrateUrl = findArgValue(args, "--migrate-url");
  const runContents = args.includes("--migrate-contents") || Boolean(migrateUrl);
  const seedPrereqs = args.includes("--seed-prereqs");
  const runAuthors = seedPrereqs || args.includes("--migrate-authors") || runContents;
  const runTaxonomies = seedPrereqs || args.includes("--migrate-taxonomies") || runContents;
  if (runAuthors || runTaxonomies || runContents) {
    if (!env.newsdifyEmail || !env.newsdifyPassword) {
      throw new Error("NEWSDIFY_EMAIL and NEWSDIFY_PASSWORD are required for migration");
    }
    const manifestPath = findArgValue(args, "--manifest") ?? createRunManifestPath();
    const wp = new WpClient({
      baseUrl: env.wpBaseUrl,
      username: env.wpUsername,
      password: env.wpPassword,
    });
    const client = new NewsdifyClient({ baseUrl: env.newsdifyBaseUrl });
    await client.login(env.newsdifyEmail, env.newsdifyPassword);

    const summary: Record<string, unknown> = { manifestPath };
    let authorIdMap: Map<number, string> | undefined;
    let categoryIdMap: Map<number, string> | undefined;
    let tagIdMap: Map<number, string> | undefined;

    if (runAuthors) {
      const authors = await migrateAuthors(wp, client, { manifestPath });
      authorIdMap = authors.idMap;
      summary.authors = { created: authors.created, reused: authors.reused, mapped: authors.idMap.size };
    }
    if (runTaxonomies) {
      const taxonomies = await migrateTaxonomies(wp, client, { manifestPath });
      categoryIdMap = taxonomies.categoryIdMap;
      tagIdMap = taxonomies.tagIdMap;
      summary.taxonomies = {
        created: taxonomies.created,
        reused: taxonomies.reused,
        categories: taxonomies.categoryIdMap.size,
        tags: taxonomies.tagIdMap.size,
      };
    }
    if (runContents) {
      const limitRaw = findArgValue(args, "--limit");
      const offsetRaw = findArgValue(args, "--offset");
      const contents = await migrateContents(wp, client, {
        manifestPath,
        authorIdMap,
        categoryIdMap,
        tagIdMap,
        singleUrl: migrateUrl,
        limit: limitRaw !== undefined ? Number(limitRaw) : undefined,
        offset: offsetRaw !== undefined ? Number(offsetRaw) : undefined,
        updateExisting: args.includes("--update-existing"),
      });
      summary.contents = contents;
    }
    console.log(JSON.stringify(summary, null, 2));
    return;
  }

  if (args.includes("--sync-subissues")) {
    const mainIssueRaw = findArgValue(args, "--main-issue");
    const mainIssueNumber = Number(mainIssueRaw);
    if (!Number.isInteger(mainIssueNumber) || mainIssueNumber < 1) {
      throw new Error("--main-issue <number> is required for --sync-subissues");
    }
    const inventoryPath =
      findArgValue(args, "--inventory") ??
      path.resolve(process.cwd(), "migration-state", "inventory.json");
    const statePath = findArgValue(args, "--state") ?? DEFAULT_STATE_PATH;
    const repo = findArgValue(args, "--repo") ?? DEFAULT_REPO;
    const delayMsRaw = findArgValue(args, "--delay-ms");
    const delayMs = delayMsRaw !== undefined ? Number(delayMsRaw) : DEFAULT_DELAY_MS;
    const dryRun = args.includes("--dry-run");
    const inventory = JSON.parse(fs.readFileSync(inventoryPath, "utf8")) as WpInventory;
    const client = new GhCliSubIssueClient(repo);
    const result = await syncSubIssues({
      inventory,
      mainIssueNumber,
      repo,
      statePath,
      client,
      dryRun,
      delayMs,
    });
    console.log(JSON.stringify({ command: "sync-subissues", result }, null, 2));
    return;
  }

  if (args.includes("--close-migrated")) {
    const manifestPath = findArgValue(args, "--manifest") ?? findLatestManifest();
    const statePath = findArgValue(args, "--state") ?? DEFAULT_STATE_PATH;
    const repo = findArgValue(args, "--repo") ?? DEFAULT_REPO;
    const delayMsRaw = findArgValue(args, "--delay-ms");
    const delayMs = delayMsRaw !== undefined ? Number(delayMsRaw) : DEFAULT_DELAY_MS;
    const dryRun = args.includes("--dry-run");
    const client = new GhCliSubIssueClient(repo);
    const result = await closeMigratedSubIssues({
      manifestPath,
      statePath,
      repo,
      client,
      dryRun,
      delayMs,
      secrets: env.secrets,
    });
    console.log(JSON.stringify({ command: "close-migrated", manifestPath, result }, null, 2));
    return;
  }

  console.error(
    "Usage: node scripts/migration/index.ts [--inventory] [--migrate-authors] [--migrate-taxonomies] [--seed-prereqs] [--migrate-url <url>] [--update-existing] [--migrate-contents [--limit <n>] [--offset <n>]] [--rollback <manifest>] [--rollback-url <url>] [--sync-subissues --main-issue <n> [--dry-run]] [--close-migrated [--manifest <path>] [--dry-run]]",
  );
  process.exitCode = 1;
}

main().catch((err: unknown) => {
  const env = loadMigrationEnv();
  const message = err instanceof Error ? err.message : String(err);
  console.error(redactSecrets(message, env.secrets));
  process.exitCode = 1;
});
