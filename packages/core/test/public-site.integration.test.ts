import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import net, { type AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import {
  content_terms,
  contents,
  createDatabase,
  redirects,
  runMigrations,
  terms
} from "../src/db/index.js";
import { startWebsiteServer } from "../src/server.js";

const dbHost = process.env.NEWSDIFY_TEST_DB_HOST;
const dbPort = process.env.NEWSDIFY_TEST_DB_PORT
  ? Number(process.env.NEWSDIFY_TEST_DB_PORT)
  : 5432;
const dbUser = process.env.NEWSDIFY_TEST_DB_USERNAME;
const dbPassword = process.env.NEWSDIFY_TEST_DB_PASSWORD;
const dbName = process.env.NEWSDIFY_TEST_DB_DATABASE;

const hasTestDb = Boolean(dbHost && dbUser && dbPassword && dbName);

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address() as AddressInfo;
      srv.close(() => resolve(port));
    });
  });
}

test(
  "E2E public site SSR, theme CSS, hooks, redirects, and ADR-003 coexistence",
  { skip: !hasTestDb },
  async () => {
    const dbConfig = {
      host: dbHost!,
      port: dbPort,
      username: dbUser!,
      password: dbPassword!,
      database: dbName!
    };

    const tempSiteDir = await mkdtemp(path.join(os.tmpdir(), "newsdify-e2e-site-"));
    const themesDir = path.resolve(process.cwd(), "../../site/default/themes");
    await writeFile(
      path.join(tempSiteDir, "newsdify.config.json"),
      JSON.stringify({ name: "E2E Daily", domain: "https://e2e.example.com", theme: "default" }),
      "utf-8"
    );

    const conn = createDatabase(dbConfig);
    await runMigrations(dbConfig);

    const now = new Date();
    const runId = Date.now().toString(36);
    const catSlug = `news-${runId}`;
    const artSlug = `hello-${runId}`;
    const draftSlug = `draft-${runId}`;
    const pageSlug = `about-${runId}`;
    const redirFrom = `/old-${runId}`;
    const unsafeFrom = `/unsafe-${runId}`;

    const [cat] = await conn.db
      .insert(terms)
      .values({
        id: randomUUID(),
        taxonomy: "category",
        name: "E2E News",
        slug: catSlug,
        description: "Category for E2E",
        createdAt: now,
        updatedAt: now
      })
      .returning();

    // Seed 12 published articles for pagination (?page=2)
    for (let i = 1; i <= 12; i++) {
      const slug = i === 1 ? artSlug : `story-${runId}-${i}`;
      const [art] = await conn.db
        .insert(contents)
        .values({
          id: randomUUID(),
          type: "article",
          title: `E2E Article ${i}`,
          slug,
          excerpt: `Excerpt ${i}`,
          body: `<p>Body content ${i}</p>`,
          bodyText: `Body content ${i}`,
          status: "published",
          publishedAt: new Date(now.getTime() + i * 1000),
          createdAt: now,
          updatedAt: now
        })
        .returning();

      await conn.db.insert(content_terms).values({
        contentId: art.id,
        termId: cat.id,
        isPrimary: true
      });
    }

    // Draft article must return 404
    await conn.db.insert(contents).values({
      id: randomUUID(),
      type: "article",
      title: "Secret Draft",
      slug: draftSlug,
      excerpt: "",
      body: "<p>Hidden</p>",
      bodyText: "Hidden",
      status: "draft",
      createdAt: now,
      updatedAt: now
    });

    // Published page
    await conn.db.insert(contents).values({
      id: randomUUID(),
      type: "page",
      title: "About E2E",
      slug: pageSlug,
      excerpt: "",
      body: "<p>About page body</p>",
      bodyText: "About page body",
      status: "published",
      publishedAt: now,
      createdAt: now,
      updatedAt: now
    });

    // Safe 301 redirect & unsafe redirect
    await conn.db.insert(redirects).values([
      {
        id: randomUUID(),
        fromPath: redirFrom,
        toPath: `/article/${artSlug}`,
        statusCode: 301,
        createdAt: now
      },
      {
        id: randomUUID(),
        fromPath: unsafeFrom,
        toPath: "javascript:alert(1)",
        statusCode: 301,
        createdAt: now
      }
    ]);

    const port = await getFreePort();
    const { runtime } = await startWebsiteServer({
      siteDir: tempSiteDir,
      themesDir,
      database: dbConfig,
      port,
      host: "127.0.0.1",
      logger: false
    });
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      assert.equal(runtime.loadedTheme?.id, "default");

      // Home (/)
      const homeRes = await fetch(`${baseUrl}/`);
      assert.equal(homeRes.status, 200);
      const homeHtml = await homeRes.text();
      assert.match(homeHtml, /E2E Daily/);
      assert.match(homeHtml, /E2E Article 12/);

      // Pagination (?page=2)
      const page2Res = await fetch(`${baseUrl}/?page=2`);
      assert.equal(page2Res.status, 200);
      const page2Html = await page2Res.text();
      assert.match(page2Html, /E2E Article 1/);

      // Category (/category/:slug)
      const catRes = await fetch(`${baseUrl}/category/${catSlug}`);
      assert.equal(catRes.status, 200);
      const catHtml = await catRes.text();
      assert.match(catHtml, /E2E News/);

      // Article (/article/:slug)
      const artRes = await fetch(`${baseUrl}/article/${artSlug}`);
      assert.equal(artRes.status, 200);
      const artHtml = await artRes.text();
      assert.match(artHtml, /E2E Article 1/);
      assert.match(artHtml, /Body content 1/);

      // Page (/:slug)
      const pageRes = await fetch(`${baseUrl}/${pageSlug}`);
      assert.equal(pageRes.status, 200);
      const pageHtml = await pageRes.text();
      assert.match(pageHtml, /About E2E/);

      // 301 redirect
      const redirRes = await fetch(`${baseUrl}${redirFrom}`, { redirect: "manual" });
      assert.equal(redirRes.status, 301);
      assert.equal(redirRes.headers.get("location"), `/article/${artSlug}`);

      // Unsafe redirect ignored (404)
      const unsafeRes = await fetch(`${baseUrl}${unsafeFrom}`, { redirect: "manual" });
      assert.equal(unsafeRes.status, 404);

      // 404 via theme 404.vue
      const notFoundRes = await fetch(`${baseUrl}/does-not-exist-${runId}`);
      assert.equal(notFoundRes.status, 404);
      const notFoundHtml = await notFoundRes.text();
      assert.match(notFoundHtml, /404/);

      // Draft hiding (404)
      const draftRes = await fetch(`${baseUrl}/article/${draftSlug}`);
      assert.equal(draftRes.status, 404);

      // Theme CSS serving + nosniff
      const cssRes = await fetch(`${baseUrl}/themes/default/theme.css`);
      assert.equal(cssRes.status, 200);
      assert.match(cssRes.headers.get("content-type") ?? "", /text\/css/);
      assert.equal(cssRes.headers.get("x-content-type-options"), "nosniff");

      // Path traversal rejected
      const traversalRes = await fetch(`${baseUrl}/themes/default/..%2Ftheme.json`);
      assert.equal(traversalRes.status, 404);

      // Coexistence with /health, /ready, /api/admin/*, /admin/*
      const healthRes = await fetch(`${baseUrl}/health`);
      assert.equal(healthRes.status, 200);

      const readyRes = await fetch(`${baseUrl}/ready`);
      assert.equal(readyRes.status, 200);

      const apiAdminRes = await fetch(`${baseUrl}/api/admin/nonexistent`);
      assert.equal(apiAdminRes.status, 404);
      assert.match(apiAdminRes.headers.get("content-type") ?? "", /application\/json/);

      // POST to unknown path does NOT hit public GET/HEAD catch-all
      const postRes = await fetch(`${baseUrl}/unknown-post-${runId}`, { method: "POST" });
      assert.equal(postRes.status, 404);
      assert.doesNotMatch(postRes.headers.get("content-type") ?? "", /text\/html.*E2E Daily/);
    } finally {
      await runtime.close();
      await conn.close();
      await rm(tempSiteDir, { recursive: true, force: true });
    }
  }
);
