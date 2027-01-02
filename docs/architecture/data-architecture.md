# Newsdify Data Architecture

Newsdify uses **PostgreSQL** as its sole database engine with **Drizzle ORM** (`drizzle-orm` + `pg` + `drizzle-kit`) for schema definitions, typed queries, and SQL migrations, using **one database (or schema) per website** matching the per-site isolation model in [architecture.md](architecture.md).

---

## 1. Core Principles

1. **One database per website:** No `site_id` column is required on core tables, keeping queries, backups, restores, and tenant isolation simple.
2. **No PostgreSQL `ENUM` types and no SQL `DEFAULT` values:** Extensible fields (`type`, `role`, `status`, `taxonomy`, token `type`) are plain `text` so developers and plugins can register new types and roles without DDL migrations. All default values and validation live in TypeScript application code.
3. **Separate entity metadata tables with 1 row per namespace:** `content_metadata` and `term_metadata` store one `jsonb` row per `(entity_id, namespace)` (`'core'` or `pluginId`), preserving real `FOREIGN KEY ... ON DELETE CASCADE` constraints while avoiding EAV row explosion.
4. **Managed plugin collections (`plugin_records`):** Plugins interact only with `ctx.data` backed by `plugin_records` (`jsonb`), scoped by `(plugin_id, collection)`. Plugins never run raw SQL or DDL migrations.
5. **Hashed secrets & tokens only:** Never persist plaintext passwords, session tokens, or API tokens — store only `password_hash` and `token_hash`.
6. **Native full-text search:** `contents.body` (`text`) stores rendered HTML for display, while `contents.body_text` (`text`) stores the plain text or Markdown entered in the editor and feeds a generated `search_vector` (`tsvector` + GIN index) for fast, ranked full-text search.

---

## 2. Base PostgreSQL Schema (15 Tables)

### Core Entities

```sql
CREATE TABLE users (
  id             uuid PRIMARY KEY,
  email          text NOT NULL UNIQUE,
  name           text NOT NULL,
  role           text NOT NULL,
  password_hash  text NOT NULL,
  created_at     timestamptz NOT NULL,
  updated_at     timestamptz NOT NULL
);

CREATE TABLE user_sessions (
  id            uuid PRIMARY KEY,
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash    text NOT NULL UNIQUE,
  ip_address    text,
  user_agent    text,
  expires_at    timestamptz NOT NULL,
  last_used_at  timestamptz NOT NULL,
  revoked_at    timestamptz,
  created_at    timestamptz NOT NULL
);

CREATE INDEX idx_user_sessions_user ON user_sessions (user_id);
CREATE INDEX idx_user_sessions_expires ON user_sessions (expires_at);

CREATE TABLE user_tokens (
  id            uuid PRIMARY KEY,
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type          text NOT NULL,
  name          text NOT NULL,
  token_hash    text NOT NULL UNIQUE,
  scopes        jsonb NOT NULL,
  expires_at    timestamptz,
  last_used_at  timestamptz,
  revoked_at    timestamptz,
  created_at    timestamptz NOT NULL
);

CREATE INDEX idx_user_tokens_user_type ON user_tokens (user_id, type);
CREATE INDEX idx_user_tokens_expires ON user_tokens (expires_at);

CREATE TABLE media (
  id             uuid PRIMARY KEY,
  path           text NOT NULL UNIQUE,
  mime_type      text NOT NULL,
  size_bytes     bigint NOT NULL,
  width          int,
  height         int,
  alt            text NOT NULL,
  created_at     timestamptz NOT NULL,
  updated_at     timestamptz NOT NULL
);

CREATE TABLE terms (
  id                    uuid PRIMARY KEY,
  taxonomy              text NOT NULL,
  locale                text NOT NULL,
  translation_group_id  uuid,
  slug                  text NOT NULL,
  name                  text NOT NULL,
  description           text NOT NULL,
  parent_id             uuid REFERENCES terms(id) ON DELETE SET NULL,
  cover_media_id        uuid REFERENCES media(id) ON DELETE SET NULL,
  created_at            timestamptz NOT NULL,
  updated_at            timestamptz NOT NULL,
  UNIQUE (taxonomy, locale, slug)
);

CREATE INDEX idx_terms_translation_group ON terms (translation_group_id);
CREATE INDEX idx_terms_taxonomy_locale ON terms (taxonomy, locale);

CREATE TABLE contents (
  id                    uuid PRIMARY KEY,
  type                  text NOT NULL,
  locale                text NOT NULL,
  translation_group_id  uuid,
  slug                  text NOT NULL,
  title                 text NOT NULL,
  excerpt               text NOT NULL,
  body                  text NOT NULL,
  body_text             text NOT NULL,
  search_vector         tsvector GENERATED ALWAYS AS (
                          setweight(to_tsvector('simple', coalesce(title, '')), 'A') ||
                          setweight(to_tsvector('simple', coalesce(excerpt, '')), 'B') ||
                          setweight(to_tsvector('simple', coalesce(body_text, '')), 'C')
                        ) STORED,
  status                text NOT NULL,
  author_id             uuid REFERENCES users(id) ON DELETE SET NULL,
  cover_media_id        uuid REFERENCES media(id) ON DELETE SET NULL,
  published_at          timestamptz,
  created_at            timestamptz NOT NULL,
  updated_at            timestamptz NOT NULL,
  UNIQUE (type, locale, slug)
);

CREATE INDEX idx_contents_search ON contents USING GIN (search_vector);
CREATE INDEX idx_contents_status_published ON contents (type, status, published_at DESC);
CREATE INDEX idx_contents_translation_group ON contents (translation_group_id);
CREATE INDEX idx_contents_type_locale_status_published ON contents (type, locale, status, published_at DESC);
```

