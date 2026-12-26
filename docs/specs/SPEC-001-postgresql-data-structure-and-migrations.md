---
id: SPEC-001
title: PostgreSQL Data Structure, Migrations & Runtime Persistence
status: Approved (Ready for Execution)
owner: strategist (Business Sections) / tech-lead (Technical Sections)
repo: Antpolis/newsdify
milestone: https://github.com/Antpolis/newsdify/milestone/1
created: 2026-12-26
updated: 2026-12-26
sources_of_truth:
  - docs/data-architecture.md
  - docs/architecture.md
  - .agents/rules/architecture.md
  - AGENTS.md
---

# SPEC-001: PostgreSQL Data Structure, Migrations & Runtime Persistence

## 1. Problem Statement

Newsdify's 14-table PostgreSQL data model and Drizzle ORM technical direction are fully documented in [docs/data-architecture.md](../data-architecture.md) and [AGENTS.md](../../AGENTS.md), but the codebase currently has no database layer:

- Neither `drizzle-orm`, `pg`, nor `drizzle-kit` is installed in the workspace.
- There are no Drizzle table schemas, generated SQL migrations, or migration runner scripts to initialize or evolve a site's PostgreSQL database.
- `startWebsiteServer()` parses database configuration (`DatabaseConfig` / `NEWSDIFY_SECRET_DB_*`), but never opens a PostgreSQL connection or verifies database reachability.
- `CoreDataStore` (`ctx.data`) stores plugin data exclusively in an in-memory `Map`, meaning all plugin state is lost on process restart and cannot survive horizontal scaling or graceful supervisor-driven reloads.
- `@newsdify/cli` exposes no command to migrate a site's database.

Without a working, migration-backed PostgreSQL foundation, Newsdify cannot persist site content, metadata, auth state, settings, redirects, or plugin collections, nor can it support subsequent CMS features (content CRUD, auth, routing, themes, media management) or real multi-site hosting deployments.

## 2. Business Value

- **Unlocks durable CMS & plugin persistence:** Moves Newsdify from an ephemeral in-memory prototype to a real PostgreSQL-backed platform where site data and plugin records survive restarts, deployments, and horizontal scaling.
- **Reproducible per-site provisioning:** Gives operators and developers a single, idempotent, explicit migration workflow (`newsdify db migrate`) to provision isolated per-site databases predictably across local development, CI, Docker, and shared hosting.
- **Preserves Newsdify's extensibility and security moat:** Enforces the "no SQL `ENUM`s, no SQL `DEFAULT`s, managed `plugin_records` only" contract from day one—allowing plugins to extend content types, roles, taxonomies, and collections without ever running raw SQL or DDL migrations.
- **Production-ready operational safety:** Fail-fast startup on bad DB credentials, active `/ready` database health checks, and explicit (non-automatic) migrations align directly with Newsdify's supervisor-driven zero-downtime reload model ([ADR-001](../adr/ADR-001-in-process-plugin-architecture.md)).
- **Future-proof multisite foundation:** Keeping v1 table definitions unqualified in the default `public` schema with isolated per-site databases allows future multisite hosting to adopt per-site PostgreSQL schemas (`search_path`) cleanly without schema rewrites.

## 3. Success Metrics

The delivery of this specification is successful when all of the following are verifiably true:

1. **Complete 14-table schema fidelity:** All 14 tables, columns, primary keys, unique constraints, foreign keys (`ON DELETE CASCADE` / `SET NULL` / `RESTRICT`), generated `contents.search_vector` (`tsvector` + GIN index), and `plugin_records` GIN (`jsonb_path_ops`) index match [docs/data-architecture.md](../data-architecture.md) exactly, with **0** PostgreSQL `ENUM` types and **0** SQL column `DEFAULT` clauses.
2. **Idempotent, drift-free migrations:** Running `newsdify db migrate` against an empty PostgreSQL database creates all 14 tables cleanly (exit code `0`); re-running it against an already-migrated database is a safe no-op (exit code `0`); regenerating migrations from the schema produces zero drift.
3. **Durable, isolated plugin persistence:** Data inserted by a plugin via `ctx.data.insert()` persists in PostgreSQL `plugin_records` across server restarts, is strictly scoped by `(plugin_id, collection)` so plugins cannot collide or read each other's records, and continues to enforce `plugin.json` collection permissions (`PermissionError`).
4. **Operational readiness & fail-fast safety:**
   - When database configuration is provided and reachable, `startWebsiteServer()` connects cleanly, `/ready` performs an active `db.ping()` check, and graceful shutdown drains HTTP traffic before closing the database pool.
   - When database configuration is explicitly provided but invalid or unreachable, `startWebsiteServer()` fails fast on boot (never silently falling back to in-memory storage).
   - When no database configuration is provided (e.g., offline unit tests and fixtures), the runtime uses `InMemoryDataStore` cleanly so `pnpm test` remains fast and runnable without a live PostgreSQL instance.
5. **Zero secret leakage & clean package boundaries:** Database passwords and `NEWSDIFY_SECRET_*` values are never logged or exposed to plugins, `@newsdify/sdk` remains zero-dependency, and `pnpm build`, `pnpm test`, and `pnpm lint` all pass.

