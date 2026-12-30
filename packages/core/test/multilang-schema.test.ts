import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { contents, terms } from "../src/db/schema/index.ts";

const DRIZZLE_DIR = path.resolve(import.meta.dirname, "../drizzle");
const MIGRATION_FILE = path.join(DRIZZLE_DIR, "0001_multilang_locale.sql");
const JOURNAL_FILE = path.join(DRIZZLE_DIR, "meta/_journal.json");

test("contents and terms schemas define non-null locale and nullable translationGroupId with zero SQL defaults", () => {
  assert.equal(contents.locale.name, "locale");
  assert.equal(contents.locale.notNull, true);
  assert.equal(contents.locale.hasDefault, false);

  assert.equal(contents.translationGroupId.name, "translation_group_id");
  assert.equal(contents.translationGroupId.notNull, false);
  assert.equal(contents.translationGroupId.hasDefault, false);

  assert.equal(terms.locale.name, "locale");
  assert.equal(terms.locale.notNull, true);
  assert.equal(terms.locale.hasDefault, false);

  assert.equal(terms.translationGroupId.name, "translation_group_id");
  assert.equal(terms.translationGroupId.notNull, false);
  assert.equal(terms.translationGroupId.hasDefault, false);
});

test("0001_multilang_locale.sql performs safe 3-step backfill with zero ENUMs and zero DEFAULTs", () => {
  assert.ok(fs.existsSync(MIGRATION_FILE), "0001_multilang_locale.sql must exist");
  const sql = fs.readFileSync(MIGRATION_FILE, "utf8");

  assert.doesNotMatch(sql, /\bCREATE\s+TYPE\b/i);
  assert.doesNotMatch(sql, /\bENUM\s*\(/i);
  assert.doesNotMatch(sql, /\bDEFAULT\b/i);

  // 3-step backfill on contents
  assert.match(sql, /ALTER TABLE "contents" ADD COLUMN "locale" text;/i);
  assert.match(sql, /UPDATE "contents" SET "locale" = COALESCE\(/i);
  assert.match(sql, /ALTER TABLE "contents" ALTER COLUMN "locale" SET NOT NULL;/i);
  assert.match(sql, /ALTER TABLE "contents" ADD COLUMN "translation_group_id" uuid;/i);

  // 3-step backfill on terms
  assert.match(sql, /ALTER TABLE "terms" ADD COLUMN "locale" text;/i);
  assert.match(sql, /UPDATE "terms" SET "locale" = COALESCE\(/i);
  assert.match(sql, /ALTER TABLE "terms" ALTER COLUMN "locale" SET NOT NULL;/i);
  assert.match(sql, /ALTER TABLE "terms" ADD COLUMN "translation_group_id" uuid;/i);

  // Unique constraints swapped
  assert.match(sql, /DROP CONSTRAINT "contents_type_slug_unique"/i);
  assert.match(sql, /ADD CONSTRAINT "contents_type_locale_slug_unique" UNIQUE\("type","locale","slug"\)/i);
  assert.match(sql, /DROP CONSTRAINT "terms_taxonomy_slug_unique"/i);
  assert.match(sql, /ADD CONSTRAINT "terms_taxonomy_locale_slug_unique" UNIQUE\("taxonomy","locale","slug"\)/i);

  // Indexes created
  assert.match(sql, /CREATE INDEX "idx_contents_status_published" ON "contents" USING btree \("type","locale","status","published_at" DESC NULLS LAST\)/i);
  assert.match(sql, /CREATE INDEX "idx_contents_translation_group" ON "contents" USING btree \("translation_group_id"\)/i);
  assert.match(sql, /CREATE INDEX "idx_terms_translation_group" ON "terms" USING btree \("translation_group_id"\)/i);
  assert.match(sql, /CREATE INDEX "idx_terms_taxonomy_locale" ON "terms" USING btree \("taxonomy","locale"\)/i);

  // Journal updated
  const journal = JSON.parse(fs.readFileSync(JOURNAL_FILE, "utf8")) as {
    entries: Array<{ idx: number; tag: string }>;
  };
  assert.ok(
    journal.entries.some((e) => e.idx === 1 && e.tag === "0001_multilang_locale"),
    "meta/_journal.json must include entry idx 1 for 0001_multilang_locale"
  );
});
