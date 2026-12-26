---
id: SPEC-002
title: Administrative Page MVP (Auth, Dashboard, Content/Term/Media CRUD & Linking)
status: Approved (Ready for Execution)
owner: strategist (Business Sections) / tech-lead (Technical Sections)
repo: Antpolis/newsdify
milestone: https://github.com/Antpolis/newsdify/milestone/2
depends_on:
  - SPEC-001 (Milestone #1)
created: 2026-12-26
updated: 2026-12-26
sources_of_truth:
  - docs/specs/SPEC-001-postgresql-data-structure-and-migrations.md
  - docs/data-architecture.md
  - docs/architecture.md
  - docs/adr/ADR-003-controlled-routing-and-vue-themes.md
  - .agents/rules/architecture.md
  - AGENTS.md
---

# SPEC-002: Administrative Page MVP

## 1. Problem Statement

`SPEC-001` (Milestone `#1`) establishes Newsdify's 14-table PostgreSQL schema, Drizzle ORM integration, and explicit migration workflow (`newsdify db migrate`), but leaves the platform with no administrative interface, no authentication layer, and no core CMS management APIs:

- Site owners, editors, and authors have no way to authenticate into a site or establish a secure session against `users` and `user_sessions`.
- Because `SPEC-001` intentionally produces an empty 14-table schema with zero seed data, a newly provisioned site has no initial admin account or setup path to enter the CMS.
- There are no core APIs or admin screens to create, edit, publish, or delete content (`article`, `page`), organize taxonomies (`category`, `tag`), upload and manage media files in `site/uploads/`, or manage the relationships linking Terms, Media, and Content (`content_terms`, `media_terms`, `content_media`, and `cover_media_id`).
- `@newsdify/core` currently mounts plugin routes before core Ts.ED routes and lacks reserved core route prefixes (`/admin`, `/api/admin`, `/uploads`), risking route shadowing against `ADR-003`.

Without an Administrative Page MVP, Newsdify cannot be used by real editorial teams to author and organize site content end to end.

## 2. Business Value

- **Delivers a usable, end-to-end CMS editorial workflow:** Turns Newsdify's PostgreSQL data model into a working publishing tool where authenticated users can log in, rapidly publish articles from the Dashboard, manage articles/pages, organize categories/tags, upload media, and connect all three entities seamlessly.
- **Fast editorial publishing from day one:** A focused Dashboard featuring a **Quick Article Posting** widget eliminates friction for the highest-frequency editorial job—drafting or publishing an article immediately after login.
- **Enforces multi-role editorial governance without rigid DDL:** Implements extensible TypeScript registries for roles (`admin`, `editor`, `author`), content types (`article`, `page`), statuses (`draft`, `published`), and taxonomies (`category`, `tag`)—keeping PostgreSQL columns as plain `text` (zero DB `ENUM`s) so plugins can extend the CMS later without schema migrations.
- **Safe, zero-friction site onboarding for MVP:** Combines an explicit `/admin/setup` Setup Wizard placeholder with a temporary, `scrypt`-hashed bootstrap admin account (created only when `users` is empty, overridable via `NEWSDIFY_SECRET_ADMIN_*`, and flagged with a loud `WARN` log) so operators can immediately test and run fresh sites without sacrificing password hygiene.
- **Clean, unified Vue 3 + Vite developer experience:** Standardizes the Admin SPA (`packages/admin`) on Vue 3 + Vite—matching Newsdify's public theme ecosystem ([ADR-003](../adr/ADR-003-controlled-routing-and-vue-themes.md)) while keeping backend `@newsdify/sdk` zero-dependency and served cleanly by `@newsdify/core` at `/admin/*`.

## 3. Success Metrics

Delivery of `SPEC-002` is successful when all of the following are verifiably true:

1. **Authenticated Admin Access & Bootstrap Safety:**
   - On a fresh, empty `users` table, `startWebsiteServer()` (with DB configured) idempotently bootstraps a single temporary `admin` user with a `scrypt`-hashed `password_hash` (overridable via `NEWSDIFY_SECRET_ADMIN_EMAIL` / `NEWSDIFY_SECRET_ADMIN_PASSWORD`) and logs a loud `WARN` without ever logging plaintext passwords.
   - Users can sign in at `/admin/login` (receiving an `HttpOnly` session cookie backed by `user_sessions.token_hash`), access protected `/admin/*` views and `/api/admin/*` endpoints, and log out cleanly (revoking the session).
   - Unauthenticated requests to `/api/admin/*` (other than auth endpoints) return `401 Unauthorized`, and `/admin/setup` renders the Setup Wizard placeholder cleanly.
2. **Enforced Multi-Role RBAC (`admin`, `editor`, `author`):**
   - `admin` and `editor` can perform full CRUD and relationship linking across all content, terms, and media.
   - `author` can create, edit, and delete their own content (`author_id === currentUser.id`), upload media, and link terms/media to their own content, while receiving `403 Forbidden` when attempting to mutate terms or other users' content.
3. **Complete Core CMS CRUD & Built-In Type/Taxonomy Validation:**
   - Content CRUD supports built-in types `article` and `page` (validated via extensible TS registry, no DB enums), stores raw plain text / Markdown in `contents.body_text` (indexed by `search_vector`) and sanitized rendered HTML in `contents.body` (`text`), and surfaces `409 Conflict` on duplicate `(type, slug)`.
   - Term CRUD supports built-in taxonomies `category` and `tag` (validated via extensible TS registry), optional hierarchy (`parent_id` with cycle prevention) and `cover_media_id`, and surfaces `409 Conflict` on duplicate `(taxonomy, slug)`.
   - Media CRUD supports local multipart upload into `site/uploads/` (`10 MB` cap, safe MIME allowlist excluding `image/svg+xml`, magic-byte validation, pure-TS image `width`/`height` extraction), static serving at `/uploads/*` with `X-Content-Type-Options: nosniff`, metadata editing (`alt`), and safe deletion that returns `409 Conflict` (`MEDIA_IN_USE`) when referenced in `content_media`.
4. **Working End-to-End Relationship Linking:**
   - Operators can attach and detach **Term ↔ Content** (`content_terms`, including `is_primary`), **Term ↔ Media** (`media_terms`), and **Media ↔ Content** (`content_media` with `role` and `position`, plus `contents.cover_media_id` and `terms.cover_media_id`) through both the Admin API and Vue 3 Admin UI.
5. **Focused Dashboard Quick Article Posting & Core Route Protection:**
   - The `/admin` Dashboard displays the **Quick Article Posting** widget and lets an authenticated user create/publish an article directly in one flow.
   - Core routes (`/health`, `/ready`, `/api/admin/*`, `/admin/*`, `/uploads/*`) take strict precedence over plugin routes per `ADR-003`, preventing plugins from shadowing admin or system paths.
   - `pnpm build`, `pnpm test`, and `pnpm lint` pass cleanly (with `@newsdify/admin` unaffected by the SDK `N`-prefix lint rule and `@newsdify/sdk` remaining zero-dependency).

## 4. Goals

1. **Admin Authentication, Sessions, Bootstrap & Setup Placeholder:**
   - Implement email/password login and logout backed by `users` (`password_hash`) and `user_sessions` (`token_hash`) using `HttpOnly` session cookies and Node built-in `scrypt` password hashing.
   - Implement idempotent temporary bootstrap admin creation when `users` is empty (overridable via `NEWSDIFY_SECRET_ADMIN_EMAIL` / `NEWSDIFY_SECRET_ADMIN_PASSWORD`, loud `WARN` log, never logging passwords).
   - Provide a `/admin/setup` Setup Wizard placeholder route/page for future first-run onboarding.
2. **Extensible TypeScript Registries & Multi-Role RBAC (Zero DB Enums):**
   - Implement TypeScript registries in `@newsdify/core` for built-in content types (`article`, `page`), content statuses (`draft`, `published`), term taxonomies (`category`, `tag`), and user roles (`admin`, `editor`, `author`).
   - Enforce role-based permission checks across all `/api/admin/*` endpoints and reflect permissions cleanly in the Admin UI.
3. **Core CMS CRUD APIs & Relationship Linking:**
   - **Content CRUD (`/api/admin/contents`):** Create, list/filter/search, view, update, and delete `article` and `page` items; accept raw plain text or Markdown (`body_text`), render and sanitize HTML into `body` (`text`), and manage `cover_media_id`.
   - **Term CRUD (`/api/admin/terms`):** Create, list/filter by taxonomy, view, update, and delete `category` and `tag` terms (including `parent_id` cycle validation and `cover_media_id`).
   - **Media CRUD & Local Uploads (`/api/admin/media`, `/uploads/*`):** Upload files to `site/uploads/` with `10 MB` limit, safe MIME allowlist (excluding SVG), magic-byte verification, and pure-TS image dimension extraction; list, inspect, update `alt`, serve statically, and delete with `409 Conflict` when referenced in `content_media`.
   - **Linking:** Support Term ↔ Content (`content_terms`), Term ↔ Media (`media_terms`), and Media ↔ Content (`content_media` + `cover_media_id`) management cleanly across API and UI.
4. **Vue 3 Admin SPA (`packages/admin`) & Core Route Ordering:**
   - Build a clean, responsive Vue 3 + Vite SPA in `packages/admin` (`@newsdify/admin`) served by `@newsdify/core` at `/admin/*`, featuring: Login page, Setup Wizard placeholder, focused Dashboard (**Quick Article Posting** widget only), Content list/editor (with Term & Media pickers/linking), Term manager (with cover media linking), and Media library (with upload, preview, Term linking, and safe delete feedback).
   - Enforce `ADR-003` route mounting order and reserve core prefixes (`/health`, `/ready`, `/api/admin`, `/admin`, `/uploads`) so plugins cannot shadow core routes.

## 5. Non-Goals

The following are explicitly **out of scope** for `SPEC-002`:

- **User Management CRUD UI/API & real Setup Wizard flow:** Multi-role RBAC (`admin`, `editor`, `author`) is enforced in backend and UI, and `/admin/setup` exists as a placeholder, but creating/editing/deleting users, inviting users, password reset emails, and the interactive Setup Wizard belong to a future spec.
- **Content revisions / version history / scheduled publishing queues:** `contents.body` stores sanitized rendered HTML (`text`) and `contents.body_text` stores the editable plain text / Markdown (`text`); version history and editorial workflows beyond `draft`/`published` are deferred.
- **Heavy WYSIWYG / block editor (e.g., TipTap, Editor.js):** MVP uses a clean plain-text / Markdown textarea editor.
- **Custom metadata editors, site settings UI, redirects UI, or API token (`user_tokens`) UI:** `content_metadata`, `term_metadata`, `settings`, `redirects`, and `user_tokens` management screens are deferred to later specs.
- **Public website theme rendering & `resolveUrl()` frontend routing:** Public-facing pages and Vue themes (`ADR-003`) are out of scope.
- **Cloud/S3 object storage, image resizing/CDN pipelines, or SVG upload sanitization:** Media storage is local disk (`site/uploads/`) only, and `image/svg+xml` is disallowed for XSS safety.
- **Dashboard analytics, traffic charts, or extra summary widgets:** The MVP Dashboard is intentionally scoped to the **Quick Article Posting** widget only.
- **Plugin admin UI extensions / custom admin navigation slots:** Admin UI extensibility for third-party plugins is deferred until the core Admin MVP is stable.

## 6. Stakeholders

| Stakeholder | Role / Interest | Primary Need from SPEC-002 |
| --- | --- | --- |
| **Founder / Product Owner** | Platform owner & architect | Clean, working Administrative Page MVP that honors zero-DB-enum extensibility, `ADR-003` route safety, and a crisp editorial workflow. |
| **Site Administrators (`admin`)** | Own & manage the website | Immediate, secure access on a fresh site, full control over content, categories/tags, media, and links, with clear error handling. |
| **Editors (`editor`)** | Manage editorial calendar & taxonomy | Full CRUD over articles, pages, categories, tags, media, and links without needing system-admin privileges. |
| **Authors (`author`)** | Write & publish their own articles | Fast Quick Article Posting from the Dashboard, ability to upload media and link terms/media to their own content, with guardrails preventing accidental edits to others' work or site taxonomies. |
| **Core Platform & Plugin Developers** | Extend Newsdify on `@newsdify/core` | Extensible TypeScript registries for types/taxonomies/roles, strict core route reservation, and zero breaking changes to `@newsdify/sdk`. |

## 7. Constraints

1. **Upstream Dependency on `SPEC-001` (Milestone `#1`):** Database-backed slices require `SPEC-001`'s 14-table Drizzle schema (`#1`, updated so `contents.body` is `text NOT NULL`), PostgreSQL connection factory (`#2`), and runtime DB wiring (`#4`). Pure TypeScript registries/utilities and Admin SPA scaffolding may proceed in parallel where independent.
2. **Zero Database `ENUM`s & Zero SQL `DEFAULT`s:** Built-in content types (`article`, `page`), statuses (`draft`, `published`), term taxonomies (`category`, `tag`), and user roles (`admin`, `editor`, `author`) must remain plain `text` columns in PostgreSQL and be defined/validated strictly in TypeScript application code.
3. **Content Storage Contract:** `contents.body` is `text NOT NULL` (sanitized rendered HTML) and `contents.body_text` is `text NOT NULL` (raw plain text or Markdown entered in the editor, reloaded on edit and indexed by PostgreSQL `search_vector`). No `jsonb` wrapper and no revision versioning in MVP.
4. **Strict Security & Secret Handling:**
   - Never store or log plaintext passwords or raw session tokens (`password_hash` via `scrypt`, `user_sessions.token_hash` via SHA-256).
   - Preserve `NEWSDIFY_SECRET_*` stripping from `process.env` before plugin load (including `NEWSDIFY_SECRET_ADMIN_EMAIL` / `NEWSDIFY_SECRET_ADMIN_PASSWORD`).
   - Enforce `HttpOnly; SameSite=Lax` session cookies, CSRF protection on mutations, login rate limiting, HTML sanitization on rendered Markdown (`contents.body`), magic-byte + MIME validation (excluding SVG), `X-Content-Type-Options: nosniff` on `/uploads/*`, and path-traversal protection for `site/uploads/`.
5. **Package, Routing & Hosting Boundaries:**
   - Admin SPA lives in `packages/admin` (`@newsdify/admin`, Vue 3 + Vite), pre-bundled as platform code and served by `@newsdify/core` at `/admin/*` — never requiring `npm install` or frontend builds on hosting servers.
   - Uploaded media files live strictly in `site/uploads/` (site-owned data).
   - `@newsdify/sdk` remains zero-dependency (adding only backward-compatible unified `BaseHook`/`FilterHook`/`EventHook` types); `@newsdify/admin` must not trip `pnpm lint` (the SDK UI `N`-prefix rule).
   - Core prefixes (`/health`, `/ready`, `/api/admin`, `/admin`, `/uploads`) must be reserved and mounted ahead of plugin routes per `ADR-003`.
6. **Zero Native Binary Dependencies for Password Hashing & Image Dimensions:** Use Node.js built-in `crypto.scrypt` and a pure-TypeScript image header parser (PNG/JPEG/GIF/WebP) rather than native addons (`bcrypt`, `sharp`) to keep installs portable across shared hosting environments.
7. **Canonical Documentation Location (Founder Override):** `SPEC-002` and related documentation live in the repository's `docs/` directory (`docs/specs/SPEC-002-administrative-page-mvp.md`).

## 8. Functional Requirements

- **FR-1 (Extensible TypeScript Registries & Zero DB Enums):** `@newsdify/core` must provide extensible TypeScript registries (no SQL `ENUM`s) for built-in Content Types (`article`, `page`), Content Statuses (`draft`, `published`), Term Taxonomies (`category`, `tag`), and User Roles (`admin`, `editor`, `author`), plus a read-only metadata endpoint (`GET /api/admin/meta`) exposing registered types, statuses, taxonomies, and the current user's effective permissions to the Admin UI.
- **FR-2 (Authentication, Sessions, Bootstrap Admin & Setup Placeholder):**
  - Support email/password login (`POST /api/admin/auth/login`), logout (`POST /api/admin/auth/logout`), and current-session lookup (`GET /api/admin/auth/me`) backed by `users` (`password_hash`) and `user_sessions` (`token_hash`, `expires_at`, `last_used_at`, `revoked_at`).
  - On `startWebsiteServer()` with a configured DB, run idempotent `ensureBootstrapAdmin(db)` ONLY when `users` is empty: insert a single temporary `admin` user (`admin@newsdify.local`, overridable via `NEWSDIFY_SECRET_ADMIN_EMAIL` / `NEWSDIFY_SECRET_ADMIN_PASSWORD`) with a `scrypt`-hashed `password_hash`, using `ON CONFLICT (email) DO NOTHING`, and emit a loud `WARN` log without ever logging the password.
  - Serve a `/admin/setup` Setup Wizard placeholder route/view in the Admin SPA.
- **FR-3 (Multi-Role RBAC Enforcement):** Enforce role-based authorization on every `/api/admin/*` endpoint:
  - `admin`: full access across all resources.
  - `editor`: full CRUD and linking across all contents, terms, and media.
  - `author`: read access to contents/terms/media; create/update/delete **own** content (`author_id === currentUser.id`); upload media; link terms/media to **own** content; denied (`403 Forbidden`) from mutating terms, deleting media, or mutating/deleting others' content.
- **FR-4 (Term CRUD & Hierarchy):** Provide full CRUD (`/api/admin/terms`) for `category` and `tag` terms, supporting auto-generated or explicit slugs (`UNIQUE (taxonomy, slug)` → `409 Conflict`), optional `parent_id` hierarchy with cycle prevention, and `cover_media_id`.
- **FR-5 (Media Upload, CRUD, Static Serving & Term Linking):** Provide multipart file upload (`POST /api/admin/media`) into `site/uploads/YYYY/MM/<uuid>.<ext>` (`10 MB` cap, MIME allowlist + magic-byte verification excluding `image/svg+xml`, pure-TS image `width`/`height` extraction), metadata CRUD (`GET`/`PATCH`/`DELETE /api/admin/media/:id`), Term ↔ Media linking (`PUT /api/admin/media/:id/terms` backed by `media_terms`), safe static serving at `/uploads/*` (`X-Content-Type-Options: nosniff`), and safe deletion returning `409 Conflict` (`MEDIA_IN_USE`) when referenced in `content_media`.
- **FR-6 (Content CRUD, Markdown/Plain-Text Rendering & Quick Article Posting):** Provide full CRUD (`/api/admin/contents`) for `article` and `page` items with list filtering/search (`?type=`, `?status=`, `?q=` via `contents.search_vector`), storing raw plain text or Markdown in `contents.body_text` (`text NOT NULL`) and sanitized rendered HTML in `contents.body` (`text NOT NULL`), auto-setting `published_at` when transitioning to `published` if null, supporting `cover_media_id`, and powering the Dashboard's **Quick Article Posting** widget.
- **FR-7 (Content ↔ Term & Content ↔ Media Linking):** Support attaching/detaching Terms (`content_terms` with `is_primary`) and Media (`content_media` with `role` and `position`, plus `contents.cover_media_id` and `terms.cover_media_id`) cleanly on content create/update and via dedicated link endpoints.
- **FR-8 (Vue 3 Admin SPA & `ADR-003` Core Route Precedence):** Build `packages/admin` (`@newsdify/admin`) as a Vue 3 + Vite SPA (`base: "/admin/"`) served by `@newsdify/core` at `/admin` and `/admin/*` with Login, Setup Placeholder, focused Dashboard (**Quick Article Posting** widget only), Content List/Editor (with Term & Media linking), Term Manager, and Media Library. Reserve core prefixes (`/health`, `/ready`, `/api/admin`, `/admin`, `/uploads`) and mount core routes ahead of plugin routes per `ADR-003`.
- **FR-9 (Unified Event & Filter Hook Model + Admin Hook Map):** Implement a unified parent hook contract (`BaseHook<TInput, TOutput = null>`) in `@newsdify/sdk` (zero-dependency, backward-compatible) and `@newsdify/core` where **Filters** (`FilterHook<TInput, TOutput>`, non-null `TOutput`) return transformed values used by the owner to display or save in PostgreSQL, and **Events** (`EventHook<TInput> = BaseHook<TInput, null>`, `TOutput = null`) are fired with isolated error handling and no return value required. Wire all core Admin Auth, Term, Media, and Content lifecycle hooks per §11.6.

---

## 9. Technical Requirements

- **Zero Native Binary Dependencies:**
  - Password hashing: Node.js built-in `crypto.scryptSync` / `crypto.scrypt` with 16-byte random salt (`scrypt$<saltHex>$<derivedHex>`) and `crypto.timingSafeEqual`.
  - Session tokens: `crypto.randomBytes(32).toString("hex")` for raw cookie value; `crypto.createHash("sha256")` for `user_sessions.token_hash`.
  - Image dimensions: Pure-TypeScript header parser (~60 lines) extracting `width` and `height` for PNG (`IHDR`), JPEG (`SOF0`/`SOF2`), GIF (`6..9`), and WebP (`VP8`/`VP8L`/`VP8X`), returning `{ width: null, height: null }` for PDFs.
- **Markdown-to-HTML Rendering & HTML Sanitization (`contents.body`):**
  - Pure-JS Markdown renderer (or lightweight zero-native-dep parser) converting `body_text` to HTML when `format === "markdown"` (or escaping + paragraph-wrapping when `format === "text"`), followed by strict HTML sanitization stripping `<script>`, `<iframe>`, `<object>`, `<embed>`, `<style>`, `on*` event attributes, and `javascript:`/`data:` URLs.
- **Multipart Upload & Ts.ED v8 Compatibility (`packages/core/src/TsedServer.ts`):**
  - Update `TsedServer` `acceptMimes` to include `"multipart/form-data"` alongside `"application/json"` (or handle upload parsing via `multer` cleanly before JSON-only checks) so multipart uploads never fail with `406 Not Acceptable`.
  - Use `multer` (`memoryStorage` or streaming `diskStorage` with `limits: { fileSize: 10 * 1024 * 1024 }`) so magic bytes can be verified before writing to `site/uploads/`.
- **Cookie Parsing & Route Mounting (`packages/core/src/runtime.ts`):**
  - Zero-dep `parseCookies(header)` helper for `newsdify_session`.
  - Enforce `ADR-003` mount order:
    1. Core Ts.ED routes (`/health`, `/ready`, `/api/admin/*`, returning JSON `404` for unknown `/api/admin/*`)
    2. Plugin routes (`pluginRouter`, rejecting reserved prefixes `/health`, `/ready`, `/api/admin`, `/admin`, `/uploads` with `PermissionError`)
    3. Static uploads (`/uploads/*`) and Admin SPA static assets (`/admin/assets/*`)
    4. Admin SPA fallback (`GET /admin` and `GET /admin/*` → `packages/admin/dist/index.html`)
- **Admin SPA Package (`packages/admin`):**
  - New workspace package `@newsdify/admin` (`vue`, `vue-router`, `@vitejs/plugin-vue`, `vite`).
  - Configured with `base: "/admin/"` and HTML5 history router (`createWebHistory("/admin/")`).
  - Added to root `pnpm build` (`sdk` → `core` → `admin` → `cli`).
  - `@newsdify/core` resolves `adminDistDir` via `options.adminDistDir` or package resolution of `@newsdify/admin/dist`; if absent (e.g., minimal unit tests), `/admin` returns `404` cleanly without crashing boot.
  - `@newsdify/sdk` remains zero-dependency and untouched; `pnpm lint` ignores `packages/admin` (confirmed in `packages/cli/src/sdk-component-lint.ts`).

---

## 10. Data Model Changes

**No new SQL tables or DDL migrations are introduced in `SPEC-002`.**

`SPEC-002` builds directly on the 14 PostgreSQL tables delivered by `SPEC-001` (Milestone `#1`, Issues `#1`–`#5`, with `contents.body` synced to `text NOT NULL`):

| Table (`SPEC-001`) | Usage in `SPEC-002` |
| --- | --- |
| `users` | Auth credentials (`email`, `password_hash` via `scrypt`, `role` plain `text`: `admin` \| `editor` \| `author`), bootstrap admin. |
| `user_sessions` | Active session records (`token_hash` SHA-256, `ip_address`, `user_agent`, `expires_at`, `last_used_at`, `revoked_at`). |
| `terms` | Built-in `category` and `tag` CRUD, `parent_id` hierarchy (cycle-checked), `cover_media_id`, `UNIQUE (taxonomy, slug)`. |
| `media` | Uploaded file metadata (`path` relative to `site/uploads/`, `mime_type`, `size_bytes` `bigint` number mode, `width`, `height`, `alt`). |
| `contents` | Built-in `article` and `page` CRUD; `body text NOT NULL` (sanitized HTML), `body_text text NOT NULL` (raw plain text / Markdown), generated `search_vector` for `?q=` search, `status` (`draft` \| `published`), `author_id`, `cover_media_id`, `published_at`, `UNIQUE (type, slug)`. |
| `content_terms` | Term ↔ Content linking (`(content_id, term_id)` + `is_primary`). |
| `media_terms` | Term ↔ Media linking (`(media_id, term_id)`). |
| `content_media` | Media ↔ Content linking (`(content_id, media_id, role)` + `position`; `media_id ON DELETE RESTRICT`). |

*Note: `user_tokens`, `content_metadata`, `term_metadata`, `settings`, `redirects`, and `plugin_records` are untouched by `SPEC-002`.*

---

## 11. API Changes

All Admin API routes live under `/api/admin/*`, return JSON, and require an authenticated session cookie (`newsdify_session`) except `POST /api/admin/auth/login` and `GET /api/admin/auth/me` (which returns `401` when unauthenticated).

### 11.1 Authentication & Metadata
- `POST /api/admin/auth/login` — Body `{ email, password }`. Verifies `scrypt` hash, inserts `user_sessions` row (`token_hash`, 7-day `expires_at`), sets `Set-Cookie: newsdify_session=<rawToken>; HttpOnly; Path=/; SameSite=Lax[; Secure]`, returns `200 { user: { id, email, name, role } }`.
- `POST /api/admin/auth/logout` — Revokes active session (`revoked_at = new Date()`), clears `newsdify_session` cookie, returns `200 { ok: true }`.
- `GET /api/admin/auth/me` — Validates active non-expired, non-revoked session, updates `last_used_at`, returns `200 { user: { id, email, name, role }, permissions: string[] }`.
- `GET /api/admin/meta` — Returns registered `{ contentTypes, contentStatuses, taxonomies, roles, currentUserPermissions }` from TypeScript registries.

### 11.2 Term CRUD (`/api/admin/terms`)
- `GET /api/admin/terms?taxonomy=category|tag&q=...` — Lists terms (with optional taxonomy/search filter). *(Roles: `admin`, `editor`, `author`)*
- `GET /api/admin/terms/:id` — Returns single term details. *(Roles: `admin`, `editor`, `author`)*
- `POST /api/admin/terms` — Body `{ taxonomy, name, slug?, description?, parentId?, coverMediaId? }`. Validates taxonomy against TS registry, auto-generates slug if omitted, returns `201`. *(Roles: `admin`, `editor`)*
- `PATCH /api/admin/terms/:id` — Partial update; rejects `parentId` self-reference or ancestor cycles (`409 Conflict`). *(Roles: `admin`, `editor`)*
- `DELETE /api/admin/terms/:id` — Deletes term (`content_terms`/`media_terms` cascade; child `terms.parent_id` set null). *(Roles: `admin`, `editor`)*

### 11.3 Media CRUD, Upload, Serving & Term Linking (`/api/admin/media`, `/uploads`)
- `GET /api/admin/media?termId=...&q=...` — Lists media items with public `url` (`/uploads/<path>`) and linked `termIds`. *(Roles: `admin`, `editor`, `author`)*
- `GET /api/admin/media/:id` — Returns single media item with `url` and linked `terms`. *(Roles: `admin`, `editor`, `author`)*
- `POST /api/admin/media` — `multipart/form-data` (`file`, optional `alt`, optional `termIds`). Validates size (`<= 10 MB`), MIME allowlist, and magic bytes; writes `site/uploads/YYYY/MM/<uuid>.<ext>`; extracts `width`/`height`; inserts `media` (and optional `media_terms`); returns `201`. *(Roles: `admin`, `editor`, `author`)*
- `PATCH /api/admin/media/:id` — Updates `{ alt? }`. *(Roles: `admin`, `editor`)*
- `PUT /api/admin/media/:id/terms` — Body `{ termIds: string[] }`. Replaces `media_terms` links transactionally. *(Roles: `admin`, `editor`)*
- `DELETE /api/admin/media/:id` — Deletes DB row first; on Postgres `23503` (`content_media.media_id ON DELETE RESTRICT`) returns `409 { error, code: "MEDIA_IN_USE", referencedByContentIds }`; unlinks physical file only after DB delete succeeds. *(Roles: `admin`, `editor`)*
- `GET /uploads/*` — Public static file serving from `site/uploads/` with `X-Content-Type-Options: nosniff` and `index: false`.

### 11.4 Content CRUD, Linking & Quick Article Post (`/api/admin/contents`)
- `GET /api/admin/contents?type=article|page&status=draft|published&termId=...&q=...` — Lists contents (using `contents.search_vector @@ plainto_tsquery('simple', $q)` when `q` is provided), including summary term/cover metadata. *(Roles: `admin`, `editor`, `author`)*
- `GET /api/admin/contents/:id` — Returns full content record (`body`, `bodyText`, `coverMediaId`) plus linked `terms` (`content_terms` with `isPrimary`) and `media` (`content_media` with `role`, `position`). *(Roles: `admin`, `editor`, `author`)*
- `POST /api/admin/contents` — Body `{ type, title, slug?, excerpt?, bodyText, bodyFormat?: "markdown" | "text", status?, coverMediaId?, terms?: Array<{ termId, isPrimary?: boolean }>, media?: Array<{ mediaId, role, position }> }`. Validates `type` & `status` against TS registries, renders + sanitizes `bodyText` into `body`, sets `author_id = currentUser.id`, sets `published_at` if `status === "published"`, writes `content_terms` & `content_media` in one transaction, returns `201`. *(Used by both Content Editor and Dashboard Quick Article Posting widget; Roles: `admin`, `editor`, `author`)*
- `PATCH /api/admin/contents/:id` — Partial update of content fields and/or inline `terms`/`media` links; re-renders sanitized `body` whenever `bodyText` changes. *(Roles: `admin`, `editor`, or `author` if `author_id === currentUser.id`)*
- `PUT /api/admin/contents/:id/terms` — Body `{ terms: Array<{ termId, isPrimary?: boolean }> }`. Replaces `content_terms` transactionally. *(Same RBAC as `PATCH`)*
- `PUT /api/admin/contents/:id/media` — Body `{ media: Array<{ mediaId, role, position }> }`. Replaces `content_media` transactionally. *(Same RBAC as `PATCH`)*
- `DELETE /api/admin/contents/:id` — Deletes content (`content_terms` and `content_media` cascade). *(Roles: `admin`, `editor`, or `author` if `author_id === currentUser.id`)*

### 11.5 Admin SPA Routes
- `GET /admin` and `GET /admin/*` — Serves `packages/admin/dist/index.html` (static assets under `/admin/assets/*`). SPA client routes: `/admin/login`, `/admin/setup`, `/admin` (Dashboard), `/admin/contents`, `/admin/contents/new`, `/admin/contents/:id`, `/admin/terms`, `/admin/media`.

### 11.6 Unified Event & Filter Hook Model & Admin Hook Map

Both **Filters** and **Events** inherit from the same parent hook contract in `@newsdify/sdk` (zero-dependency, 100% backward-compatible with `ctx.events` and `ctx.filters`):

```ts
export interface BaseHook<TInput = unknown, TOutput = null> {
  readonly name: string;
  readonly kind: TOutput extends null ? "event" : "filter";
  readonly _input?: TInput;
  readonly _output?: TOutput;
}

export type HookCallback<TInput = unknown, TOutput = null> =
  TOutput extends null
    ? (payload: TInput) => void | null | Promise<void | null>
    : (value: TInput) => TOutput | Promise<TOutput>;

export type EventHook<TInput = unknown> = BaseHook<TInput, null>;
export type FilterHook<TInput = unknown, TOutput = TInput> = BaseHook<TInput, TOutput>;
```

- **Filters (`TOutput` non-null):** Applied via `runtime.applyFilters(hookName, input)` (isolated `try/catch` per plugin); the returned `TOutput` value is used directly by the caller to save to PostgreSQL or render/return in the response.
- **Events (`TOutput = null`):** Fired via `runtime.emitEvent(hookName, payload)` (isolated `try/catch` per plugin); no return value is needed and the caller carries on immediately.

#### Admin Filter & Event Map

| Domain | Hook Name | Kind | `TInput` → `TOutput` | When Fired / Used |
| --- | --- | --- | --- | --- |
| **Auth** | `auth.loggedIn` | Event | `{ userId, email, role, ipAddress }` → `null` | After successful login & session creation |
| **Auth** | `auth.loggedOut` | Event | `{ userId, sessionId }` → `null` | After session revocation on logout |
| **Terms** | `term.beforeSave` | Filter | `TermSavePayload` → `TermSavePayload` | Before `INSERT`/`UPDATE` into `terms` |
| **Terms** | `term.created` | Event | `{ term, actorId }` → `null` | After `terms` row created |
| **Terms** | `term.updated` | Event | `{ term, actorId }` → `null` | After `terms` row updated |
| **Terms** | `term.deleted` | Event | `{ termId, taxonomy, actorId }` → `null` | After `terms` row deleted |
| **Media** | `media.beforeUpload` | Filter | `{ alt, mimeType, sizeBytes, termIds }` → same | Before `media` row insert (after MIME/magic-byte check) |
| **Media** | `media.uploaded` | Event | `{ media, actorId }` → `null` | After file written & `media` row committed |
| **Media** | `media.deleted` | Event | `{ mediaId, path, actorId }` → `null` | After DB row deleted & file unlinked |
| **Content** | `content.bodyHtml` | Filter | `{ html, bodyText, format, type }` → `{ html, ... }` | After Markdown-to-HTML render & sanitization, before saving `contents.body` |
| **Content** | `content.beforeCreate` | Filter | `ContentCreatePayload` → `ContentCreatePayload` | Before `INSERT` into `contents` (and link tables) |
| **Content** | `content.beforeUpdate` | Filter | `ContentUpdatePayload` → `ContentUpdatePayload` | Before `UPDATE` on `contents` |
| **Content** | `content.created` | Event | `{ content, actorId }` → `null` | After `contents` row & links committed |
| **Content** | `content.updated` | Event | `{ content, actorId }` → `null` | After `contents` update committed |
| **Content** | `content.deleted` | Event | `{ contentId, type, actorId }` → `null` | After `contents` row deleted |

---

## 12. Security Considerations

- **Password & Session Hygiene:** Store only `scrypt` password hashes (`users.password_hash`) and SHA-256 session token hashes (`user_sessions.token_hash`). Never log plaintext passwords, raw session cookies, or `NEWSDIFY_SECRET_ADMIN_*` values.
- **Bootstrap Admin Risk Mitigation:** `ensureBootstrapAdmin(db)` only runs when `users` is empty, supports `NEWSDIFY_SECRET_ADMIN_EMAIL` / `NEWSDIFY_SECRET_ADMIN_PASSWORD` (stripped from `process.env` before plugin load), and emits a prominent `WARN` log reminding operators to replace the temporary credential once the Setup Wizard is implemented.
- **Cookie & CSRF Protection:** `newsdify_session` uses `HttpOnly; Path=/; SameSite=Lax` + `Secure` when served over HTTPS (`req.secure` or `x-forwarded-proto === "https"`). State-mutating requests (`POST`, `PUT`, `PATCH`, `DELETE`) to `/api/admin/*` require either a same-origin `Origin`/`Referer` header or the custom `X-Requested-With: newsdify-admin` header.
- **Brute-Force Protection:** In-memory sliding-window rate limiter on `POST /api/admin/auth/login` (default 10 attempts / 15 minutes per IP → `429 Too Many Requests`).
- **Stored XSS Prevention (`contents.body` & `/uploads/*`):**
  - All HTML written to `contents.body` is strictly sanitized (removing `<script>`, `<iframe>`, `on*` handlers, and `javascript:` URLs).
  - `image/svg+xml` is excluded from the upload MIME allowlist; uploaded files are verified by magic bytes, renamed to server-generated UUIDs, path-traversal guarded inside `site/uploads/`, and served with `X-Content-Type-Options: nosniff`.
- **Core Route Isolation:** Plugins cannot register routes under reserved core prefixes (`/health`, `/ready`, `/api/admin`, `/admin`, `/uploads`), preventing plugin route shadowing or session hijacking.

---

## 13. Integration Points

- **`SPEC-001` (`packages/core/src/db/`):** Consumes `schema` (`users`, `userSessions`, `terms`, `media`, `contents`, `contentTerms`, `mediaTerms`, `contentMedia`) and `DatabaseConnection` (`db`) from `SPEC-001` Issues `#1`, `#2`, and `#4`.
- **`packages/core/src/TsedServer.ts`:** Mounts new Admin controllers (`AuthController`, `MetaController`, `TermController`, `MediaController`, `ContentController`) and enables `"multipart/form-data"` in `acceptMimes`.
- **`packages/core/src/runtime.ts` & `server.ts`:** Enforces `ADR-003` route mount order, reserves core prefixes, passes `resolvedUploadsDir` and `adminDistDir` into `createWebsiteRuntime()`, and runs `ensureBootstrapAdmin(db)` during `startWebsiteServer()` when DB is connected.
- **`packages/admin` (`@newsdify/admin`):** Pre-built Vite bundle served statically by `@newsdify/core` at `/admin/*`; communicates exclusively via `/api/admin/*` with `credentials: "include"` and `X-Requested-With: newsdify-admin`.
- **`site/uploads/`:** Site-owned media directory used for file writes and `/uploads/*` static serving.

---

## 14. Observability Requirements

- **Bootstrap Admin Warning:** Emit structured JSON `warn` log (`{ level: "warn", msg: "Bootstrapped temporary MVP admin account — replace via Setup Wizard", email }`) when `ensureBootstrapAdmin()` creates the initial account (never logging the password).
- **Auth & RBAC Events:** Emit structured `info`/`warn` logs for failed logins, rate-limit triggers (`429`), and session logouts (with IP and sanitized email, never password or raw token).
- **Upload & Delete Errors:** Log structured `error` entries on filesystem write/unlink failures or unexpected DB errors without leaking stack traces or credentials to HTTP clients.

---

## 15. Error Handling

Consistent JSON error envelope `{ error: string, code?: string, details?: unknown }` across all `/api/admin/*` endpoints:

| HTTP Status | Condition |
| --- | --- |
| `400 Bad Request` | Missing/invalid fields, unknown `type`/`status`/`taxonomy` not in TS registry, malformed UUID. |
| `401 Unauthorized` | Missing, expired, or revoked `newsdify_session` cookie; invalid login credentials. |
| `403 Forbidden` | Authenticated user's role lacks permission (e.g., `author` mutating terms or another user's content), or failed CSRF check. |
| `404 Not Found` | Entity ID does not exist, or unknown `/api/admin/*` route (always JSON, never SPA HTML). |
| `409 Conflict` | Duplicate `(type, slug)` or `(taxonomy, slug)` (Postgres `23505`); `terms.parent_id` cycle; `DELETE /api/admin/media/:id` blocked by `content_media` `ON DELETE RESTRICT` (Postgres `23503`, `code: "MEDIA_IN_USE"`). |
| `413 Payload Too Large` | Uploaded file exceeds `10 MB` limit. |
| `415 Unsupported Media Type` | Uploaded file MIME type or magic bytes not in allowlist (e.g., SVG, HTML, executable). |
| `429 Too Many Requests` | Login rate limit exceeded. |
| `503 Service Unavailable` | Admin API invoked when no PostgreSQL database is configured on the runtime. |

