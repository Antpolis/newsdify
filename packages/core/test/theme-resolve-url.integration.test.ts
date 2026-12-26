import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { inArray } from "drizzle-orm";
import {
  createDatabase,
  runMigrations,
  resolveMigrationsFolder,
  media,
  terms,
  contents,
  content_terms,
  redirects
} from "../src/db/index.js";
import { resolveUrl } from "../src/theme/resolve-url.js";
import type { DatabaseConfig, SiteConfig } from "../src/interfaces/index.js";

function getTestDbConfig(): DatabaseConfig | null {
  const host = process.env.NEWSDIFY_TEST_DB_HOST;
  const database = process.env.NEWSDIFY_TEST_DB_DATABASE;
  const username = process.env.NEWSDIFY_TEST_DB_USERNAME;
  const password = process.env.NEWSDIFY_TEST_DB_PASSWORD;
  if (!host || !database || !username || password === undefined) {
    return null;
  }
  return {
    host,
    port: process.env.NEWSDIFY_TEST_DB_PORT
      ? Number(process.env.NEWSDIFY_TEST_DB_PORT)
      : 5432,
    username,
    password,
    database
  };
}

const testDbConfig = getTestDbConfig();
const skipReason = testDbConfig
  ? false
  : "NEWSDIFY_TEST_DB_* environment variables are not set";

const siteConfig: SiteConfig = {
  name: "Test Site",
  domain: "test.local",
  plugins: []
};