## 4. Goals

1. **Implement the 14-table Drizzle ORM schema** in `@newsdify/core` covering:
   - Core entities: `users`, `user_sessions`, `user_tokens`, `media` (`size_bytes` as `bigint({ mode: "number" })`), `terms`, `contents` (including `body text NOT NULL` for rendered HTML, `body_text text NOT NULL` for plain text / Markdown entered in the editor, and generated `search_vector tsvector`).
   - Namespaced metadata & relationships: `content_metadata`, `term_metadata`, `content_terms`, `content_media`, `media_terms`.
   - Site-wide & plugin storage: `settings`, `redirects`, `plugin_records`.
2. **Generate and package SQL migrations + an idempotent migration runner** in `@newsdify/core` that applies migrations cleanly to the target site database (`public` schema in v1, unqualified table names) without seeding data.
3. **Wire PostgreSQL into the website runtime (`startWebsiteServer()`):**
   - Establish and manage a real PostgreSQL connection pool using `DatabaseConfig` / `NEWSDIFY_SECRET_DB_*`.
   - Fail fast on boot when DB credentials are explicitly configured and unreachable.
   - Perform an active `db.ping()` in `/ready` when a database is attached (keeping `/health` lightweight and DB-free).
   - Close the DB pool cleanly during graceful shutdown (`SIGTERM`/`SIGINT` / `runtime.close()`).
4. **Back `CoreDataStore` (`ctx.data`) with PostgreSQL `plugin_records`:**
   - Scope storage by `(plugin_id, collection)` in both `PostgresDataStore` and `InMemoryDataStore`.
   - Use `PostgresDataStore` whenever PostgreSQL is configured, and `InMemoryDataStore` when no DB config is supplied (for offline unit tests and fixtures).
5. **Expose an explicit CLI migration command (`newsdify db migrate`)** in `@newsdify/cli` using the same database configuration and secret-handling conventions as `newsdify start`/`dev`, with clear non-zero exit codes on invalid config or connection failure.

## 5. Non-Goals

The following are explicitly **out of scope** for SPEC-001:

- **Automatic migrations on server boot:** `startWebsiteServer()` must not run migrations automatically; operators and deploy pipelines run `newsdify db migrate` explicitly.
- **Initial seed data or fixture population:** Migrations produce an empty 14-table schema only (no default admin user, default `settings` rows, or sample content).
- **Content, Media, Term, Auth, Settings, or Redirect business APIs / CRUD endpoints / repositories:** This spec establishes the schema, migrations, runtime DB connection, and `plugin_records`-backed `ctx.data` store—not higher-level CMS domain services or REST/admin routes.
- **Multi-database or runtime PostgreSQL `search_path` / custom schema switching:** v1 targets the default `public` schema in one isolated PostgreSQL database per website. (Table definitions stay unqualified so schema-per-site multisite can be added in a future spec.)
- **Plugin-managed SQL or DDL migrations:** Plugins remain restricted to `ctx.data` backed by `plugin_records` and never execute raw SQL or schema changes.
- **Changing the `@newsdify/sdk` plugin contract:** `ScopedDataStore` (`find`, `insert`) and `@newsdify/sdk`'s zero-dependency status remain unchanged.
- **Migration rollback/down scripts, connection pooling proxies (e.g., PgBouncer), or read-replica routing.**

## 6. Stakeholders

| Stakeholder | Role / Interest | Primary Need from SPEC-001 |
| --- | --- | --- |
| **Founder / Product Owner** | Platform owner & architect | Faithful implementation of `docs/data-architecture.md`, clean multi-site isolation path, and strict adherence to architectural guardrails. |
| **Site Operators / Self-Hosters** | Deploy & operate Newsdify sites | Predictable, idempotent `newsdify db migrate` workflow, fail-fast startup errors, accurate `/ready` health probes, and zero password leakage in logs. |
| **Core Platform Developers** | Build CMS features on `@newsdify/core` | Typed Drizzle schema, clean DB connection lifecycle, and fast offline `pnpm test` runs without requiring a local Postgres instance for unit tests. |
| **Plugin Developers** | Build plugins against `@newsdify/sdk` | Durable, isolated `ctx.data` persistence backed by `plugin_records` with zero breaking changes to `@newsdify/sdk`. |

## 7. Constraints

1. **PostgreSQL + Drizzle ORM only:** Sole database engine is PostgreSQL (`host`, `port`, `username`, `password`, `database`) via `drizzle-orm` + `pg` + `drizzle-kit`.
2. **No SQL `ENUM` types and no SQL `DEFAULT` values:** All extensible fields (`type`, `role`, `status`, `taxonomy`, token `type`) must be plain `text`; defaults and validation live strictly in TypeScript application code.
3. **One isolated database & credentials per website:** No `site_id` column on core tables. Keep table definitions unqualified (targeting `public` in v1) to preserve future per-site PostgreSQL schema support.
4. **Strict security & secret handling:**
   - Never persist plaintext passwords, session tokens, or API tokens (`password_hash` / `token_hash` only).
   - Preserve `NEWSDIFY_SECRET_*` stripping from `process.env` before any plugin code is imported.
   - Never log database passwords or raw connection URLs containing credentials.
