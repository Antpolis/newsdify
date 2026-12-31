import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  extractSlugFromUrl,
  mapWpStatus,
  mapWpType,
  migrateContents,
  rewriteIframeEmbeds,
  rewriteInlineImages,
  type NewsdifyContentItem,
  type WpContentItem,
} from "../content.ts";
import { readManifest } from "../manifest.ts";
import { extractImageUrls, MediaImporter } from "../media.ts";

test("mapWpStatus maps publish to published and all other statuses to draft", () => {
  assert.equal(mapWpStatus("publish"), "published");
  assert.equal(mapWpStatus("PUBLISH"), "published");
  assert.equal(mapWpStatus("draft"), "draft");
  assert.equal(mapWpStatus("private"), "draft");
  assert.equal(mapWpStatus("pending"), "draft");
  assert.equal(mapWpStatus("future"), "draft");
  assert.equal(mapWpStatus(undefined), "draft");
});

test("mapWpType maps pages to page and posts to article", () => {
  assert.equal(mapWpType("page"), "page");
  assert.equal(mapWpType("pages"), "page");
  assert.equal(mapWpType("post"), "article");
  assert.equal(mapWpType("posts"), "article");
  assert.equal(mapWpType(undefined), "article");
});

test("extractImageUrls, rewriteInlineImages, and rewriteIframeEmbeds transform HTML safely", () => {
  const html = [
    '<p><img src="https://relak.la/wp-content/uploads/a.jpg" srcset="https://relak.la/a-300.jpg 300w" alt="A"></p>',
    "<p><img src='https://thirdparty.example/dead.jpg' alt='Dead'></p>",
    '<p><iframe src="https://www.youtube.com/embed/abc123" width="560"></iframe></p>',
  ].join("\n");

  assert.deepEqual(extractImageUrls(html), [
    "https://relak.la/wp-content/uploads/a.jpg",
    "https://thirdparty.example/dead.jpg",
  ]);

  const urlMap = new Map([["https://relak.la/wp-content/uploads/a.jpg", "/uploads/a.jpg"]]);
  const rewritten = rewriteIframeEmbeds(rewriteInlineImages(html, urlMap));
  assert.ok(rewritten.includes('src="/uploads/a.jpg"'));
  assert.ok(!rewritten.includes("srcset="));
  assert.ok(rewritten.includes("src='https://thirdparty.example/dead.jpg'"));
  assert.ok(!rewritten.includes("<iframe"));
  assert.ok(rewritten.includes('<a href="https://www.youtube.com/embed/abc123">Embedded content</a>'));
});

