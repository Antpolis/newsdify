import fs from "node:fs";
import path from "node:path";

export type ManifestEntityType = "user" | "term" | "media" | "content";
export type ManifestAction = "created" | "reused";

export interface ManifestEntry {
  timestamp: string;
  entityType: ManifestEntityType;
  action: ManifestAction;
  wpId: number | string;
  newsdifyId: string;
  slug: string;
  url: string;
}

export function createRunManifestPath(
  stateDir = path.resolve(process.cwd(), "migration-state"),
  runId = new Date().toISOString().replace(/[:.]/g, "-"),
): string {
  return path.join(stateDir, `${runId}.jsonl`);
}

export function appendManifestEntry(manifestPath: string, entry: ManifestEntry): void {
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  fs.appendFileSync(manifestPath, `${JSON.stringify(entry)}\n`, "utf8");
}

export function readManifest(manifestPath: string): ManifestEntry[] {
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Manifest file not found: ${manifestPath}`);
  }
  const content = fs.readFileSync(manifestPath, "utf8");
  const entries: ManifestEntry[] = [];
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    entries.push(JSON.parse(line) as ManifestEntry);
  }
  return entries;
}