---

## 16. Testing Strategy

Follow TDD (`pnpm test` remains fast and runnable offline without PostgreSQL):

1. **Offline Unit & Contract Tests (always run in `pnpm test`):**
   - **Registries & RBAC (`packages/core/test/admin-registries.test.ts`):** Built-in content types (`article`, `page`), statuses (`draft`, `published`), taxonomies (`category`, `tag`), roles (`admin`, `editor`, `author`), permission matrix (including `author` ownership), extensibility registration.
   - **Crypto, Markdown/Sanitizer & Image Parser (`packages/core/test/admin-utils.test.ts`):** `scrypt` hash/verify round-trip, `sha256` token hash, cookie parsing, Markdown → sanitized HTML (`<script>`/`javascript:`/`on*` stripped), slug generation, PNG/JPEG/GIF/WebP dimension parsing, magic-byte MIME validation (rejecting spoofed SVG/HTML).
   - **Route Guardrails (`packages/core/test/runtime.test.ts`):** Reserved core prefixes rejected for plugins (`PermissionError`), `ADR-003` mount precedence, unknown `/api/admin/*` returns JSON `404`.
2. **PostgreSQL Integration Tests (gated on `NEWSDIFY_TEST_DB_*`, verified via Docker Postgres):**
   - **Auth & RBAC:** Bootstrap admin idempotency (empty DB vs existing users), login/me/logout, revoked/expired session rejection, login rate limiting, CSRF rejection, `403` enforcement for `author` vs `editor`/`admin`.
   - **Terms:** CRUD, `parent_id` hierarchy + cycle rejection (`409`), duplicate `(taxonomy, slug)` (`409`).
   - **Media:** Multipart upload into temp `uploadsDir`, dimension extraction, `/uploads/*` serving with `nosniff`, `media_terms` linking, `409 MEDIA_IN_USE` when linked in `content_media` (file preserved), successful delete + file unlink when unreferenced.
   - **Contents & Linking:** CRUD for `article`/`page`, `body` sanitized HTML + `body_text` + `?q=` full-text search via `search_vector`, `content_terms` (`is_primary`), `content_media` (`role`, `position`), `cover_media_id`, `author` ownership checks, Quick Article Post flow.
