import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { redactSecrets } from "./env.ts";
import type { WpInventory } from "./inventory.ts";
import { readManifest } from "./manifest.ts";

const execFileAsync = promisify(execFile);

export const DEFAULT_MAX_PER_BATCH = 100;
export const DEFAULT_DELAY_MS = 1000;
export const DEFAULT_REPO = "Antpolis/newsdify";
export const DEFAULT_STATE_PATH = path.resolve(
  process.cwd(),
  "migration-state",
  "github-subissues.json",
);

export type ContentKind = "post" | "page";

export interface InventoryUrlItem {
  wpId: number | string;
  type: ContentKind;
  slug: string;
  title: string;
  url: string;
  status: string;
}

export interface MigrationBatch {
  batchKey: string;
  type: ContentKind;
  index: number;
  title: string;
  items: InventoryUrlItem[];
}

export interface SubIssueBatchRecord {
  number: number;
  title: string;
  url: string;
  type: ContentKind;
  closed: boolean;
}

export interface SubIssueUrlRecord {
  number: number;
  batchKey: string;
  wpId: number | string;
  slug: string;
  type: ContentKind;
  closed: boolean;
}

export interface SubIssueState {
  repo: string;
  mainIssueNumber: number;
  batches: Record<string, SubIssueBatchRecord>;
  urls: Record<string, SubIssueUrlRecord>;
}

export interface GitHubSubIssueClient {
  findIssueByTitle(title: string): Promise<{ number: number; url: string; state: string } | null>;
  createIssue(input: { title: string; body: string }): Promise<{ number: number; url: string }>;
  addSubIssue(parentNumber: number, childNumber: number): Promise<void>;
  commentIssue(issueNumber: number, body: string): Promise<void>;
  closeIssue(issueNumber: number): Promise<void>;
}

export interface BackoffOptions {
  baseDelayMs?: number;
  maxRetries?: number;
  sleep?: (ms: number) => Promise<void>;
}

export interface SyncSubIssuesOptions {
  inventory: WpInventory;
  mainIssueNumber: number;
  repo?: string;
  statePath?: string;
  client: GitHubSubIssueClient;
  dryRun?: boolean;
  delayMs?: number;
  maxPerBatch?: number;
  sleep?: (ms: number) => Promise<void>;
}

export interface SyncSubIssuesResult {
  dryRun: boolean;
  batchesPlanned: number;
  urlsPlanned: number;
  batchesCreated: number;
  batchesReused: number;
  urlsCreated: number;
  urlsReused: number;
  batches: Array<{ batchKey: string; title: string; type: ContentKind; count: number }>;
}

export interface CloseMigratedOptions {
  manifestPath: string;
  statePath?: string;
  repo?: string;
  mainIssueNumber?: number;
  client: GitHubSubIssueClient;
  dryRun?: boolean;
  delayMs?: number;
  secrets?: string[];
  sleep?: (ms: number) => Promise<void>;
}

export interface CloseMigratedResult {
  dryRun: boolean;
  urlsClosed: number;
  urlsAlreadyClosed: number;
  urlsUnmatched: number;
  batchesClosed: number;
}

function defaultSleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRateLimitError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return /secondary rate limit|rate limit exceeded|retry-after|\b429\b/i.test(message);
}

export async function withRateLimitBackoff<T>(
  fn: () => Promise<T>,
  options: BackoffOptions = {},
): Promise<T> {
  const baseDelayMs = options.baseDelayMs ?? 1000;
  const maxRetries = options.maxRetries ?? 5;
  const sleep = options.sleep ?? defaultSleep;

  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      if (!isRateLimitError(err) || attempt >= maxRetries) {
        throw err;
      }
      const waitMs = baseDelayMs * 2 ** attempt;
      attempt++;
      await sleep(waitMs);
    }
  }
}

function extractUrlItem(raw: unknown, type: ContentKind, fallbackIndex: number): InventoryUrlItem {
  const record = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const wpId = (typeof record.id === "number" || typeof record.id === "string")
    ? record.id
    : `${type}-${fallbackIndex}`;
  const slug = typeof record.slug === "string" && record.slug.trim() ? record.slug.trim() : `${type}-${wpId}`;
  const rawTitle = record.title && typeof record.title === "object"
    ? (record.title as Record<string, unknown>).rendered
    : record.title;
  const title = typeof rawTitle === "string" && rawTitle.trim() ? rawTitle.trim() : slug;
  const url = typeof record.link === "string" && record.link.trim() ? record.link.trim() : "";
  const status = typeof record.status === "string" && record.status.trim() ? record.status.trim() : "unknown";
  return { wpId, type, slug, title, url, status };
}

