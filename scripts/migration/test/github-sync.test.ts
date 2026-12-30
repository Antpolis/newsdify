import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { WpInventory } from "../inventory.ts";
import { appendManifestEntry } from "../manifest.ts";
import {
  closeMigratedSubIssues,
  loadSubIssueState,
  partitionInventory,
  syncSubIssues,
  withRateLimitBackoff,
  type GitHubSubIssueClient,
} from "../github-sync.ts";

function makeInventory(postCount: number, pageCount: number): WpInventory {
  const posts = Array.from({ length: postCount }, (_, i) => ({
    id: i + 1,
    slug: `post-${i + 1}`,
    status: "publish",
    link: `https://relak.la/post-${i + 1}/`,
    title: { rendered: `Post ${i + 1}` },
  }));
  const pages = Array.from({ length: pageCount }, (_, i) => ({
    id: 1000 + i + 1,
    slug: `page-${i + 1}`,
    status: "publish",
    link: `https://relak.la/page-${i + 1}/`,
    title: { rendered: `Page ${i + 1}` },
  }));
  return {
    generatedAt: "2026-12-30T00:00:00.000Z",
    sourceUrl: "https://relak.la",
    counts: { authors: 0, categories: 0, tags: 0, posts: postCount, pages: pageCount },
    authors: [],
    categories: [],
    tags: [],
    posts,
    pages,
  };
}

function createFakeGitHubClient() {
  let nextNumber = 100;
  const created: Array<{ number: number; title: string; body: string }> = [];
  const links: Array<{ parent: number; child: number }> = [];
  const comments: Array<{ issueNumber: number; body: string }> = [];
  const closed: number[] = [];

  const client: GitHubSubIssueClient = {
    async findIssueByTitle(title: string) {
      const found = created.find((i) => i.title === title);
      if (!found) return null;
      return {
        number: found.number,
        url: `https://github.com/Antpolis/newsdify/issues/${found.number}`,
        state: closed.includes(found.number) ? "closed" : "open",
      };
    },
    async createIssue(input) {
      const number = nextNumber++;
      created.push({ number, title: input.title, body: input.body });
      return {
        number,
        url: `https://github.com/Antpolis/newsdify/issues/${number}`,
      };
    },
    async addSubIssue(parentNumber, childNumber) {
      links.push({ parent: parentNumber, child: childNumber });
    },
    async commentIssue(issueNumber, body) {
      comments.push({ issueNumber, body });
    },
    async closeIssue(issueNumber) {
      if (!closed.includes(issueNumber)) closed.push(issueNumber);
    },
  };

  return { client, created, links, comments, closed };
}

test("partitionInventory splits 846 posts + 16 pages into 9 post batches + 1 page batch (<=100 each)", () => {
  const inventory = makeInventory(846, 16);
  const batches = partitionInventory(inventory);

  assert.equal(batches.length, 10);
  const postBatches = batches.filter((b) => b.type === "post");
  const pageBatches = batches.filter((b) => b.type === "page");
  assert.equal(postBatches.length, 9);
  assert.equal(pageBatches.length, 1);

  for (const batch of batches) {
    assert.ok(batch.items.length > 0 && batch.items.length <= 100);
  }
  assert.equal(postBatches[8].items.length, 46);
  assert.equal(pageBatches[0].items.length, 16);
});

