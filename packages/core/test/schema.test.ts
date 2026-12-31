import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const CORE_DIR = path.resolve(import.meta.dirname, "..");
const DRIZZLE_DIR = path.join(CORE_DIR, "drizzle");
const DIST_INDEX = path.join(CORE_DIR, "dist/index.js");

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

const EXPECTED_INDEXES = [
  "idx_user_sessions_user",
  "idx_user_sessions_expires",
  "idx_user_tokens_user_type",
  "idx_user_tokens_expires",
  "idx_contents_search",
  "idx_contents_status_published",
  "idx_content_metadata_ns",
  "idx_term_metadata_ns",
  "idx_content_media_media",
  "idx_plugin_records_scope",
  "idx_plugin_records_data"
] as const;

function readInitialMigrationSql(): string {
  assert.ok(fs.existsSync(DRIZZLE_DIR), "packages/core/drizzle/ directory must exist");
  const sqlFiles = fs
    .readdirSync(DRIZZLE_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  assert.ok(sqlFiles.length >= 1, "at least one .sql migration must exist in packages/core/drizzle/");
  return fs.readFileSync(path.join(DRIZZLE_DIR, sqlFiles[0]), "utf8");
}

test("AC-1: initial SQL migration defines all 14 unqualified tables with zero ENUMs and zero DEFAULTs", () => {
  const sql = readInitialMigrationSql();

  // Zero PostgreSQL ENUM types
  assert.doesNotMatch(sql, /\bCREATE\s+TYPE\b/i, "migration must not define CREATE TYPE / ENUM");
  assert.doesNotMatch(sql, /\bENUM\s*\(/i, "migration must not use ENUM");

  // Zero SQL DEFAULT values
  assert.doesNotMatch(sql, /\bDEFAULT\b/i, "migration must not use SQL DEFAULT values");

  // All 14 tables present and unqualified (not schema-qualified like "public"."users")
  for (const table of EXPECTED_TABLES) {
    const createTableRegex = new RegExp(`CREATE\\s+TABLE\\s+"${table}"\\s*\\(`, "i");
    assert.match(sql, createTableRegex, `expected CREATE TABLE "${table}"`);
    assert.doesNotMatch(
      sql,
      new RegExp(`CREATE\\s+TABLE\\s+"[^"]+"\\."${table}"`, "i"),
      `table "${table}" must be unqualified`
    );
  }
});

test("AC-1: initial SQL migration includes all 11 indexes, generated search_vector, GIN jsonb_path_ops, and key constraints", () => {
  const sql = readInitialMigrationSql();

  for (const indexName of EXPECTED_INDEXES) {
    assert.match(sql, new RegExp(`CREATE\\s+INDEX\\s+"${indexName}"`, "i"), `expected index "${indexName}"`);
  }

  // contents.body and contents.body_text
  assert.match(sql, /"body"\s+text\s+NOT\s+NULL/i, "contents.body must be text NOT NULL");
  assert.match(sql, /"body_text"\s+text\s+NOT\s+NULL/i, "contents.body_text must be text NOT NULL");

  // contents.search_vector generated stored tsvector
  assert.match(
    sql,
    /"search_vector"\s+"?tsvector"?\s+GENERATED\s+ALWAYS\s+AS\s*\(/i,
    "contents.search_vector must be GENERATED ALWAYS AS (...) STORED"
  );
  assert.match(sql, /setweight\(to_tsvector\('simple',\s*coalesce\((?:"contents"\.)?"title",\s*''\)\),\s*'A'\)/i);
  assert.match(sql, /setweight\(to_tsvector\('simple',\s*coalesce\((?:"contents"\.)?"excerpt",\s*''\)\),\s*'B'\)/i);
  assert.match(sql, /setweight\(to_tsvector\('simple',\s*coalesce\((?:"contents"\.)?"body_text",\s*''\)\),\s*'C'\)/i);
  assert.match(sql, /\)\s+STORED/i);

  // idx_contents_status_published descending published_at
  assert.match(
    sql,
    /"idx_contents_status_published"[\s\S]*?\("type","status","published_at"\s+DESC(?:\s+NULLS\s+LAST)?\)/i,
    "idx_contents_status_published must index (type, status, published_at DESC)"
  );

  // plugin_records GIN index with jsonb_path_ops
  assert.match(
    sql,
    /"idx_plugin_records_data"[\s\S]*?USING\s+gin\s*\("data"\s+jsonb_path_ops\)/i,
    "idx_plugin_records_data must use GIN (data jsonb_path_ops)"
  );

  // Key ON DELETE rules
  assert.match(
    sql,
    /FOREIGN KEY\s*\("media_id"\)\s*REFERENCES\s*"public"\."media"\("id"\)\s*ON DELETE\s+restrict/i,
    "content_media.media_id must use ON DELETE restrict"
  );
  assert.match(
    sql,
    /FOREIGN KEY\s*\("parent_id"\)\s*REFERENCES\s*"public"\."terms"\("id"\)\s*ON DELETE\s+set null/i,
    "terms.parent_id must use ON DELETE set null"
  );
  assert.match(
    sql,
    /FOREIGN KEY\s*\("user_id"\)\s*REFERENCES\s*"public"\."users"\("id"\)\s*ON DELETE\s+cascade/i,
    "user_sessions/user_tokens.user_id must use ON DELETE cascade"
  );
  assert.match(
    sql,
    /FOREIGN KEY\s*\("content_id"\)\s*REFERENCES\s*"public"\."contents"\("id"\)\s*ON DELETE\s+cascade/i,
    "content_* tables must cascade on content_id delete"
  );

  // media.size_bytes is bigint
  assert.match(sql, /"size_bytes"\s+bigint\s+NOT\s+NULL/i, "media.size_bytes must be bigint NOT NULL");

  // Composite PKs
  assert.match(sql, /CONSTRAINT\s+"content_metadata_content_id_namespace_pk"\s+PRIMARY KEY\("content_id","namespace"\)/i);
  assert.match(sql, /CONSTRAINT\s+"term_metadata_term_id_namespace_pk"\s+PRIMARY KEY\("term_id","namespace"\)/i);
  assert.match(sql, /CONSTRAINT\s+"content_terms_content_id_term_id_pk"\s+PRIMARY KEY\("content_id","term_id"\)/i);
  assert.match(
    sql,
    /CONSTRAINT\s+"content_media_content_id_media_id_role_pk"\s+PRIMARY KEY\("content_id","media_id","role"\)/i
  );
  assert.match(sql, /CONSTRAINT\s+"media_terms_media_id_term_id_pk"\s+PRIMARY KEY\("media_id","term_id"\)/i);

  // Unique constraints
  assert.match(sql, /UNIQUE\("taxonomy","slug"\)/i);
  assert.match(sql, /UNIQUE\("type","slug"\)/i);
  assert.match(sql, /"users_email_unique"\s+UNIQUE\("email"\)/i);
  assert.match(sql, /"user_sessions_token_hash_unique"\s+UNIQUE\("token_hash"\)/i);
  assert.match(sql, /"user_tokens_token_hash_unique"\s+UNIQUE\("token_hash"\)/i);
  assert.match(sql, /"media_path_unique"\s+UNIQUE\("path"\)/i);
  assert.match(sql, /"redirects_from_path_unique"\s+UNIQUE\("from_path"\)/i);
});

test("AC-1: @newsdify/core exports schema and all 14 table definitions", async () => {
  const core = await import("../src/index.js");
  assert.ok(core.schema, "schema namespace must be exported from @newsdify/core");
  for (const table of EXPECTED_TABLES) {
    assert.ok(table in core, `table "${table}" must be exported from @newsdify/core`);
    assert.ok(table in core.schema, `table "${table}" must be on exported schema object`);
  }
});

test("AC-2: packages/core/dist/index.js externalizes drizzle-orm/* and pg/*", () => {
  assert.ok(fs.existsSync(DIST_INDEX), "packages/core/dist/index.js must exist (run pnpm build first)");
  const bundle = fs.readFileSync(DIST_INDEX, "utf8");
  assert.match(bundle, /from\s+["']drizzle-orm\/pg-core["']/, "drizzle-orm/pg-core must be imported externally");
  assert.doesNotMatch(bundle, /class\s+PgTable\b/, "drizzle-orm internals must not be bundled");
  assert.doesNotMatch(bundle, /PgDialect\b/, "drizzle-orm dialect internals must not be bundled");
});

test("SPEC-011: 0002_media_updated_at.sql adds media.updated_at via 3-step backfill with zero ENUMs and zero DEFAULTs", () => {
  const migrationPath = path.join(DRIZZLE_DIR, "0002_media_updated_at.sql");
  assert.ok(fs.existsSync(migrationPath), "0002_media_updated_at.sql must exist");
  const sql = fs.readFileSync(migrationPath, "utf8");

  assert.doesNotMatch(sql, /\bCREATE\s+TYPE\b/i, "migration must not define CREATE TYPE / ENUM");
  assert.doesNotMatch(sql, /\bENUM\s*\(/i, "migration must not use ENUM");
  assert.doesNotMatch(sql, /\bDEFAULT\b/i, "migration must not use SQL DEFAULT values");

  assert.match(sql, /ALTER\s+TABLE\s+"media"\s+ADD\s+COLUMN\s+"updated_at"\s+timestamp\s+with\s+time\s+zone;/i);
  assert.match(sql, /UPDATE\s+"media"\s+SET\s+"updated_at"\s*=\s*"created_at"\s+WHERE\s+"updated_at"\s+IS\s+NULL;/i);
  assert.match(sql, /ALTER\s+TABLE\s+"media"\s+ALTER\s+COLUMN\s+"updated_at"\s+SET\s+NOT\s+NULL;/i);

  const journalPath = path.join(DRIZZLE_DIR, "meta", "_journal.json");
  const journal = JSON.parse(fs.readFileSync(journalPath, "utf8")) as {
    entries: Array<{ idx: number; tag: string }>;
  };
  const entry = journal.entries.find((e) => e.tag === "0002_media_updated_at");
  assert.ok(entry, "journal must include 0002_media_updated_at");
  assert.equal(entry.idx, 2, "0002_media_updated_at must have idx 2");
});