function chunkItems<T>(items: T[], maxPerBatch: number): T[][] {
  if (maxPerBatch < 1) {
    throw new Error(`maxPerBatch must be >= 1, received ${maxPerBatch}`);
  }
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += maxPerBatch) {
    chunks.push(items.slice(i, i + maxPerBatch));
  }
  return chunks;
}

export function partitionInventory(
  inventory: WpInventory,
  maxPerBatch = DEFAULT_MAX_PER_BATCH,
): MigrationBatch[] {
  const posts = inventory.posts.map((p, i) => extractUrlItem(p, "post", i + 1));
  const pages = inventory.pages.map((p, i) => extractUrlItem(p, "page", i + 1));

  const batches: MigrationBatch[] = [];

  const postChunks = chunkItems(posts, maxPerBatch);
  postChunks.forEach((items, idx) => {
    const num = idx + 1;
    const padded = String(num).padStart(2, "0");
    batches.push({
      batchKey: `posts-batch-${padded}`,
      type: "post",
      index: num,
      title: `[Migration] Posts Batch ${padded} (${items.length} URLs)`,
      items,
    });
  });

  const pageChunks = chunkItems(pages, maxPerBatch);
  pageChunks.forEach((items, idx) => {
    const num = idx + 1;
    const padded = String(num).padStart(2, "0");
    batches.push({
      batchKey: `pages-batch-${padded}`,
      type: "page",
      index: num,
      title: `[Migration] Pages Batch ${padded} (${items.length} URLs)`,
      items,
    });
  });

  return batches;
}

export function loadSubIssueState(
  statePath: string,
  repo: string,
  mainIssueNumber: number,
): SubIssueState {
  if (!fs.existsSync(statePath)) {
    return {
      repo,
      mainIssueNumber,
      batches: {},
      urls: {},
    };
  }
  const raw = JSON.parse(fs.readFileSync(statePath, "utf8")) as SubIssueState;
  return {
    repo: raw.repo || repo,
    mainIssueNumber: raw.mainIssueNumber || mainIssueNumber,
    batches: raw.batches ?? {},
    urls: raw.urls ?? {},
  };
}

export function saveSubIssueState(statePath: string, state: SubIssueState): void {
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(statePath, `${JSON.stringify(state, null, 2)}\n`, "utf8");
}

function buildUrlSubIssueTitle(item: InventoryUrlItem): string {
  return `[Migrate ${item.type}] ${item.slug} (wp:${item.wpId})`;
}

function buildBatchIssueBody(batch: MigrationBatch, mainIssueNumber: number): string {
  return [
    `Batch parent issue for \`${batch.batchKey}\` (${batch.items.length} ${batch.type} URLs).`,
    ``,
    `- Parent migration issue: #${mainIssueNumber}`,
    `- Intentionally kept **off Project #14** to avoid flooding the project board.`,
  ].join("\n");
}

function buildUrlIssueBody(item: InventoryUrlItem, batchKey: string): string {
  return [
    `WordPress migration tracking sub-issue for \`${item.url || item.slug}\`.`,
    ``,
    `- **Type:** ${item.type}`,
    `- **WP ID:** ${item.wpId}`,
    `- **Slug:** \`${item.slug}\``,
    `- **WP Status:** ${item.status}`,
    `- **Batch:** \`${batchKey}\``,
    `- Intentionally kept **off Project #14**.`,
  ].join("\n");
}