5. **Package & folder boundaries:**
   - `@newsdify/sdk` must remain zero-dependency; plugins never import `@newsdify/core` internals.
   - Database schema, migration files, and runtime DB logic live in platform packages (`packages/core`, `packages/cli`), never in `site/`.
   - Plugins must never run raw SQL or DDL; plugin data lives exclusively in `plugin_records` via `ctx.data` with `plugin.json` permission enforcement.
6. **JSON-safe numeric file sizes:** `media.size_bytes` must use `bigint({ mode: "number" })` so file sizes serialize cleanly in JSON APIs (safe up to 9 PB).
7. **Canonical documentation location (founder override):** This SPEC and related project documentation live in the repository's `docs/` directory (`docs/specs/SPEC-001-postgresql-data-structure-and-migrations.md`).

## 8. Functional Requirements

- **FR-1 (14-Table Drizzle Schema):** `@newsdify/core` must define Drizzle ORM (`drizzle-orm/pg-core`) table definitions for all 14 tables specified in [docs/data-architecture.md](../data-architecture.md), with zero PostgreSQL `ENUM` types and zero SQL column `DEFAULT` clauses.
- **FR-2 (Initial SQL Migration & Drift-Free Generation):** `@newsdify/core` must include a `drizzle.config.ts` and committed SQL migration artifacts under `packages/core/drizzle/` generated via `drizzle-kit generate`. Re-running `drizzle-kit generate` against the same schema must produce zero schema drift.
- **FR-3 (Idempotent Migration Runner):** `@newsdify/core` must export `runMigrations(config, options?)` that applies pending SQL migrations to the configured PostgreSQL database using `drizzle-orm/node-postgres/migrator`, leaves the database with all 14 empty tables (no seed rows), is idempotent on repeated invocations, and always closes its connection pool in a `finally` block.
- **FR-4 (Explicit CLI Migration Command):** `@newsdify/cli` must expose `newsdify db migrate` supporting `--db-host`, `--db-port`, `--db-user`, `--db-password`, `--db-name` flags and `NEWSDIFY_SECRET_DB_*` environment variable fallback. Migrations must never execute automatically during `newsdify start` or `newsdify dev`.
- **FR-5 (PostgreSQL Connection Lifecycle in `startWebsiteServer()`):** When database configuration is provided (via `options.database` or `NEWSDIFY_SECRET_DB_*`, captured and stripped before plugin load), `startWebsiteServer()` must open a PostgreSQL connection pool, verify connectivity (`SELECT 1`), fail fast on connection error (closing the pool before throwing), and attach a `PostgresDataStore` to `WebsiteRuntime`. When no database configuration is provided, `startWebsiteServer()` and `createWebsiteRuntime()` must use `InMemoryDataStore`.
- **FR-6 (Scoped Plugin Data Persistence):** Both `InMemoryDataStore` and `PostgresDataStore` must scope `find` and `insert` operations by `(pluginId, collection)` while preserving `plugin.json` `permissions.collections` enforcement (`PermissionError`). `PostgresDataStore` must persist records in `plugin_records` and return `DataRecord` objects with `{ ...data, id }`.
- **FR-7 (Active Readiness & Graceful Shutdown):** When a database is attached, `GET /ready` must execute a lightweight `db.ping()` (`SELECT 1`) and return `503` if the database is unreachable (while `GET /health` remains DB-free). `runtime.close()` must drain the HTTP server, stop the Ts.ED platform, and then close the PostgreSQL pool (`pool.end()`).

---

## 9. Technical Requirements

- **Dependencies (`packages/core/package.json`):**
  - Runtime dependencies: `drizzle-orm`, `pg`.
  - Dev dependencies: `drizzle-kit`, `@types/pg`.
  - `@newsdify/sdk` must remain zero-dependency.
- **Vite/Rolldown Externalization (`packages/core/vite.config.ts`):**
  - Update `external` so both exact dependency names and subpath imports (e.g., `drizzle-orm/pg-core`, `drizzle-orm/node-postgres`, `drizzle-orm/node-postgres/migrator`, `pg/*`) are externalized and never bundled into `packages/core/dist/index.js`.
- **Migration Asset Packaging & Path Resolution:**
  - Commit generated SQL migrations and metadata (`_journal.json`, snapshots) in `packages/core/drizzle/`.
  - Include `"drizzle"` in `packages/core/package.json` `files` (and/or copy to `dist/drizzle` on build) and provide `resolveMigrationsFolder()` using `import.meta.url` so migrations resolve reliably from both `tsx` test execution (`packages/core/src/db/*`) and compiled output (`packages/core/dist/index.js`) regardless of CWD.
  - Allow an optional `migrationsFolder?: string` override in `runMigrations()` for test isolation.
- **Database Configuration Normalization & Validation:**
  - Provide a single shared helper `resolveDatabaseConfig(explicit?, secrets?)` in `@newsdify/core` used by both `startWebsiteServer()` and `newsdify db migrate`.
  - Map `DatabaseConfig.username` to `pg`'s `user` option.
  - Validate non-empty `host`, non-empty `database`, and a valid integer `port` (`1`–`65535`, default `5432` when omitted); reject `NaN` or invalid ports with a clear configuration error.