test("MediaImporter deduplicates URLs and degrades gracefully on dead images", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "newsdify-media-"));
  const manifestPath = path.join(tmpDir, "run.jsonl");
  try {
    const warnings: Record<string, unknown>[] = [];
    let calls = 0;
    const client = {
      async post<T>(_apiPath: string, body?: unknown) {
        calls += 1;
        const { imageURL } = body as { imageURL: string };
        if (imageURL.includes("dead.jpg")) {
          return { status: 404, data: {} as T };
        }
        return {
          status: 201,
          data: { item: { id: "m-1", url: "/uploads/hero.jpg" } } as T,
        };
      },
    };

    const importer = new MediaImporter(client, {
      manifestPath,
      warn: (entry) => warnings.push(entry),
    });

    const first = await importer.importImage("https://relak.la/hero.jpg", "Hero", 10, "hero");
    const second = await importer.importImage("https://relak.la/hero.jpg", "Hero", 10, "hero");
    const dead = await importer.importImage("https://thirdparty.example/dead.jpg", "Dead", 11, "dead");

    assert.equal(first.media?.id, "m-1");
    assert.equal(first.reused, false);
    assert.equal(second.media?.id, "m-1");
    assert.equal(second.reused, true);
    assert.equal(dead.failed, true);
    assert.equal(dead.media, undefined);
    assert.equal(calls, 2);
    assert.equal(warnings.length, 1);

    const entries = readManifest(manifestPath);
    assert.equal(entries.length, 2);
    assert.deepEqual(
      entries.map((e) => e.action),
      ["created", "reused"],
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("migrateContents forwards authorId, publishedAt, media, terms, and is idempotent", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "newsdify-content-"));
  const manifestPath = path.join(tmpDir, "run.jsonl");
  try {
    const wpPosts: WpContentItem[] = [
      {
        id: 101,
        slug: "hello-world",
        status: "publish",
        link: "https://relak.la/hello-world/",
        date_gmt: "2024-06-15T10:20:30",
        title: { rendered: "Hello World &#8217;Test&#8217; &amp; More" },
        excerpt: { rendered: "<p>Short &amp; <strong>sweet</strong> intro&#8230;</p>" },
        content: {
          rendered:
            '<p><img src="https://relak.la/inline.jpg" srcset="https://relak.la/inline-sm.jpg 300w"></p>' +
            '<p><img src="https://thirdparty.example/403.jpg"></p>' +
            '<iframe src="https://player.example/v/1"></iframe>',
        },
        author: 7,
        categories: [11],
        tags: [21],
        featured_media: 50,
        _embedded: {
          "wp:featuredmedia": [
            { id: 50, source_url: "https://relak.la/cover.jpg", alt_text: "Cover", slug: "cover" },
          ],
        },
      },
    ];
    const contents: NewsdifyContentItem[] = [];
    const createdPayloads: Record<string, unknown>[] = [];
    const updatedPayloads: Array<{ apiPath: string; payload: Record<string, unknown> }> = [];
    let mediaSeq = 1;

    const wp = {
      async getAll<T>(endpoint: string): Promise<T[]> {
        return (endpoint === "posts" ? wpPosts : []) as T[];
      },
      async getPage<T>(endpoint: string) {
        const items = endpoint === "posts" ? wpPosts : [];
        return { items: items as T[], totalPages: 1, total: items.length };
      },
    };
    const newsdify = {
      async get<T>(_apiPath: string) {
        return { status: 200, data: { contents } as T };
      },
      async post<T>(apiPath: string, body?: unknown) {
        if (apiPath === "/api/admin/media") {
          const { imageURL } = body as { imageURL: string };
          if (imageURL.includes("403.jpg")) {
            return { status: 403, data: {} as T };
          }
          const id = `m-${mediaSeq++}`;
          const filename = path.basename(new URL(imageURL).pathname);
          return { status: 201, data: { item: { id, url: `/uploads/${filename}` } } as T };
        }
        const payload = body as Record<string, unknown>;
        createdPayloads.push(payload);
        const created: NewsdifyContentItem = {
          id: "c-1",
          type: String(payload.type),
          slug: String(payload.slug),
          status: String(payload.status),
        };
        contents.push(created);
        return { status: 201, data: created as T };
      },
      async patch<T>(apiPath: string, body?: unknown) {
        const payload = body as Record<string, unknown>;
        updatedPayloads.push({ apiPath, payload });
        return { status: 200, data: { id: "c-1", type: String(payload.type), slug: String(payload.slug) } as T };
      },
    };

    const options = {
      manifestPath,
      authorIdMap: new Map([[7, "u-7"]]),
      categoryIdMap: new Map([[11, "t-cat-11"]]),
      tagIdMap: new Map([[21, "t-tag-21"]]),
      warn: () => {},
    };

    const first = await migrateContents(wp, newsdify, options);
    assert.equal(first.created, 1);
    assert.equal(first.reused, 0);
    assert.equal(first.mediaCreated, 2);
    assert.equal(first.mediaFailed, 1);

    const payload = createdPayloads[0];
    assert.equal(payload.type, "article");
    assert.equal(payload.slug, "hello-world");
    assert.equal(payload.title, "Hello World ’Test’ & More");
    assert.equal(payload.excerpt, "Short & sweet intro…");
    assert.equal(payload.bodyFormat, "html");
    assert.equal(payload.status, "published");
    assert.equal(payload.authorId, "u-7");
    assert.equal(payload.publishedAt, "2024-06-15T10:20:30Z");
    assert.equal(payload.coverMediaId, "m-1");
    assert.deepEqual(payload.terms, [{ termId: "t-cat-11" }, { termId: "t-tag-21" }]);
    assert.deepEqual(payload.media, [
      { mediaId: "m-1", role: "cover", position: 0 },
      { mediaId: "m-2", role: "inline", position: 1 },
    ]);
    assert.ok(String(payload.bodyText).includes('src="/uploads/inline.jpg"'));
    assert.ok(String(payload.bodyText).includes('src="https://thirdparty.example/403.jpg"'));
    assert.ok(!String(payload.bodyText).includes("srcset="));
    assert.ok(String(payload.bodyText).includes('<a href="https://player.example/v/1">Embedded content</a>'));

    // Re-running must reuse existing content without creating duplicates.
    const second = await migrateContents(wp, newsdify, options);
    assert.equal(second.created, 0);
    assert.equal(second.updated, 0);
    assert.equal(second.reused, 1);
    assert.equal(createdPayloads.length, 1);
    assert.equal(updatedPayloads.length, 0);

    // Re-running with updateExisting must PATCH the existing content.
    const third = await migrateContents(wp, newsdify, { ...options, updateExisting: true });
    assert.equal(third.created, 0);
    assert.equal(third.updated, 1);
    assert.equal(third.reused, 0);
    assert.equal(updatedPayloads.length, 1);
    assert.equal(updatedPayloads[0].apiPath, "/api/admin/contents/c-1");
    assert.equal(updatedPayloads[0].payload.bodyFormat, "html");
    assert.equal(extractSlugFromUrl("https://relak.la/hello-world/"), "hello-world");

    const manifestEntries = readManifest(manifestPath);
    const contentActions = manifestEntries.filter((e) => e.entityType === "content").map((e) => e.action);
    assert.deepEqual(contentActions, ["created", "reused", "updated"]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
