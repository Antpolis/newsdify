import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { sql } from "drizzle-orm";
import {
  createDatabase,
  runMigrations,
  resolveMigrationsFolder,
  media,
  terms,
  contents,
  content_metadata,
  content_media
} from "../src/db/index.js";
import type { DatabaseConfig } from "../src/interfaces/index.js";

const EXPECTED_TABLES = [
  "users",
  "user_sessions",
  "user_tokens",
  "media",
  "terms",
  "contents",
  "content_metadata",
  "term_metadata",
  "content_terms",
  "content_media",
  "media_terms",
  "settings",
  "redirects",
  "plugin_records"
] as const;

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

test(
  "AC-10: runMigrations creates all 14 empty tables and is idempotent on second run",
  { skip: skipReason },
  async () => {
    const config = testDbConfig!;
    const migrationsFolder = resolveMigrationsFolder();

    // First run creates schema
    await runMigrations(config, { migrationsFolder });
    // Second run must succeed idempotently
    await runMigrations(config, { migrationsFolder });

    const conn = createDatabase(config);
    try {
      await conn.ping();

      const tablesRes = await conn.pool.query<{ table_name: string }>(
        `SELECT table_name FROM information_schema.tables
         WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
         ORDER BY table_name`
      );
      const tableNames = tablesRes.rows.map((r) => r.table_name);

      for (const expected of EXPECTED_TABLES) {
        assert.ok(
          tableNames.includes(expected),
          `expected table "${expected}" in public schema`
        );
      }

      // Verify zero seed data
      for (const expected of EXPECTED_TABLES) {
        const countRes = await conn.pool.query<{ count: string }>(
          `SELECT COUNT(*)::text AS count FROM "${expected}"`
        );
        assert.equal(
          countRes.rows[0].count,
          "0",
          `table "${expected}" must be empty after initial migration`
        );
      }
    } finally {
      await conn.close();
    }
  }
);

test(
  "AC-10: contents.search_vector auto-populates and FK ON DELETE rules enforce properly",
  { skip: skipReason },
  async () => {
    const config = testDbConfig!;
    const conn = createDatabase(config);
    const now = new Date();
    const mediaId = crypto.randomUUID();
    const contentId = crypto.randomUUID();
    const parentTermId = crypto.randomUUID();
    const childTermId = crypto.randomUUID();

    try {
      // Insert media, content, metadata, and content_media
      await conn.db.insert(media).values({
        id: mediaId,
        path: `/uploads/${mediaId}.png`,
        mimeType: "image/png",
        sizeBytes: 1024,
        width: 100,
        height: 100,
        alt: "test",
        createdAt: now
      });

      await conn.db.insert(contents).values({
        id: contentId,
        type: "post",
        slug: `test-post-${contentId.slice(0, 8)}`,
        title: "PostgreSQL Migrations",
        excerpt: "Idempotent schema setup",
        body: "<p>Rendered HTML</p>",
        bodyText: "Plain searchable text about newsdify",
        status: "published",
        authorId: null,
        coverMediaId: mediaId,
        publishedAt: now,
        createdAt: now,
        updatedAt: now
      });

      await conn.db.insert(content_metadata).values({
        contentId,
        namespace: "core",
        data: { seo: true },
        updatedAt: now
      });

      await conn.db.insert(content_media).values({
        contentId,
        mediaId,
        role: "inline",
        position: 0
      });

      // Verify search_vector matches to_tsquery('simple', ...)
      const searchRows = await conn.db
        .select({ id: contents.id })
        .from(contents)
        .where(
          sql`${contents.searchVector} @@ to_tsquery('simple', 'newsdify')`
        );
      assert.equal(searchRows.length, 1);
      assert.equal(searchRows[0].id, contentId);

      // Verify FK ON DELETE RESTRICT on content_media.media_id
      await assert.rejects(
        async () => {
          await conn.pool.query(`DELETE FROM media WHERE id = $1`, [mediaId]);
        },
        (err: { code?: string }) => {
          assert.equal(err.code, "23503");
          return true;
        }
      );

      // Verify FK ON DELETE CASCADE on content_metadata.content_id
      await conn.pool.query(`DELETE FROM contents WHERE id = $1`, [contentId]);
      const metaAfterDelete = await conn.pool.query(
        `SELECT 1 FROM content_metadata WHERE content_id = $1`,
        [contentId]
      );
      assert.equal(metaAfterDelete.rowCount, 0);

      // Now media can be deleted cleanly (content_media cascaded with content)
      await conn.pool.query(`DELETE FROM media WHERE id = $1`, [mediaId]);

      // Verify FK ON DELETE SET NULL on terms.parent_id
      await conn.db.insert(terms).values({
        id: parentTermId,
        taxonomy: "category",
        slug: `parent-${parentTermId.slice(0, 8)}`,
        name: "Parent",
        description: "",
        parentId: null,
        coverMediaId: null,
        createdAt: now,
        updatedAt: now
      });
      await conn.db.insert(terms).values({
        id: childTermId,
        taxonomy: "category",
        slug: `child-${childTermId.slice(0, 8)}`,
        name: "Child",
        description: "",
        parentId: parentTermId,
        coverMediaId: null,
        createdAt: now,
        updatedAt: now
      });

      await conn.pool.query(`DELETE FROM terms WHERE id = $1`, [parentTermId]);
      const childAfter = await conn.pool.query<{ parent_id: string | null }>(
        `SELECT parent_id FROM terms WHERE id = $1`,
        [childTermId]
      );
      assert.equal(childAfter.rows[0].parent_id, null);

      // Clean up test term
      await conn.pool.query(`DELETE FROM terms WHERE id = $1`, [childTermId]);
    } finally {
      await conn.close();
    }
  }
);