export async function syncSubIssues(
  options: SyncSubIssuesOptions,
): Promise<SyncSubIssuesResult> {
  const repo = options.repo ?? DEFAULT_REPO;
  const statePath = options.statePath ?? DEFAULT_STATE_PATH;
  const delayMs = options.delayMs ?? DEFAULT_DELAY_MS;
  const maxPerBatch = options.maxPerBatch ?? DEFAULT_MAX_PER_BATCH;
  const dryRun = options.dryRun ?? false;
  const sleep = options.sleep ?? defaultSleep;

  const batches = partitionInventory(options.inventory, maxPerBatch);
  const urlsPlanned = batches.reduce((sum, b) => sum + b.items.length, 0);

  if (dryRun) {
    return {
      dryRun: true,
      batchesPlanned: batches.length,
      urlsPlanned,
      batchesCreated: 0,
      batchesReused: 0,
      urlsCreated: 0,
      urlsReused: 0,
      batches: batches.map((b) => ({
        batchKey: b.batchKey,
        title: b.title,
        type: b.type,
        count: b.items.length,
      })),
    };
  }

  const state = loadSubIssueState(statePath, repo, options.mainIssueNumber);
  let batchesCreated = 0;
  let batchesReused = 0;
  let urlsCreated = 0;
  let urlsReused = 0;

  for (const batch of batches) {
    let batchRecord = state.batches[batch.batchKey];
    if (batchRecord) {
      batchesReused++;
    } else {
      const existing = await withRateLimitBackoff(
        () => options.client.findIssueByTitle(batch.title),
        { sleep },
      );
      if (existing) {
        batchRecord = {
          number: existing.number,
          title: batch.title,
          url: existing.url,
          type: batch.type,
          closed: existing.state === "closed",
        };
        batchesReused++;
      } else {
        await sleep(delayMs);
        const created = await withRateLimitBackoff(
          () =>
            options.client.createIssue({
              title: batch.title,
              body: buildBatchIssueBody(batch, options.mainIssueNumber),
            }),
          { sleep },
        );
        await sleep(delayMs);
        await withRateLimitBackoff(
          () => options.client.addSubIssue(options.mainIssueNumber, created.number),
          { sleep },
        );
        batchRecord = {
          number: created.number,
          title: batch.title,
          url: created.url,
          type: batch.type,
          closed: false,
        };
        batchesCreated++;
      }
      state.batches[batch.batchKey] = batchRecord;
      saveSubIssueState(statePath, state);
    }

    for (const item of batch.items) {
      const urlKey = item.url || `${item.type}:${item.wpId}`;
      if (state.urls[urlKey]) {
        urlsReused++;
        continue;
      }

      const title = buildUrlSubIssueTitle(item);
      const existing = await withRateLimitBackoff(
        () => options.client.findIssueByTitle(title),
        { sleep },
      );
      if (existing) {
        state.urls[urlKey] = {
          number: existing.number,
          batchKey: batch.batchKey,
          wpId: item.wpId,
          slug: item.slug,
          type: item.type,
          closed: existing.state === "closed",
        };
        urlsReused++;
      } else {
        await sleep(delayMs);
        const created = await withRateLimitBackoff(
          () =>
            options.client.createIssue({
              title,
              body: buildUrlIssueBody(item, batch.batchKey),
            }),
          { sleep },
        );
        await sleep(delayMs);
        await withRateLimitBackoff(
          () => options.client.addSubIssue(batchRecord.number, created.number),
          { sleep },
        );
        state.urls[urlKey] = {
          number: created.number,
          batchKey: batch.batchKey,
          wpId: item.wpId,
          slug: item.slug,
          type: item.type,
          closed: false,
        };
        urlsCreated++;
      }
      saveSubIssueState(statePath, state);
    }
  }

  return {
    dryRun: false,
    batchesPlanned: batches.length,
    urlsPlanned,
    batchesCreated,
    batchesReused,
    urlsCreated,
    urlsReused,
    batches: batches.map((b) => ({
      batchKey: b.batchKey,
      title: b.title,
      type: b.type,
      count: b.items.length,
    })),
  };
}