- **Node & TypeScript Compatibility:**
  - Target Node.js 22 ESM (`"type": "module"`) and existing `tsconfig.base.json` / `packages/core/tsconfig.json` settings (`pnpm build`, `pnpm test`, `pnpm lint` must remain green).

---

## 10. Data Model Changes

All 14 tables are defined unqualified in `packages/core/src/db/schema.ts` (targeting PostgreSQL `public` schema in v1, 1 isolated database per site) matching [docs/data-architecture.md](../data-architecture.md) exactly:

| Group | Table | Key Columns, Constraints & Indexes |
| --- | --- | --- |
| **Core Entities** | `users` | `id uuid PK`, `email text NOT NULL UNIQUE`, `name text NOT NULL`, `role text NOT NULL`, `password_hash text NOT NULL`, `created_at timestamptz NOT NULL`, `updated_at timestamptz NOT NULL` |
| | `user_sessions` | `id uuid PK`, `user_id uuid NOT NULL FK -> users(id) ON DELETE CASCADE`, `token_hash text NOT NULL UNIQUE`, `ip_address text`, `user_agent text`, `expires_at timestamptz NOT NULL`, `last_used_at timestamptz NOT NULL`, `revoked_at timestamptz`, `created_at timestamptz NOT NULL`; indexes `idx_user_sessions_user (user_id)`, `idx_user_sessions_expires (expires_at)` |
| | `user_tokens` | `id uuid PK`, `user_id uuid NOT NULL FK -> users(id) ON DELETE CASCADE`, `type text NOT NULL`, `name text NOT NULL`, `token_hash text NOT NULL UNIQUE`, `scopes jsonb NOT NULL`, `expires_at timestamptz`, `last_used_at timestamptz`, `revoked_at timestamptz`, `created_at timestamptz NOT NULL`; indexes `idx_user_tokens_user_type (user_id, type)`, `idx_user_tokens_expires (expires_at)` |
| | `media` | `id uuid PK`, `path text NOT NULL UNIQUE`, `mime_type text NOT NULL`, `size_bytes bigint NOT NULL` (`mode: "number"`), `width int`, `height int`, `alt text NOT NULL`, `created_at timestamptz NOT NULL` |
| | `terms` | `id uuid PK`, `taxonomy text NOT NULL`, `slug text NOT NULL`, `name text NOT NULL`, `description text NOT NULL`, `parent_id uuid FK -> terms(id) ON DELETE SET NULL`, `cover_media_id uuid FK -> media(id) ON DELETE SET NULL`, `created_at timestamptz NOT NULL`, `updated_at timestamptz NOT NULL`; `UNIQUE (taxonomy, slug)` |
| | `contents` | `id uuid PK`, `type text NOT NULL`, `slug text NOT NULL`, `title text NOT NULL`, `excerpt text NOT NULL`, `body text NOT NULL` (rendered HTML), `body_text text NOT NULL` (plain text / Markdown entered in editor), `search_vector tsvector GENERATED ALWAYS AS (setweight(to_tsvector('simple', coalesce(title, '')), 'A') \|\| setweight(to_tsvector('simple', coalesce(excerpt, '')), 'B') \|\| setweight(to_tsvector('simple', coalesce(body_text, '')), 'C')) STORED`, `status text NOT NULL`, `author_id uuid FK -> users(id) ON DELETE SET NULL`, `cover_media_id uuid FK -> media(id) ON DELETE SET NULL`, `published_at timestamptz`, `created_at timestamptz NOT NULL`, `updated_at timestamptz NOT NULL`; `UNIQUE (type, slug)`; indexes `idx_contents_search USING GIN (search_vector)`, `idx_contents_status_published (type, status, published_at DESC)` |
| **Metadata & Relationships** | `content_metadata` | `content_id uuid NOT NULL FK -> contents(id) ON DELETE CASCADE`, `namespace text NOT NULL`, `data jsonb NOT NULL`, `updated_at timestamptz NOT NULL`; `PK (content_id, namespace)`; index `idx_content_metadata_ns (namespace)` |
| | `term_metadata` | `term_id uuid NOT NULL FK -> terms(id) ON DELETE CASCADE`, `namespace text NOT NULL`, `data jsonb NOT NULL`, `updated_at timestamptz NOT NULL`; `PK (term_id, namespace)`; index `idx_term_metadata_ns (namespace)` |
| | `content_terms` | `content_id uuid NOT NULL FK -> contents(id) ON DELETE CASCADE`, `term_id uuid NOT NULL FK -> terms(id) ON DELETE CASCADE`, `is_primary boolean NOT NULL`; `PK (content_id, term_id)` |
| | `content_media` | `content_id uuid NOT NULL FK -> contents(id) ON DELETE CASCADE`, `media_id uuid NOT NULL FK -> media(id) ON DELETE RESTRICT`, `role text NOT NULL`, `position int NOT NULL`; `PK (content_id, media_id, role)`; index `idx_content_media_media (media_id)` |
| | `media_terms` | `media_id uuid NOT NULL FK -> media(id) ON DELETE CASCADE`, `term_id uuid NOT NULL FK -> terms(id) ON DELETE CASCADE`; `PK (media_id, term_id)` |
| **Site & Plugins** | `settings` | `namespace text PK`, `data jsonb NOT NULL`, `updated_at timestamptz NOT NULL` |
| | `redirects` | `id uuid PK`, `from_path text NOT NULL UNIQUE`, `to_path text NOT NULL`, `status_code smallint NOT NULL`, `created_at timestamptz NOT NULL` |
| | `plugin_records` | `id uuid PK`, `plugin_id text NOT NULL`, `collection text NOT NULL`, `data jsonb NOT NULL`, `created_at timestamptz NOT NULL`, `updated_at timestamptz NOT NULL`; indexes `idx_plugin_records_scope (plugin_id, collection)`, `idx_plugin_records_data USING GIN (data jsonb_path_ops)` |