### Namespaced Metadata & Relationships

```sql
CREATE TABLE content_metadata (
  content_id   uuid NOT NULL REFERENCES contents(id) ON DELETE CASCADE,
  namespace    text NOT NULL,
  data         jsonb NOT NULL,
  updated_at   timestamptz NOT NULL,
  PRIMARY KEY (content_id, namespace)
);

CREATE TABLE term_metadata (
  term_id      uuid NOT NULL REFERENCES terms(id) ON DELETE CASCADE,
  namespace    text NOT NULL,
  data         jsonb NOT NULL,
  updated_at   timestamptz NOT NULL,
  PRIMARY KEY (term_id, namespace)
);

CREATE TABLE content_terms (
  content_id   uuid NOT NULL REFERENCES contents(id) ON DELETE CASCADE,
  term_id      uuid NOT NULL REFERENCES terms(id) ON DELETE CASCADE,
  is_primary   boolean NOT NULL,
  PRIMARY KEY (content_id, term_id)
);

CREATE TABLE content_media (
  content_id   uuid NOT NULL REFERENCES contents(id) ON DELETE CASCADE,
  media_id     uuid NOT NULL REFERENCES media(id) ON DELETE RESTRICT,
  role         text NOT NULL,
  position     int NOT NULL,
  PRIMARY KEY (content_id, media_id, role)
);

CREATE TABLE media_terms (
  media_id     uuid NOT NULL REFERENCES media(id) ON DELETE CASCADE,
  term_id      uuid NOT NULL REFERENCES terms(id) ON DELETE CASCADE,
  PRIMARY KEY (media_id, term_id)
);

CREATE INDEX idx_content_metadata_ns ON content_metadata (namespace);
CREATE INDEX idx_term_metadata_ns ON term_metadata (namespace);
CREATE INDEX idx_content_media_media ON content_media (media_id);
```

### Settings, Routing & Plugin Collections

```sql
CREATE TABLE settings (
  namespace    text PRIMARY KEY,
  data         jsonb NOT NULL,
  updated_at   timestamptz NOT NULL
);

CREATE TABLE redirects (
  id           uuid PRIMARY KEY,
  from_path    text NOT NULL UNIQUE,
  to_path      text NOT NULL,
  status_code  smallint NOT NULL,
  created_at   timestamptz NOT NULL
);

CREATE TABLE plugin_records (
  id           uuid PRIMARY KEY,
  plugin_id    text NOT NULL,
  collection   text NOT NULL,
  data         jsonb NOT NULL,
  created_at   timestamptz NOT NULL,
  updated_at   timestamptz NOT NULL
);

CREATE INDEX idx_plugin_records_scope ON plugin_records (plugin_id, collection);
CREATE INDEX idx_plugin_records_data ON plugin_records USING GIN (data jsonb_path_ops);

CREATE TABLE menus (
  id           uuid PRIMARY KEY NOT NULL,
  slug         text NOT NULL UNIQUE,
  name         text NOT NULL,
  description  text NOT NULL,
  lang         text,
  items        jsonb NOT NULL,
  metadata     jsonb NOT NULL,
  created_at   timestamptz NOT NULL,
  updated_at   timestamptz NOT NULL
);

CREATE INDEX idx_menus_lang ON menus (lang);
```

### Editorial Workflow Module Tables (`SPEC-012`, 5 Tables)

Added by Drizzle migration `packages/core/drizzle/0003_editorial_workflow.sql` (purely additive, no SQL `ENUM`s or SQL `DEFAULT` values, UUIDv7 primary keys generated in TypeScript):