export async function closeMigratedSubIssues(
  options: CloseMigratedOptions,
): Promise<CloseMigratedResult> {
  const repo = options.repo ?? DEFAULT_REPO;
  const statePath = options.statePath ?? DEFAULT_STATE_PATH;
  const delayMs = options.delayMs ?? DEFAULT_DELAY_MS;
  const dryRun = options.dryRun ?? false;
  const sleep = options.sleep ?? defaultSleep;
  const secrets = options.secrets ?? [];

  const entries = readManifest(options.manifestPath).filter((e) => e.entityType === "content");
  const state = loadSubIssueState(statePath, repo, options.mainIssueNumber ?? 0);

  let urlsClosed = 0;
  let urlsAlreadyClosed = 0;
  let urlsUnmatched = 0;
  let batchesClosed = 0;

  for (const entry of entries) {
    const urlRecord = state.urls[entry.url];
    if (!urlRecord) {
      urlsUnmatched++;
      continue;
    }
    if (urlRecord.closed) {
      urlsAlreadyClosed++;
      continue;
    }

    const commentBody = redactSecrets(
      [
        `Migrated to Newsdify.`,
        ``,
        `- **Newsdify ID:** \`${entry.newsdifyId}\``,
        `- **Slug:** \`${entry.slug}\``,
        `- **Action:** \`${entry.action}\``,
        `- **Source URL:** ${entry.url}`,
      ].join("\n"),
      secrets,
    );

    if (!dryRun) {
      await sleep(delayMs);
      await withRateLimitBackoff(
        () => options.client.commentIssue(urlRecord.number, commentBody),
        { sleep },
      );
      await sleep(delayMs);
      await withRateLimitBackoff(
        () => options.client.closeIssue(urlRecord.number),
        { sleep },
      );
      urlRecord.closed = true;
      saveSubIssueState(statePath, state);
    }
    urlsClosed++;
  }

  for (const [batchKey, batchRecord] of Object.entries(state.batches)) {
    if (batchRecord.closed) continue;
    const batchUrls = Object.values(state.urls).filter((u) => u.batchKey === batchKey);
    if (batchUrls.length === 0) continue;
    if (batchUrls.every((u) => u.closed)) {
      if (!dryRun) {
        await sleep(delayMs);
        await withRateLimitBackoff(
          () =>
            options.client.commentIssue(
              batchRecord.number,
              `All ${batchUrls.length} URL sub-issues in \`${batchKey}\` are closed.`,
            ),
          { sleep },
        );
        await sleep(delayMs);
        await withRateLimitBackoff(
          () => options.client.closeIssue(batchRecord.number),
          { sleep },
        );
        batchRecord.closed = true;
        saveSubIssueState(statePath, state);
      }
      batchesClosed++;
    }
  }

  return {
    dryRun,
    urlsClosed,
    urlsAlreadyClosed,
    urlsUnmatched,
    batchesClosed,
  };
}

export class GhCliSubIssueClient implements GitHubSubIssueClient {
  private readonly repo: string;

  constructor(repo = DEFAULT_REPO) {
    this.repo = repo;
  }

  async findIssueByTitle(
    title: string,
  ): Promise<{ number: number; url: string; state: string } | null> {
    const { stdout } = await execFileAsync("gh", [
      "api",
      "search/issues",
      "-X",
      "GET",
      "-f",
      `q=repo:${this.repo} is:issue in:title "${title.replaceAll('"', "")}"`,
      "--jq",
      ".items[] | {number, html_url, state}",
    ]);
    const lines = stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    for (const line of lines) {
      const parsed = JSON.parse(line) as { number: number; html_url: string; state: string };
      return { number: parsed.number, url: parsed.html_url, state: parsed.state };
    }
    return null;
  }

  async createIssue(input: { title: string; body: string }): Promise<{ number: number; url: string }> {
    const { stdout } = await execFileAsync("gh", [
      "api",
      `repos/${this.repo}/issues`,
      "-X",
      "POST",
      "-f",
      `title=${input.title}`,
      "-f",
      `body=${input.body}`,
      "--jq",
      "{number, html_url}",
    ]);
    const parsed = JSON.parse(stdout) as { number: number; html_url: string };
    return { number: parsed.number, url: parsed.html_url };
  }

  async addSubIssue(parentNumber: number, childNumber: number): Promise<void> {
    const { stdout } = await execFileAsync("gh", [
      "api",
      `repos/${this.repo}/issues/${childNumber}`,
      "--jq",
      ".id",
    ]);
    const subIssueId = Number(stdout.trim());
    await execFileAsync("gh", [
      "api",
      `repos/${this.repo}/issues/${parentNumber}/sub_issues`,
      "-X",
      "POST",
      "-F",
      `sub_issue_id=${subIssueId}`,
    ]);
  }

  async commentIssue(issueNumber: number, body: string): Promise<void> {
    await execFileAsync("gh", [
      "api",
      `repos/${this.repo}/issues/${issueNumber}/comments`,
      "-X",
      "POST",
      "-f",
      `body=${body}`,
    ]);
  }

  async closeIssue(issueNumber: number): Promise<void> {
    await execFileAsync("gh", [
      "api",
      `repos/${this.repo}/issues/${issueNumber}`,
      "-X",
      "PATCH",
      "-f",
      "state=closed",
    ]);
  }
}