**Schema invariants:**
- Zero `CREATE TYPE ... AS ENUM` statements.
- Zero SQL `DEFAULT` clauses on any column (no `.default(...)` or `.defaultNow()`).
- Drizzle's migrator tracks applied migrations in `drizzle.__drizzle_migrations`, leaving `public` strictly scoped to the 14 application tables.

---

## 11. API Changes

### 11.1 `@newsdify/sdk`
- **No changes.** `ScopedDataStore` (`find(collection)`, `insert(collection, record)`) and `DataRecord` remain unchanged and zero-dependency.

### 11.2 `@newsdify/core` Exports
- **Database & Schema (`packages/core/src/db/`):**
  - Export all 14 table definitions and `schema` bundle from `@newsdify/core` (`schema`, `users`, `userSessions`, `userTokens`, `media`, `terms`, `contents`, `contentMetadata`, `termMetadata`, `contentTerms`, `contentMedia`, `mediaTerms`, `settings`, `redirects`, `pluginRecords`).
  - Export `DatabaseConnection` type (`{ db: NewsdifyDatabase; pool: Pool; ping(): Promise<void>; close(): Promise<void> }`) and `NewsdifyDatabase` type.
  - Export `createDatabase(config: DatabaseConfig): DatabaseConnection`.
  - Export `resolveDatabaseConfig(explicit?: Partial<DatabaseConfig>, secrets?: ReadonlyMap<string, string>): DatabaseConfig | undefined` and `validateDatabaseConfig(config: DatabaseConfig): DatabaseConfig`.
  - Export `runMigrations(config: DatabaseConfig, options?: { migrationsFolder?: string }): Promise<void>` and `resolveMigrationsFolder(): string`.
- **Data Store (`packages/core/src/data.ts`):**
  - Export `PluginDataStore` interface:
    - `find(pluginId: string, collection: string): Promise<DataRecord[]>`
    - `insert(pluginId: string, collection: string, record: Omit<DataRecord, "id">): Promise<DataRecord>`
    - `createScoped(pluginId: string, allowedCollections: string[]): ScopedDataStore`
  - Update `CoreDataStore` (alias/class for `InMemoryDataStore`) to implement `PluginDataStore` with `(pluginId, collection)` scoping.
  - Export `InMemoryDataStore` and `PostgresDataStore` (taking `NewsdifyDatabase` and implementing `PluginDataStore` over `plugin_records`).
- **Runtime (`packages/core/src/runtime.ts`):**
  - Extend `createWebsiteRuntime(options?)` to accept `{ logger?: boolean; db?: DatabaseConnection; dataStore?: PluginDataStore }`.
  - Update `WebsiteRuntime.data` type to `PluginDataStore` and expose optional `db?: DatabaseConnection`.

### 11.3 HTTP Endpoints (`HealthController`)
- `GET /health`: Unchanged — returns `200 { status: "ok" }` with no database dependency (fast liveness check).
- `GET /ready`:
  - Returns `503 { status: "starting" }` before `markReady()`.
  - When `db` is attached, executes `await db.ping()` (with bounded query timeout). On success returns `200 { status: "ready", plugins: [...], database: "connected" }`; on failure returns `503 { status: "degraded", database: "unreachable" }`.
  - When no `db` is attached (in-memory mode), returns `200 { status: "ready", plugins: [...], database: "none" }`.

### 11.4 CLI (`@newsdify/cli`)
- Add subcommand:
  ```bash
  newsdify db migrate [--db-host <host>] [--db-port 5432] [--db-user <user>] [--db-password <pass>] [--db-name <db>]
  ```
- Resolves DB config from CLI flags first, falling back to `NEWSDIFY_SECRET_DB_*` environment variables via `resolveDatabaseConfig()`.
- Exits `0` on success (including idempotent no-op when already up to date), exits `1` on missing/invalid DB config or migration error.
- Update `newsdify --help` output to document `newsdify db migrate`.

---

## 12. Security Considerations