test(
  "resolveUrl resolves redirects, published Home/Category/Article/Page, pagination, and hides drafts",
  { skip: skipReason },
  async () => {
    const config = testDbConfig!;
    await runMigrations(config, { migrationsFolder: resolveMigrationsFolder() });

    const conn = createDatabase(config);
    const db = conn.db;
    const now = new Date();
    const prefix = `t15-${crypto.randomUUID().slice(0, 8)}`;

    const mediaIds: string[] = [];
    const termIds: string[] = [];
    const contentIds: string[] = [];
    const redirectIds: string[] = [];

    try {
      // Seed media
      const coverId = crypto.randomUUID();
      mediaIds.push(coverId);
      await db.insert(media).values({
        id: coverId,
        path: `/uploads/${prefix}-cover.jpg`,
        mimeType: "image/jpeg",
        sizeBytes: 12345,
        width: 1200,
        height: 630,
        alt: "Cover image",
        createdAt: now
      });

      // Seed category & tag
      const catId = crypto.randomUUID();
      const tagId = crypto.randomUUID();
      termIds.push(catId, tagId);
      await db.insert(terms).values([
        {
          id: catId,
          taxonomy: "category",
          slug: `${prefix}-tech`,
          name: `${prefix} Tech`,
          description: "Tech articles",
          parentId: null,
          coverMediaId: coverId,
          createdAt: now,
          updatedAt: now
        },
        {
          id: tagId,
          taxonomy: "tag",
          slug: `${prefix}-vue`,
          name: `${prefix} Vue`,
          description: "Vue tag",
          parentId: null,
          coverMediaId: null,
          createdAt: now,
          updatedAt: now
        }
      ]);

      // Seed 12 published articles + 1 draft article + 1 published page + 1 draft page
      const pubArticleSlugs: string[] = [];
      for (let i = 1; i <= 12; i++) {
        const id = crypto.randomUUID();
        const slug = `${prefix}-article-${String(i).padStart(2, "0")}`;
        contentIds.push(id);
        pubArticleSlugs.push(slug);
        await db.insert(contents).values({
          id,
          type: "article",
          slug,
          title: `Article ${i}`,
          excerpt: `Excerpt ${i}`,
          body: `<p>Body ${i}</p>`,
          bodyText: `Body ${i}`,
          status: "published",
          authorId: null,
          coverMediaId: i === 12 ? coverId : null,
          publishedAt: new Date(now.getTime() + i * 1000),
          createdAt: now,
          updatedAt: now
        });
        await db.insert(content_terms).values({
          contentId: id,
          termId: catId,
          isPrimary: true
        });
        if (i === 12) {
          await db.insert(content_terms).values({
            contentId: id,
            termId: tagId,
            isPrimary: false
          });
        }
      }

      const draftArticleId = crypto.randomUUID();
      const draftArticleSlug = `${prefix}-draft-article`;
      contentIds.push(draftArticleId);
      await db.insert(contents).values({
        id: draftArticleId,
        type: "article",
        slug: draftArticleSlug,
        title: "Secret Draft",
        excerpt: "Hidden",
        body: "<p>Hidden</p>",
        bodyText: "Hidden",
        status: "draft",
        authorId: null,
        coverMediaId: null,
        publishedAt: null,
        createdAt: now,
        updatedAt: now
      });

      const pubPageId = crypto.randomUUID();
      const pubPageSlug = `${prefix}-about`;
      const draftPageId = crypto.randomUUID();
      const draftPageSlug = `${prefix}-draft-page`;
      contentIds.push(pubPageId, draftPageId);
      await db.insert(contents).values([
        {
          id: pubPageId,
          type: "page",
          slug: pubPageSlug,
          title: "About Page",
          excerpt: "About excerpt",
          body: "<p>About body</p>",
          bodyText: "About body",
          status: "published",
          authorId: null,
          coverMediaId: coverId,
          publishedAt: now,
          createdAt: now,
          updatedAt: now
        },
        {
          id: draftPageId,
          type: "page",
          slug: draftPageSlug,
          title: "Draft Page",
          excerpt: "Hidden page",
          body: "<p>Hidden</p>",
          bodyText: "Hidden",
          status: "draft",
          authorId: null,
          coverMediaId: null,
          publishedAt: null,
          createdAt: now,
          updatedAt: now
        }
      ]);

      // Seed redirects: safe 301, safe 302, unsafe protocol-relative, unsafe javascript:
      const r301 = crypto.randomUUID();
      const r302 = crypto.randomUUID();
      const rUnsafe1 = crypto.randomUUID();
      const rUnsafe2 = crypto.randomUUID();
      redirectIds.push(r301, r302, rUnsafe1, rUnsafe2);
      await db.insert(redirects).values([
        {
          id: r301,
          fromPath: `/${prefix}-old`,
          toPath: `/article/${pubArticleSlugs[11]}`,
          statusCode: 301,
          createdAt: now
        },
        {
          id: r302,
          fromPath: `/${prefix}-temp`,
          toPath: `/${pubPageSlug}`,
          statusCode: 302,
          createdAt: now
        },
        {
          id: rUnsafe1,
          fromPath: `/${prefix}-evil-proto`,
          toPath: "//evil.example/phish",
          statusCode: 301,
          createdAt: now
        },
        {
          id: rUnsafe2,
          fromPath: `/${prefix}-evil-js`,
          toPath: "javascript:alert(1)",
          statusCode: 301,
          createdAt: now
        }
      ]);

      // 1. Safe redirects (with trailing slash normalization)
      const res301 = await resolveUrl(db, `/${prefix}-old/`, {}, siteConfig);
      assert.equal(res301.kind, "redirect");
      assert.equal(res301.statusCode, 301);
      assert.equal(res301.toPath, `/article/${pubArticleSlugs[11]}`);

      const res302 = await resolveUrl(db, `/${prefix}-temp`, {}, siteConfig);
      assert.equal(res302.kind, "redirect");
      assert.equal(res302.statusCode, 302);
      assert.equal(res302.toPath, `/${pubPageSlug}`);

      // 2. Unsafe redirect targets are rejected (fall through to not_found)
      const resEvil1 = await resolveUrl(db, `/${prefix}-evil-proto`, {}, siteConfig);
      assert.equal(resEvil1.kind, "not_found");
      assert.equal(resEvil1.statusCode, 404);

      const resEvil2 = await resolveUrl(db, `/${prefix}-evil-js`, {}, siteConfig);
      assert.equal(resEvil2.kind, "not_found");
      assert.equal(resEvil2.statusCode, 404);

      // 3. Home page 1 (10 per page) and page 2
      const home1 = await resolveUrl(db, "/", {}, siteConfig);
      assert.equal(home1.kind, "home");
      assert.equal(home1.statusCode, 200);
      assert.equal(home1.pageContext.articles?.length, 10);
      assert.equal(home1.pageContext.pagination?.page, 1);
      assert.equal(home1.pageContext.pagination?.perPage, 10);
      assert.ok((home1.pageContext.pagination?.total ?? 0) >= 12);
      assert.ok(home1.pageContext.articles?.every((a) => a.slug !== draftArticleSlug));

      // Latest seeded article (12) should be first on page 1 with cover & primaryCategory
      const firstArticle = home1.pageContext.articles?.[0];
      assert.equal(firstArticle?.slug, pubArticleSlugs[11]);
      assert.equal(firstArticle?.cover?.url, `/uploads/${prefix}-cover.jpg`);
      assert.equal(firstArticle?.primaryCategory?.slug, `${prefix}-tech`);

      const home2 = await resolveUrl(db, "/", { page: "2" }, siteConfig);
      assert.equal(home2.kind, "home");
      assert.equal(home2.pageContext.pagination?.page, 2);
      assert.ok((home2.pageContext.articles?.length ?? 0) >= 2);

      // Negative/invalid page clamps to 1
      const homeClamped = await resolveUrl(db, "/", { page: "-3" }, siteConfig);
      assert.equal(homeClamped.kind, "home");
      assert.equal(homeClamped.pageContext.pagination?.page, 1);

      // 4. Category archive (10 on page 1, 2 on page 2) + missing category -> 404
      const cat1 = await resolveUrl(db, `/category/${prefix}-tech`, {}, siteConfig);
      assert.equal(cat1.kind, "category");
      assert.equal(cat1.statusCode, 200);
      assert.equal(cat1.pageContext.category?.cover?.url, `/uploads/${prefix}-cover.jpg`);
      assert.equal(cat1.pageContext.articles?.length, 10);
      assert.equal(cat1.pageContext.pagination?.total, 12);
      assert.equal(cat1.pageContext.pagination?.totalPages, 2);

      const cat2 = await resolveUrl(db, `/category/${prefix}-tech`, { page: "2" }, siteConfig);
      assert.equal(cat2.kind, "category");
      assert.equal(cat2.pageContext.articles?.length, 2);

      const catMissing = await resolveUrl(db, `/category/${prefix}-missing`, {}, siteConfig);
      assert.equal(catMissing.kind, "not_found");
      assert.equal(catMissing.statusCode, 404);
      assert.ok((catMissing.pageContext.categories?.length ?? 0) >= 1);

      // 5. Article published (with cover, categories, tags) vs draft (404)
      const artPub = await resolveUrl(db, `/article/${pubArticleSlugs[11]}`, {}, siteConfig);
      assert.equal(artPub.kind, "article");
      assert.equal(artPub.statusCode, 200);
      assert.equal(artPub.pageContext.article?.cover?.url, `/uploads/${prefix}-cover.jpg`);
      assert.equal(artPub.pageContext.article?.categories?.[0]?.slug, `${prefix}-tech`);
      assert.equal(artPub.pageContext.article?.tags?.[0]?.slug, `${prefix}-vue`);

      const artDraft = await resolveUrl(db, `/article/${draftArticleSlug}`, {}, siteConfig);
      assert.equal(artDraft.kind, "not_found");
      assert.equal(artDraft.statusCode, 404);

      // 6. Page published vs draft (404)
      const pagePub = await resolveUrl(db, `/${pubPageSlug}`, {}, siteConfig);
      assert.equal(pagePub.kind, "page");
      assert.equal(pagePub.statusCode, 200);
      assert.equal(pagePub.pageContext.page?.cover?.url, `/uploads/${prefix}-cover.jpg`);

      const pageDraft = await resolveUrl(db, `/${draftPageSlug}`, {}, siteConfig);
      assert.equal(pageDraft.kind, "not_found");
      assert.equal(pageDraft.statusCode, 404);
    } finally {
      if (redirectIds.length > 0) {
        await db.delete(redirects).where(inArray(redirects.id, redirectIds));
      }
      if (contentIds.length > 0) {
        await db.delete(contents).where(inArray(contents.id, contentIds));
      }
      if (termIds.length > 0) {
        await db.delete(terms).where(inArray(terms.id, termIds));
      }
      if (mediaIds.length > 0) {
        await db.delete(media).where(inArray(media.id, mediaIds));
      }
      await conn.close();
    }
  }
);