3. **Admin SPA Build, Lint & Smoke Verification:**
   - `pnpm build` builds `@newsdify/admin` cleanly into `packages/admin/dist/`.
   - `pnpm lint` passes (confirming `packages/admin` is NOT flagged by `sdk-component-lint`).
   - HTTP/E2E smoke check confirming `/admin`, `/admin/login`, `/admin/setup`, and `/admin/contents` serve the SPA shell and `/api/admin/*` end-to-end flows work.

---

## 17. Architecture Notes

- **6-Slice Decomposition & `SPEC-001` Parallelism:**
  - Slice 1 (TS registries, RBAC policy, crypto, Markdown/sanitizer, image parser) has **zero** dependency on `SPEC-001` and can run immediately.
  - Slices 2–5 depend on `SPEC-001` (`#1`, `#2`, `#4`), with Slices 3 (Terms) and 4 (Media) parallel-safe after Slice 2 (Auth/RBAC/Routing).
  - Slice 6 (`packages/admin` Vue 3 SPA + `/admin` serving) can scaffold UI views against the locked §11 REST contract in parallel and integrate once Slices 2–5 land.
- **Content Storage (`body` + `body_text`):** Matches founder-approved `docs/data-architecture.md` and synced `SPEC-001`: `contents.body` (`text NOT NULL`) stores sanitized rendered HTML for direct theme rendering; `contents.body_text` (`text NOT NULL`) stores raw plain text / Markdown for editing and `search_vector` indexing.
- **Zero DB Enums:** All built-in types, statuses, taxonomies, and roles live in TypeScript registries so plugins can register custom types/roles in future specs without DDL migrations.
- **Canonical Docs Path:** Stored repo-local at `docs/specs/SPEC-002-administrative-page-mvp.md` per founder override.