- **Secret stripping preserved:** `startWebsiteServer()` continues to call `captureAndStripSecrets()` and capture `NEWSDIFY_SECRET_DB_*` into private closures before importing any plugin module. Plugins never receive raw DB credentials or `pg.Pool` / Drizzle instances.
- **No credential leakage:** Database passwords and connection strings must never be written to stdout, stderr, structured logs, or thrown error messages in `createDatabase()`, `runMigrations()`, `startWebsiteServer()`, or `newsdify db migrate`. Only safe fields (`host`, `port`, `database`) may be logged.
- **SQL injection & plugin isolation:** Plugins only access `ctx.data` (`ScopedDataStore`), which enforces `plugin.json` `permissions.collections` (`PermissionError`) and binds `pluginId` in core. All `PostgresDataStore` queries use Drizzle parameterized queries; plugins never run raw SQL or DDL.
- **Auth data hygiene:** `users.password_hash`, `user_sessions.token_hash`, and `user_tokens.token_hash` store hashed values only; schema enforces `NOT NULL UNIQUE` on `token_hash` and `users.email`.
- **Record ID integrity:** `PostgresDataStore.insert()` generates `id` via `crypto.randomUUID()` on the server and merges `{ ...record, id }` so a plugin payload cannot spoof or overwrite the primary key.

---

## 13. Integration Points

- **`packages/core/src/server.ts` (`startWebsiteServer()`):** Connects `resolveDatabaseConfig()` → `createDatabase()` → startup `ping()` → `new PostgresDataStore(connection.db)` → `createWebsiteRuntime({ logger, db: connection, dataStore })` → guarded `SIGTERM`/`SIGINT` graceful shutdown.
- **`packages/core/src/runtime.ts` (`createWebsiteRuntime()`):** Wires `dataStore` (defaulting to `new InMemoryDataStore()`), passes async readiness check to `HealthController`, and sequences `close()` (`httpServer.close` → `platform.stop` → `db.close`).
- **`packages/core/src/controllers/HealthController.ts`:** `RuntimeStatusProvider` supports optional async `checkDatabase(): Promise<"connected" | "unreachable" | "none">`.
- **`packages/cli/src/bin.ts`:** Imports `runMigrations` and `resolveDatabaseConfig` from `@newsdify/core` to power `newsdify db migrate` (and reuses `resolveDatabaseConfig` consistency with `start`/`dev`).
- **`plugins/commerce`:** Existing first-party plugin works unchanged against both `InMemoryDataStore` and `PostgresDataStore` via `ctx.data.find("products")` / `ctx.data.insert("products", ...)`.

---

## 14. Observability Requirements

- **Startup log (`startWebsiteServer()`):** Structured JSON log continues emitting `{ level: "info", msg: "Newsdify website runtime ready", ..., database: { host, port, database } | null }` (never `username` if unnecessary or `password`).
- **Migration CLI output (`newsdify db migrate`):** Emit concise status output containing safe target info (`host`, `port`, `database`) on success, and sanitized error messages on failure (never echoing password or env secrets).
- **Readiness probe (`GET /ready`):** Returns explicit `database: "connected" | "unreachable" | "none"` field alongside `status` and `plugins` so orchestrators and operators can diagnose DB connectivity immediately.
- **Shutdown & error logging:** Log sanitized DB startup/shutdown errors via the runtime logger when `logger` is enabled.

---

## 15. Error Handling

- **Invalid/missing DB config:**
  - `newsdify db migrate`: Fail immediately with a clear message indicating required flags or `NEWSDIFY_SECRET_DB_*` variables and exit code `1`.
  - `startWebsiteServer()`: If DB config is partially/invalidly provided (e.g., invalid `port` or missing `database` when `host` is set), throw a validation error on boot rather than proceeding with broken config.
- **Unreachable PostgreSQL on boot:** When DB config is provided to `startWebsiteServer()`, startup `ping()` failure must close the pool (`await connection.close()`) and rethrow so the process exits non-zero (fail-fast; never silently fall back to `InMemoryDataStore`).
- **Migration failure:** `runMigrations()` must propagate the error after closing `pool` in `finally`; `newsdify db migrate` catches, logs a sanitized error message, and exits `1`.
- **Runtime DB errors in plugin routes:** Existing route `try/catch` isolation in `runtime.ts` catches `PostgresDataStore` errors, records them in `pluginErrors` with `pluginId` attribution, and returns `500 { error: "Plugin route error", pluginId }` without crashing the host process.
- **Graceful shutdown idempotency:** Guard `SIGTERM`/`SIGINT` shutdown handler in `startWebsiteServer()` against double-invocation; ensure `runtime.close()` is safe to call even if `listen()` was not called or `close()` is called more than once.

---

## 16. Testing Strategy

Follow TDD (`pnpm test` must stay fast and runnable **without** a running PostgreSQL server):