```sql
CREATE TABLE workflow_audit_logs (
  id           uuid PRIMARY KEY NOT NULL,
  content_id   uuid NOT NULL REFERENCES contents(id) ON DELETE CASCADE,
  actor_id     uuid REFERENCES users(id) ON DELETE SET NULL,
  actor_type   text NOT NULL,
  action       text NOT NULL,
  from_status  text,
  to_status    text,
  metadata     jsonb NOT NULL,
  created_at   timestamptz NOT NULL
);

CREATE INDEX idx_workflow_audit_content_created ON workflow_audit_logs (content_id, created_at DESC);

CREATE TABLE workflow_comments (
  id           uuid PRIMARY KEY NOT NULL,
  content_id   uuid NOT NULL REFERENCES contents(id) ON DELETE CASCADE,
  parent_id    uuid REFERENCES workflow_comments(id) ON DELETE CASCADE,
  author_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  kind         text NOT NULL,
  body         text NOT NULL,
  resolved_at  timestamptz,
  resolved_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL,
  updated_at   timestamptz NOT NULL
);

CREATE INDEX idx_workflow_comments_content_created ON workflow_comments (content_id, created_at ASC);

CREATE TABLE workflow_approvals (
  id            uuid PRIMARY KEY NOT NULL,
  content_id    uuid NOT NULL REFERENCES contents(id) ON DELETE CASCADE,
  cycle_number  integer NOT NULL,
  approver_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  decision      text NOT NULL,
  note          text,
  created_at    timestamptz NOT NULL,
  CONSTRAINT uq_workflow_approvals_content_cycle_approver UNIQUE (content_id, cycle_number, approver_id)
);

CREATE INDEX idx_workflow_approvals_content_cycle ON workflow_approvals (content_id, cycle_number);

CREATE TABLE workflow_references (
  id          uuid PRIMARY KEY NOT NULL,
  content_id  uuid NOT NULL REFERENCES contents(id) ON DELETE CASCADE,
  kind        text NOT NULL,
  url         text,
  media_id    uuid REFERENCES media(id) ON DELETE SET NULL,
  title       text NOT NULL,
  note        text NOT NULL,
  source      text NOT NULL,
  created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL
);

CREATE INDEX idx_workflow_references_content ON workflow_references (content_id, created_at ASC);

CREATE TABLE workflow_notifications (
  id               uuid PRIMARY KEY NOT NULL,
  content_id       uuid REFERENCES contents(id) ON DELETE SET NULL,
  event_type       text NOT NULL,
  recipient_email  text NOT NULL,
  subject          text NOT NULL,
  body_text        text NOT NULL,
  status           text NOT NULL,
  attempts         integer NOT NULL,
  max_attempts     integer NOT NULL,
  next_attempt_at  timestamptz NOT NULL,
  last_error       text,
  sent_at          timestamptz,
  created_at       timestamptz NOT NULL,
  updated_at       timestamptz NOT NULL
);

CREATE INDEX idx_workflow_notifications_dispatch ON workflow_notifications (status, next_attempt_at ASC);
```

### Workflow Engine Tables (`SPEC-014`, 3 Tables)

Added by Drizzle migration `packages/core/drizzle/0005_workflow_engine.sql` (purely additive, no SQL `ENUM`s or SQL `DEFAULT` values, UUIDv7 primary keys generated in TypeScript):

```sql
CREATE TABLE workflow_definitions (
  id           uuid PRIMARY KEY NOT NULL,
  slug         text NOT NULL,
  name         text NOT NULL,
  description  text NOT NULL,
  is_template  boolean NOT NULL,
  enabled      boolean NOT NULL,
  version      integer NOT NULL,
  graph        jsonb NOT NULL,
  created_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL,
  updated_at   timestamptz NOT NULL,
  CONSTRAINT uq_workflow_definitions_slug UNIQUE (slug)
);

CREATE INDEX idx_workflow_definitions_enabled ON workflow_definitions (enabled, is_template);

CREATE TABLE workflow_runs (
  id                  uuid PRIMARY KEY NOT NULL,
  definition_id       uuid REFERENCES workflow_definitions(id) ON DELETE SET NULL,
  definition_version  integer NOT NULL,
  graph_snapshot      jsonb NOT NULL,
  trigger_source      text NOT NULL,
  dedupe_key          text,
  status              text NOT NULL,
  current_node_id     text,
  context             jsonb NOT NULL,
  content_id          uuid REFERENCES contents(id) ON DELETE SET NULL,
  assigned_to         uuid REFERENCES users(id) ON DELETE SET NULL,
  step_count          integer NOT NULL,
  last_error          text,
  created_at          timestamptz NOT NULL,
  updated_at          timestamptz NOT NULL,
  completed_at        timestamptz,
  CONSTRAINT uq_workflow_runs_dedupe_key UNIQUE (dedupe_key)
);

CREATE INDEX idx_workflow_runs_status_updated ON workflow_runs (status, updated_at DESC);
CREATE INDEX idx_workflow_runs_assigned ON workflow_runs (assigned_to, status);

CREATE TABLE workflow_run_steps (
  id            uuid PRIMARY KEY NOT NULL,
  run_id        uuid NOT NULL REFERENCES workflow_runs(id) ON DELETE CASCADE,
  node_id       text NOT NULL,
  node_type     text NOT NULL,
  status        text NOT NULL,
  input         jsonb NOT NULL,
  output        jsonb NOT NULL,
  error         text,
  actor_id      uuid REFERENCES users(id) ON DELETE SET NULL,
  started_at    timestamptz NOT NULL,
  completed_at  timestamptz
);

CREATE INDEX idx_workflow_run_steps_run_started ON workflow_run_steps (run_id, started_at ASC);
```