---

## 18. Acceptance Criteria

- **AC-1 (TS Registries & Utilities):** `@newsdify/core` provides extensible TS registries for content types (`article`, `page`), statuses (`draft`, `published`), taxonomies (`category`, `tag`), and roles (`admin`, `editor`, `author`) with zero DB enums, plus `scrypt` password hashing, `sha256` token hashing, Markdown-to-sanitized-HTML rendering, slugification, magic-byte MIME validation, and pure-TS PNG/JPEG/GIF/WebP dimension parsing (zero native binary deps).
- **AC-2 (Core Route Precedence & Reserved Prefixes):** `runtime.ts` mounts core routes ahead of plugin routes per `ADR-003` and rejects plugin registration under `/health`, `/ready`, `/api/admin`, `/admin`, or `/uploads` with `PermissionError`; unknown `/api/admin/*` routes return JSON `404`.
- **AC-3 (Auth, Sessions & Security Controls):** `POST /api/admin/auth/login`, `POST /api/admin/auth/logout`, and `GET /api/admin/auth/me` manage `user_sessions` (`token_hash` only) via `HttpOnly; SameSite=Lax` cookies, enforce CSRF checks on mutations and login rate limiting (`429`), and return `401` for missing/expired/revoked sessions.
- **AC-4 (Bootstrap Admin & Setup Placeholder):** `ensureBootstrapAdmin(db)` idempotently creates a single `scrypt`-hashed `admin` user ONLY when `users` is empty (overridable via `NEWSDIFY_SECRET_ADMIN_EMAIL` / `NEWSDIFY_SECRET_ADMIN_PASSWORD`, stripped before plugin load), emits a `WARN` log without logging passwords, and `/admin/setup` renders the Setup Wizard placeholder.
- **AC-5 (Multi-Role RBAC Enforcement):** `admin` and `editor` have full CRUD/linking across contents, terms, and media; `author` can read all, CRUD own content (`author_id === currentUser.id`), upload media, and link terms/media to own content, receiving `403 Forbidden` on term mutations, media deletion, or editing/deleting others' content.
- **AC-6 (Term CRUD & Hierarchy):** `/api/admin/terms` supports full CRUD for `category` and `tag` terms, `parent_id` hierarchy with cycle rejection (`409`), `cover_media_id`, and `409 Conflict` on duplicate `(taxonomy, slug)`.
- **AC-7 (Safe Media Upload, Static Serving & Term Linking):** `/api/admin/media` accepts `multipart/form-data` up to `10 MB`, enforces safe MIME allowlist (`jpeg`, `png`, `webp`, `gif`, `pdf`; no `svg`) + magic-byte validation, writes UUID paths inside `site/uploads/` (path-traversal safe), stores extracted `width`/`height`, serves `/uploads/*` with `X-Content-Type-Options: nosniff`, and supports `PUT /api/admin/media/:id/terms` (`media_terms`).
- **AC-8 (Safe Media Deletion & `ON DELETE RESTRICT`):** `DELETE /api/admin/media/:id` returns `409 Conflict` (`code: "MEDIA_IN_USE"`) and preserves the file on disk when referenced in `content_media`; when unreferenced, deletes the DB row first and then unlinks the physical file.
- **AC-9 (Content CRUD, Sanitized HTML & Search):** `/api/admin/contents` supports full CRUD for `article` and `page`, stores raw plain text / Markdown in `body_text` and sanitized rendered HTML in `body` (stripping XSS vectors), supports `?type=`, `?status=`, and `?q=` (`search_vector`) filtering, auto-sets `published_at` on publish, and returns `409` on duplicate `(type, slug)`.
- **AC-10 (Content Linking & Quick Article Post):** Content create/update and link endpoints manage `content_terms` (with `is_primary`), `content_media` (with `role`, `position`), and `cover_media_id` transactionally; the Dashboard Quick Article Posting flow creates/publishes an article end to end.
- **AC-11 (Vue 3 Admin SPA & Serving):** `packages/admin` (`@newsdify/admin`) builds cleanly via Vite (`base: "/admin/"`), is served by `@newsdify/core` at `/admin` and `/admin/*`, and delivers working Login, Setup Placeholder, Dashboard (Quick Article Posting only), Content List/Editor + Linking, Term Manager, and Media Library views with role-aware controls.
- **AC-12 (Full Verification & Clean Boundaries):** `pnpm build`, `pnpm test` (offline unit suite), and `pnpm lint` (confirming `packages/admin` is not flagged by SDK `N`-prefix lint) pass; `@newsdify/sdk` remains zero-dependency; PostgreSQL integration tests pass against Docker Postgres; `README.md` documents `/admin` access and bootstrap usage.
- **AC-13 (Unified Event/Filter Hook Model & Admin Hook Map):** `@newsdify/sdk` exports the unified `BaseHook<TInput, TOutput = null>`, `FilterHook<TInput, TOutput>`, and `EventHook<TInput>` (`TOutput = null`) types (zero-dependency, backward-compatible with `ctx.events`/`ctx.filters`), and Admin Auth, Term, Media, and Content services apply/emit all hooks in §11.6 with isolated plugin error handling.