1. **Unit & Contract Tests (always run in `pnpm test`, no Postgres required):**
   - **Schema & SQL guardrail test (`packages/core/test/schema.test.ts`):** Parses generated SQL migration(s) in `packages/core/drizzle/` and asserts:
     - Exactly 14 `CREATE TABLE` statements matching the documented table names.
     - Zero `CREATE TYPE ... AS ENUM` statements.
     - Zero SQL column `DEFAULT` clauses.
     - `search_vector` `GENERATED ALWAYS AS (...) STORED` expression and `USING gin` index on `contents`.
     - `USING gin` with `jsonb_path_ops` on `plugin_records`.
     - All expected `ON DELETE CASCADE`, `ON DELETE SET NULL`, and `ON DELETE RESTRICT` (`content_media.media_id`) foreign keys.
   - **Build & bundle test:** Verify `pnpm build` succeeds and `packages/core/dist/index.js` keeps `drizzle-orm/*` and `pg` as external imports (not bundled).
   - **Config & redaction unit tests:** `resolveDatabaseConfig()` / `validateDatabaseConfig()` edge cases (missing fields, invalid port, `NEWSDIFY_SECRET_DB_*` precedence, password never appears in error/log output) and `resolveMigrationsFolder()` resolution.
   - **`InMemoryDataStore` scoping tests:** Two plugins with the same collection name (`"products"`) are strictly isolated by `pluginId`; undeclared collections throw `PermissionError`.
   - **Runtime & shutdown unit tests:** Existing `packages/core/test/runtime.test.ts` passes unchanged; add unit tests for fail-fast on unreachable DB, `/ready` returning `503` when `db.ping()` rejects, and `runtime.close()` calling `db.close()` after HTTP server closes.
   - **CLI unit tests (`packages/cli/test/`):** `newsdify --help` includes `db migrate`; `newsdify db migrate` with missing config exits `1` without leaking secrets.

2. **PostgreSQL Integration Tests (gated on `NEWSDIFY_TEST_DB_*`, verified via local Docker Postgres):**
   - **Migration & schema behavior:** Run `runMigrations()` twice against a fresh PostgreSQL database (verifying idempotency), inspect `information_schema.tables` for all 14 tables in `public`, verify `contents.search_vector` auto-populates and matches `@@ to_tsquery('simple', ...)`, and verify FK `ON DELETE` rules (`RESTRICT` blocks deleting referenced media in `content_media`; `CASCADE` removes `content_metadata`; `SET NULL` clears `terms.parent_id`).
   - **`PostgresDataStore` persistence:** Verify `insert`/`find` round-trip in `plugin_records`, `(plugin_id, collection)` isolation across two plugins, ordering by `created_at ASC`, and `PermissionError` enforcement.
   - **End-to-end runtime & CLI:** Run `node packages/cli/dist/bin.js db migrate` twice (both exit `0`), boot `startWebsiteServer()` with DB config and `plugins/commerce`, verify `POST`/`GET /plugins/commerce/products` persists across server restart, `/ready` returns `200` with `database: "connected"`, and `runtime.close()` cleanly closes the pool.

---

## 17. Architecture Notes

- **Vite/Rolldown subpath externalization:** `packages/core/vite.config.ts` must externalize both exact package names and subpath patterns (`new RegExp(\`^${escapeRegex(dep)}/\`)`) for all `pkg.dependencies`. Literal package names alone do not match `drizzle-orm/pg-core` or `drizzle-orm/node-postgres`.
- **Unqualified tables for future multisite:** All 14 Drizzle tables are defined with `pgTable("...", ...)` (unqualified, targeting `public` in v1) rather than hardcoding a schema prefix. When future multisite hosting adopts per-site PostgreSQL schemas (`search_path`), the same schema definitions and migrations work without rewriting table definitions.
- **`contents.search_vector` & `terms.parent_id` Drizzle idioms:**
  - `search_vector` uses `customType<{ data: string }>({ dataType: () => "tsvector" })("search_vector").generatedAlwaysAs(...)`.
  - `terms.parent_id` uses `.references((): AnyPgColumn => terms.id, { onDelete: "set null" })` (or `foreignKey(...)`) to prevent TypeScript circular type inference errors.
- **`media.size_bytes` numeric mode:** Uses `bigint("size_bytes", { mode: "number" })` so file sizes serialize natively in Express JSON responses without `BigInt` serialization errors, while supporting file sizes up to ~9 PB (`Number.MAX_SAFE_INTEGER`).
- **`CoreDataStore` `(pluginId, collection)` scoping:** Refactors the existing single-namespace `Map<string, DataRecord[]>` into `(pluginId, collection)` scoping so `InMemoryDataStore` and `PostgresDataStore` share identical isolation semantics with zero breaking changes to `@newsdify/sdk`.
- **Canonical documentation path:** Per founder override, SPEC-001 and related docs live in the repository under `docs/specs/` rather than the central Obsidian vault.

---

## 18. Acceptance Criteria