---

## 3. Relationship & Usage Notes

- **Routing & Themes:** `redirects`, `contents`, `terms`, and `settings` back `resolveUrl()` and Vue theme rendering in [ADR-003](adr/ADR-003-controlled-routing-and-vue-themes.md).
- **Media ↔ Content:** `contents.cover_media_id` links the primary cover image; `contents.body` references inline media by `media_id` (UUID), mirrored into `content_media` on save for usage checks (`ON DELETE RESTRICT`) and single-query SSR preloading.
- **Media ↔ Term:** `terms.cover_media_id` links a term's own banner/icon; `media_terms` organizes media into nested folders (`taxonomy = 'media_folder'`) or tags (`taxonomy = 'media_tag'`).
- **Metadata & Settings isolation:** Each namespace (`'core'` or `pluginId`) owns at most one row per entity in `content_metadata` / `term_metadata` and one row in `settings`. Uninstalling a plugin cleanly removes its rows via `WHERE namespace = $1` and `WHERE plugin_id = $1`.
- **Multi-language records (`SPEC-010`):** `contents` and `terms` each include a non-null BCP-47 `locale` column (e.g., `'en-US'`, `'th-TH'`) and a nullable UUIDv7 `translation_group_id` linking translated sibling rows. Composite unique constraints (`contents_type_locale_slug_unique` on `(type, locale, slug)` and `terms_taxonomy_locale_slug_unique` on `(taxonomy, locale, slug)`) allow identical slugs across distinct locales while preventing collisions within the same locale. Module configuration is stored in `settings` under `namespace = 'multilang'`. See [docs/guides/multilang-module.md](../guides/multilang-module.md) for the 3-step backfill migration and rollback runbook.
- **Editorial workflow records (`SPEC-012`):** The 5 `workflow_*` tables are purely additive and owned by the built-in `workflow` core module (`packages/core/src/modules/workflow/`). `workflow_audit_logs` is append-only (no update/delete API). `workflow_approvals` enforces one vote per `(content_id, cycle_number, approver_id)` via `uq_workflow_approvals_content_cycle_approver`. `workflow_notifications` acts as a PostgreSQL-backed outbox claimed by the SMTP worker. Non-secret module configuration is stored in `settings` under `namespace = 'workflow'`; SMTP credentials are never persisted in the database and come exclusively from `NEWSDIFY_SECRET_SMTP_*` environment variables. See [docs/guides/workflow-module.md](../guides/workflow-module.md) for configuration, advisory locking, troubleshooting, and rollback.
- **Navigation menus (`SPEC-013`):** Added by Drizzle migration `packages/core/drizzle/0004_menus.sql`. `menus` stores site navigation trees (`items` jsonb, max depth 5 enforced in TypeScript) with a unique `slug` and optional nullable `lang` column so multi-language sites can maintain separate language-specific menus. *Documented exception to separate `*_metadata` tables:* Unlike high-volume `contents` and `terms`, a site typically has very few menus (2–20 rows) and SSR always loads them whole, so namespaced `metadata jsonb` is stored inline to avoid an extra join on every SSR request while preserving namespace isolation (`metadata[namespace]`).
- **Workflow engine records (`SPEC-014`):** The 3 additive tables (`workflow_definitions`, `workflow_runs`, `workflow_run_steps`) back the configurable DAG workflow engine inside the `workflow` core module (migration `0005_workflow_engine.sql`). `workflow_definitions` enforces unique `slug` via `uq_workflow_definitions_slug`. `workflow_runs` snapshots `definition_version` + `graph_snapshot` at creation so editing or deleting a definition never breaks in-flight paused runs, and enforces IMAP intake idempotency via `uq_workflow_runs_dedupe_key`. `workflow_run_steps` cascades on `run_id` delete and stores chronological per-node execution input/output/error logs. IMAP and OpenAI credentials are never persisted in the database or `graph` JSON and come exclusively from `NEWSDIFY_SECRET_IMAP_*` and `NEWSDIFY_SECRET_OPENAI_*`. See [docs/guides/workflow-module.md](../guides/workflow-module.md) for operator setup, Vue Flow templates, triage, troubleshooting, and rollback.