---

## 19. Rollout and Rollback Plan

### Rollout (6 Sequenced Slices)
1. **Slice 1 (`packages/core`):** Extensible TS registries, RBAC policy, `scrypt`/`sha256` crypto, Markdown-to-sanitized-HTML renderer, slugifier, magic-byte & pure-TS image header parser. *(No dependencies — parallelizable with `SPEC-001`)*
2. **Slice 2 (`packages/core`):** Auth endpoints (`/api/admin/auth/*`, `/api/admin/meta`), `user_sessions`, RBAC & CSRF middleware, login rate limit, `ensureBootstrapAdmin()`, `ADR-003` route mount order & reserved core prefixes. *(Depends on `SPEC-001` `#1`, `#2`, `#4` + Slice 1)*
3. **Slice 3 (`packages/core`):** Term CRUD API (`/api/admin/terms`) with hierarchy cycle protection. *(Depends on Slice 2; parallel-safe with Slice 4)*
4. **Slice 4 (`packages/core`):** Media multipart upload, `TsedServer` `acceptMimes` update, CRUD, `/uploads/*` static serving, `media_terms` linking, and `409 MEDIA_IN_USE` handling. *(Depends on Slice 2; parallel-safe with Slice 3)*
5. **Slice 5 (`packages/core`):** Content CRUD (`/api/admin/contents`), `content_terms` & `content_media` linking, `search_vector` search, `author` ownership RBAC, and Quick Article Post support. *(Depends on Slices 3 & 4)*
6. **Slice 6 (`packages/admin` + `packages/core` + docs):** Vue 3 Admin SPA (`/admin/*`), `@newsdify/core` SPA static/fallback serving, root `pnpm build` integration, and `README.md` documentation. *(Depends on Slices 2–5 for E2E; UI scaffold parallelizable once §11 API contract is locked)*

### Rollback Plan
- **Application rollback:** Because `SPEC-002` adds no DDL migrations beyond `SPEC-001`, rolling back the `@newsdify/core` and `@newsdify/admin` release cleanly disables `/admin` and `/api/admin/*` without requiring database schema rollback. Existing uploaded files in `site/uploads/` and rows in `SPEC-001` tables remain intact.

---

## 20. Open Decisions

**None.** Zero planning-blocking open decisions remain. All scope boundaries, content storage (`contents.body text NOT NULL` sanitized HTML + `contents.body_text text NOT NULL` raw plain text / Markdown), multi-role RBAC matrix (`admin`/`editor`/`author`, User CRUD deferred), bootstrap admin + `/admin/setup` placeholder, focused Dashboard (Quick Article Posting only), media upload limits/MIME allowlist (excluding SVG), Vue 3 SPA packaging (`packages/admin`), and `SPEC-001` upstream prerequisites are confirmed.