- **AC-1 (14-Table Drizzle Schema):** `packages/core/src/db/schema.ts` defines all 14 tables from [docs/data-architecture.md](../data-architecture.md) (unqualified, targeting `public`) with `media.size_bytes` as `bigint({ mode: "number" })`, generated `contents.search_vector` (`tsvector` + GIN), `plugin_records` GIN (`jsonb_path_ops`), self-referencing `terms.parent_id`, all 11 indexes, and all `ON DELETE` rules, with zero SQL `ENUM`s and zero SQL `DEFAULT`s.
- **AC-2 (Vite Externalization & Clean Build):** `packages/core/vite.config.ts` externalizes `drizzle-orm`, `drizzle-orm/*`, `pg`, and `pg/*`; `pnpm build` succeeds and `packages/core/dist/index.js` does not bundle Drizzle or `pg` internals; `@newsdify/sdk` remains zero-dependency.
- **AC-3 (Drift-Free Initial SQL Migration & Guardrail Test):** `packages/core/drizzle/` contains the generated initial SQL migration and journal; re-running `drizzle-kit generate` produces zero drift; an automated unit test asserts 14 tables, 0 `ENUM`s, 0 column `DEFAULT`s, and required indexes/FK rules in the generated SQL.
- **AC-4 (Config Validation & Secret Safety):** `resolveDatabaseConfig()` / `validateDatabaseConfig()` validate `host`, `port`, `database`, map `username` → `pg` `user`, support CLI flags and `NEWSDIFY_SECRET_DB_*`, and never include passwords or credentialed URLs in logs or error messages.
- **AC-5 (Idempotent Migration Runner):** `runMigrations()` resolves `packages/core/drizzle/` reliably from both `src/` and `dist/`, creates all 14 empty tables (no seed data) against a fresh PostgreSQL database, succeeds idempotently when run a second time, and always closes its pool in `finally`.
- **AC-6 (Scoped `CoreDataStore` & `PostgresDataStore`):** Both `InMemoryDataStore` and `PostgresDataStore` isolate records by `(pluginId, collection)` and enforce `plugin.json` `permissions.collections` (`PermissionError`); `PostgresDataStore` persists to and reads from `plugin_records` returning `{ ...data, id }` ordered by `created_at ASC` without changing `@newsdify/sdk`.
- **AC-7 (Runtime DB Wiring, Fail-Fast & Offline Tests):** `startWebsiteServer()` strips `NEWSDIFY_SECRET_*` before plugin load, connects to PostgreSQL and injects `PostgresDataStore` when DB config is provided, fails fast (closing pool) if DB is unreachable, and uses `InMemoryDataStore` when no DB config is supplied so `pnpm test` passes offline.
- **AC-8 (Active `/ready` & Graceful Shutdown):** `GET /ready` executes `db.ping()` when DB is attached (`200` with `database: "connected"` when healthy, `503` with `database: "unreachable"` when down) while `GET /health` remains DB-free; `runtime.close()` drains HTTP → stops Ts.ED → closes DB pool, and `SIGTERM`/`SIGINT` shutdown is guarded against double-invocation.
- **AC-9 (Explicit `newsdify db migrate` CLI):** `newsdify db migrate` runs migrations explicitly using CLI flags or `NEWSDIFY_SECRET_DB_*`, exits `0` on success (including idempotent re-run) and `1` on missing config or failure, never logs passwords, and is never invoked automatically by `newsdify start` or `newsdify dev`.
- **AC-10 (Full Verification Suite):** `pnpm build`, `pnpm test`, and `pnpm lint` pass cleanly, and PostgreSQL integration tests pass against a real PostgreSQL instance verifying all 14 tables, generated `search_vector`, FK `ON DELETE` rules, `PostgresDataStore` persistence across restarts, and `newsdify db migrate` double-run idempotency.

---

## 19. Rollout and Rollback Plan

### Rollout (5 Sequenced Slices)
1. **Slice 1 (`packages/core`):** Drizzle 14-table schema, Vite subpath externalization fix, `drizzle.config.ts`, generated SQL migration, and SQL guardrail tests. *(No dependencies)*
2. **Slice 2 (`packages/core`):** `resolveDatabaseConfig()` / validation, `createDatabase()`, and idempotent `runMigrations()` with Docker Postgres integration tests. *(Depends on Slice 1)*
3. **Slice 3 (`packages/core`):** `(pluginId, collection)`-scoped `InMemoryDataStore` and `PostgresDataStore` over `plugin_records`. *(Depends on Slice 1; parallel-safe with Slice 2)*
4. **Slice 4 (`packages/core`):** Wire PostgreSQL & `PostgresDataStore` into `createWebsiteRuntime()` and `startWebsiteServer()`, active `/ready` `db.ping()`, and graceful shutdown ordering. *(Depends on Slices 2 & 3)*
5. **Slice 5 (`packages/cli`):** Explicit `newsdify db migrate` command and CLI tests. *(Depends on Slice 2; parallel-safe with Slices 3 & 4)*

### Operator Deployment Procedure
1. Provision an empty PostgreSQL database and site-scoped credentials (`NEWSDIFY_SECRET_DB_*`).
2. Run `newsdify db migrate` explicitly before starting or reloading the website process.
3. Start `newsdify start --site ./site` and verify `GET /ready` returns `200` (`database: "connected"`).

### Rollback Plan
- **Application rollback:** Because v1 is additive (no existing production schema is altered and `startWebsiteServer()` falls back to in-memory only when DB env vars are omitted), rolling back the application release restores prior in-memory behavior cleanly.
- **Database rollback:** Out of scope for automated down-migrations in SPEC-001 (see Non-Goals). For a newly provisioned site database, operators can drop/recreate the empty database or restore from a PostgreSQL snapshot before re-running `newsdify db migrate`.

---

## 20. Open Decisions

**None.** Zero planning-blocking open decisions remain. All scope boundaries, schema details (`public` unqualified tables, `media.size_bytes` as `bigint({ mode: "number" })`, no `ENUM`s, no SQL `DEFAULT`s, no seed data), operational behaviors (explicit `newsdify db migrate`, active `/ready` `db.ping()`, fail-fast on configured DB error, offline `InMemoryDataStore` when DB is unconfigured), and documentation location (`docs/specs/`) have been confirmed by the founder.