test("syncSubIssues --dry-run plans batches and URLs without making GitHub API calls", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "newsdify-gh-dry-"));
  const statePath = path.join(tmpDir, "github-subissues.json");
  try {
    const inventory = makeInventory(105, 3);
    const fake = createFakeGitHubClient();

    const result = await syncSubIssues({
      inventory,
      mainIssueNumber: 75,
      repo: "Antpolis/newsdify",
      statePath,
      client: fake.client,
      dryRun: true,
      delayMs: 0,
    });

    assert.equal(result.dryRun, true);
    assert.equal(result.batchesPlanned, 3);
    assert.equal(result.urlsPlanned, 108);
    assert.equal(result.batchesCreated, 0);
    assert.equal(result.urlsCreated, 0);
    assert.equal(fake.created.length, 0);
    assert.equal(fake.links.length, 0);
    assert.equal(fs.existsSync(statePath), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("syncSubIssues is idempotent across re-runs using persisted state", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "newsdify-gh-sync-"));
  const statePath = path.join(tmpDir, "github-subissues.json");
  try {
    const inventory = makeInventory(2, 1);
    const fake = createFakeGitHubClient();

    const first = await syncSubIssues({
      inventory,
      mainIssueNumber: 75,
      repo: "Antpolis/newsdify",
      statePath,
      client: fake.client,
      dryRun: false,
      delayMs: 0,
    });

    assert.equal(first.batchesCreated, 2);
    assert.equal(first.urlsCreated, 3);
    assert.equal(fake.created.length, 5);
    assert.equal(fake.links.length, 5);

    const state = loadSubIssueState(statePath, "Antpolis/newsdify", 75);
    assert.equal(Object.keys(state.batches).length, 2);
    assert.equal(Object.keys(state.urls).length, 3);

    const second = await syncSubIssues({
      inventory,
      mainIssueNumber: 75,
      repo: "Antpolis/newsdify",
      statePath,
      client: fake.client,
      dryRun: false,
      delayMs: 0,
    });

    assert.equal(second.batchesCreated, 0);
    assert.equal(second.urlsCreated, 0);
    assert.equal(second.batchesReused, 2);
    assert.equal(second.urlsReused, 3);
    assert.equal(fake.created.length, 5);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("closeMigratedSubIssues closes matching URL sub-issues and closes batch parent when complete", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "newsdify-gh-close-"));
  const statePath = path.join(tmpDir, "github-subissues.json");
  const manifestPath = path.join(tmpDir, "run-1.jsonl");
  try {
    const inventory = makeInventory(2, 0);
    const fake = createFakeGitHubClient();

    await syncSubIssues({
      inventory,
      mainIssueNumber: 75,
      repo: "Antpolis/newsdify",
      statePath,
      client: fake.client,
      dryRun: false,
      delayMs: 0,
    });

    appendManifestEntry(manifestPath, {
      timestamp: "2026-12-30T00:00:00.000Z",
      entityType: "content",
      action: "created",
      wpId: 1,
      newsdifyId: "nd-1",
      slug: "post-1",
      url: "https://relak.la/post-1/",
    });
    appendManifestEntry(manifestPath, {
      timestamp: "2026-12-30T00:00:01.000Z",
      entityType: "content",
      action: "created",
      wpId: 2,
      newsdifyId: "nd-2",
      slug: "post-2",
      url: "https://relak.la/post-2/",
    });

    const result = await closeMigratedSubIssues({
      manifestPath,
      statePath,
      repo: "Antpolis/newsdify",
      mainIssueNumber: 75,
      client: fake.client,
      dryRun: false,
      delayMs: 0,
    });

    assert.equal(result.urlsClosed, 2);
    assert.equal(result.batchesClosed, 1);
    assert.equal(fake.closed.length, 3);
    assert.equal(fake.comments.length, 3);
    assert.match(fake.comments[0].body, /nd-1/);
    assert.match(fake.comments[0].body, /post-1/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("withRateLimitBackoff retries on secondary rate limit errors with exponential backoff", async () => {
  let attempts = 0;
  const delays: number[] = [];

  const value = await withRateLimitBackoff(
    async () => {
      attempts++;
      if (attempts < 3) {
        throw new Error("HTTP 403: You have exceeded a secondary rate limit");
      }
      return "ok";
    },
    {
      baseDelayMs: 100,
      maxRetries: 3,
      sleep: async (ms) => {
        delays.push(ms);
      },
    },
  );

  assert.equal(value, "ok");
  assert.equal(attempts, 3);
  assert.deepEqual(delays, [100, 200]);
});
