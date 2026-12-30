# SPEC-007: WordPress REST Migration (`relak.la`)

- **Spec ID:** `SPEC-007`
- **Status:** Approved
- **Owner:** Founder (Product Owner) / Strategist (Business Sections) / Tech-Lead (Technical Sections)
- **Date:** `2026-12-30`
- **Source Site:** `https://relak.la` (WordPress)
- **Repository:** `Antpolis/newsdify`
- **Target Branch:** `spec/SPEC-007`

---

## 1. Business Sections (Strategist)

### Problem Statement

Newsdify has reached Phase 1 publication readiness (`SPEC-006`), but the founder's existing live publication (`https://relak.la`) still runs on WordPress with **862 posts and pages** (841 published posts, 5 draft/scheduled posts, 16 published pages), **14 authors**, **643 hierarchical categories**, **2,373 tags**, and thousands of featured and inline images. Today, moving `relak.la` onto Newsdify through Newsdify's own Admin REST API is blocked by four concrete capability gaps:

1. **No User/Author Management:** Newsdify has no Admin API or Admin UI to create or manage users/authors beyond the initial bootstrap admin account, so the 14 `relak.la` authors cannot be migrated or managed.
2. **No Historical Date or Author Assignment via API:** Creating content via `/api/admin/contents` hardcodes the author to the logged-in admin and stamps `publishedAt` to the current time, destroying historical publication timelines and author attribution.
3. **No Remote Media Import:** `/api/admin/media` only accepts local multipart file uploads, forcing manual download/re-upload or fragile hotlinking to `relak.la` (which will break once WordPress is retired). Additionally, a public-site rendering defect currently omits the `/uploads/` prefix on cover media URLs, preventing migrated cover images from displaying to readers.
4. **No Repeatable, Reversible Migration Workflow:** Because migration targets a live or staging Newsdify server, running an ad-hoc import without per-URL tracking and a safe REST rollback/cleanup path risks leaving partially migrated, orphaned, or duplicate content on a production server.

Solving this now validates Newsdify's REST API against a real multi-year publication and clears the path to retire the legacy WordPress installation for `relak.la`.

### Business Value

- **For the Founder / Publisher:**
  - Enables a complete, auditable move of `relak.la` from WordPress to Newsdify using Newsdify's official public/admin REST surface — proving Newsdify can power a real publication with hundreds of articles, thousands of taxonomy terms, and multiple authors.
  - Eliminates ongoing dependence on WordPress hosting, plugins, and external image hotlinks by re-hosting all featured and inline media inside Newsdify.
  - Delivers reusable platform capabilities (Admin User Management, remote media import via `imageURL`, author/date assignment on content APIs) that directly benefit future publications and editorial teams beyond `relak.la`.
  - Reduces operational risk on staging/live servers through verifiable per-URL progress tracking (862 URL sub-issues) and deterministic REST cleanup/rollback if any test or migration step fails.
- **For Readers:**
  - Preserves the full archive of `relak.la` articles and pages with accurate original publish dates, proper author attribution, intact category/tag taxonomy, matching slugs, and self-hosted images that load reliably without broken hotlinks.
  - Ensures unpublished WordPress drafts/private/scheduled items remain strictly inaccessible to public visitors (HTTP 404).

### Success Metrics

1. **Complete Content Parity (862/862 URLs Accounted For):** All 862 inventoried WordPress posts and pages (841 published posts, 5 non-published posts, 16 published pages) are tracked 1-to-1 as GitHub URL sub-issues, migrated via REST, and verified — with 100% of migrated items preserving their WordPress slug, original `publishedAt` timestamp, author attribution, and taxonomy relationships.
2. **Author & Taxonomy Completeness:** All 14 WordPress authors are migrated into Newsdify as `editor` users (or matched to an existing account by email), and all 643 categories (preserving parent/child hierarchy) and 2,373 tags exist in Newsdify via REST.
3. **Zero `relak.la` Hotlinks & Working Cover Images:** 100% of migrated featured images and reachable inline `<img>` assets are re-hosted in Newsdify via `POST /api/admin/media` (`imageURL`) and rewritten to Newsdify `/uploads/...` URLs; cover images render properly on public Newsdify pages. Any unreachable third-party inline images are explicitly logged without aborting the post.
4. **Draft Privacy Preserved:** 100% of non-published WordPress items (`draft`, `private`, `pending`, `future`) are stored in Newsdify as `draft` and return HTTP 404 to unauthenticated visitors.
5. **Verified Rollback & Cleanup:** Before full migration, a staged single-URL migration + REST rollback test against the target server leaves zero orphaned contents, terms, media records/files, or test users — and never deletes pre-existing records or the active admin user.
6. **Admin User Management Operational:** Administrators can create, list, edit roles (`admin`, `editor`, `author`), and delete users from the Admin UI and `/api/admin/users`, while non-admin roles (`editor`, `author`) are denied access to user management.

### Goals

1. **Admin User Management (API + UI):** Provide admin-only user CRUD endpoints (`/api/admin/users`) and an Admin SPA Users page supporting `admin`, `editor`, and `author` roles, with safeguards against self-lockout or removing the last admin.
2. **Remote Media Import via REST:** Extend `POST /api/admin/media` to accept an `imageURL` field so Newsdify can safely fetch, validate, and store images from remote servers without requiring local file uploads.
3. **Historical Content Metadata via REST:** Extend `/api/admin/contents` (`POST` and `PATCH`) to accept explicit `authorId` (for `admin`/`editor` callers) and `publishedAt` (ISO-8601 timestamp) so migrated content retains authentic author credit and publication dates.
4. **Public Cover Media Rendering Fix:** Fix the public query cover media URL prefix (`/uploads/`) so migrated cover images display correctly on public pages.
5. **End-to-End WordPress REST Migration & Rollback:** Provide a repeatable, REST-only migration workflow that inventories `relak.la`, migrates authors, categories, tags, featured/inline media, posts, and pages (both published and unpublished), rewrites inline image URLs to Newsdify-hosted URLs, and supports safe reverse-order REST rollback/cleanup for single-URL tests or full runs.
6. **Per-URL Migration Tracking in GitHub:** Track migration execution with a Main Migration Issue on Project #14, 10 batch parent issues (respecting GitHub's 100-child sub-issue limit), and 862 individual URL sub-issues (kept off Project #14) so every single URL has an auditable migration status.

### Non-Goals

- **No Direct Database Migration:** Importing SQL dumps, writing directly to PostgreSQL tables, or copying files directly into storage bypassing Newsdify's HTTP API is explicitly out of scope. The migration must exercise and validate Newsdify's REST API end to end.
- **No Redirects Management API (`/api/admin/redirects`):** Matching WordPress slugs is sufficient for `SPEC-007`. Building a Redirects Admin REST API or generating 301 redirect rules from legacy WordPress permalink structures is out of scope and deferred to a future spec.
- **No Bearer / API Token Authentication:** Existing session-cookie authentication (`/api/auth/login` + CSRF header) is sufficient for the migration runner. Implementing long-lived personal access tokens or Bearer token auth over `user_tokens` is out of scope.
- **No Raw `<iframe>` Allowlist in `sanitizeHtml()`:** Core HTML sanitization must remain strict against XSS; `SPEC-007` will not allowlist raw `<iframe>` tags in `sanitizeHtml()`. The rare WordPress post containing an `<iframe>` embed (1 of 116 sampled items) may be handled in the migration script (e.g., converting to a safe fallback link) rather than weakening core sanitization.
- **No WordPress Password Hash Migration:** WordPress REST APIs do not expose user password hashes; migrated authors receive safe random/placeholder passwords and can have passwords reset by an admin later.
- **No Comments, Plugin Shortcodes, or WordPress Theme Porting:** Only core publication entities (authors, categories, tags, media, posts, and pages) are in scope.

### Stakeholders

- **Founder / Publisher:** Primary admin user, owner of `https://relak.la`, and final approver for spec scope, staged test verification, and production cutover.
- **Editorial Team / Migrated Authors (14 WordPress authors):** Imported into Newsdify with the `editor` role so they retain author attribution on historical articles and can later be granted access to publish in Newsdify.
- **Public Readers of `relak.la`:** End consumers of the migrated articles, pages, taxonomies, and images; affected by content fidelity, image availability, and accurate dates/byline attribution.
- **Engineering Roles (Strategist, Tech-Lead, Builder, Reviewer):** Responsible for spec definition, API/UI implementation, security review (especially SSRF and RBAC), migration execution, and verification.

### Constraints

- **REST-Only Migration:** All reads from `relak.la` use the WordPress REST API (`/wp-json/wp/v2/...`) and all writes/deletes against Newsdify use Newsdify's Admin REST API (`/api/auth/*`, `/api/admin/*`). No direct DB reads/writes.
- **Secret Hygiene (`.migration.env`):** WordPress credentials for `relak.la` reside in `/home/chrissim/Projects/Antpolis/newsdify/.migration.env` (`USERNAME`, `PASSWORD`). Raw secret values must never be committed to Git, written to specs/issues/manifests, or printed in logs or terminal output.
- **GitHub Sub-Issue Cap & Board Hygiene:** GitHub limits native sub-issues to **100 direct children per parent issue**, and secondary rate limits constrain bulk issue creation/closure. To satisfy the 1-sub-issue-per-URL requirement for all 862 URLs without hitting platform caps or flooding Project #14:
  - **1 Main Migration Issue** is added to Project #14.
  - **10 Batch Parent Issues** (9 post batches of ≤100 URLs + 1 pages batch of 16 URLs) sit under the Main Migration Issue.
  - **862 URL Sub-Issues** sit under their respective batch parents, are **kept off Project #14**, and are created/closed via a throttled, idempotent script.
- **Live/Staging Target & Mandatory Rollback/Cleanup:** Because migration executes against a live or staging Newsdify server, every migration run must record created Newsdify entity IDs in a local, gitignored manifest and provide a REST rollback command that deletes only records created by that run (in safe dependency order) without touching pre-existing data or the active admin account.
- **Status Mapping & Public Privacy:** WordPress `publish` maps to Newsdify `published`; WordPress `draft`, `private`, `pending`, and `future` all map to Newsdify `draft` so unpublished content is never exposed publicly.
- **Repository & Architectural Guardrails:** All Newsdify API and UI changes must conform to `AGENTS.md` and `.agents/rules/architecture.md` (package boundaries `core`/`cli`/`sdk`, repository classes extending `BaseRepository`, Ts.ED DI, Drizzle ORM on PostgreSQL, Vue 3 Admin SPA in `packages/core/src/ui/`, and no new DB schema migrations required).

---

## 2. Technical Sections (Tech-Lead)

### Functional Requirements

1. **FR-1 — Admin User CRUD & Role Management (API):**
   - Administrators (`role: "admin"`) can list, view, create, update (`name`, `email`, `role`, `password`), and delete users via `/api/admin/users`.
   - Supported roles are `admin`, `editor`, and `author` (validated against `UserFilterHook.getRoles()`).
   - Non-admin roles (`editor`, `author`) receive HTTP `403` on all `/api/admin/users` endpoints.
   - Passwords are always hashed using Newsdify's existing password utility (`packages/core/src/ulti/password.ulti.ts`) and `passwordHash` is never returned in any API response.
2. **FR-2 — Admin User Management UI:**
   - The Admin SPA (`packages/core/src/ui/`) includes a Users management page (`views/UsersView.vue`) mounted at `/users`.
   - Navigation to `/users` is visible only to `admin` users; non-admins navigating directly to `/users` are redirected or shown an access-denied state.
   - Admins can create users, edit user details/roles/passwords, and delete users with inline validation and error feedback.
3. **FR-3 — Remote Media Import (`imageURL`):**
   - `POST /api/admin/media` accepts either the existing `multipart/form-data` (`file`) upload or an `imageURL` field (`application/json` `{ imageURL, alt?, termIds? }` or multipart form field `imageURL`).
   - Newsdify fetches the remote image through an SSRF-safe fetcher, validates size (≤ `MAX_MEDIA_UPLOAD_BYTES`, 10 MB) and MIME/magic bytes (JPEG, PNG, WebP, GIF, PDF), stores the file through `MediaRepository.uploadMedia()`, and returns the standard media DTO (`201 Created`).
4. **FR-4 — Historical `authorId` & `publishedAt` on Content API:**
   - `POST /api/admin/contents` and `PATCH /api/admin/contents/:id` accept optional `authorId?: string | null` and `publishedAt?: string | null` (ISO-8601).
   - Only `admin` and `editor` callers may set `authorId` to a user other than `session.user.id` (`author` role receives `403`); when omitted on `POST`, `authorId` defaults to the authenticated actor.
   - Explicit `publishedAt` is preserved on both `POST` and `PATCH`; when omitted on publish, existing auto-`now()` behavior is preserved.
5. **FR-5 — Public Cover Media URL Fix:**
   - `packages/core/src/theme/public-queries.ts` (`hydrateContents`) prefixes relative `media.path` values with `/uploads/` (avoiding double-prefixing if already `/uploads/...`) so migrated cover images render on public pages.
6. **FR-6 — WordPress REST Migration & Rollback Runner:**
   - Reads `https://relak.la/wp-json/wp/v2/` using credentials from `.migration.env` (`USERNAME`, `PASSWORD`) and writes exclusively to Newsdify Admin REST API (`/api/auth/login` + CSRF header `X-Requested-With: newsdify-admin`).
   - Migrates in dependency order: **inventory** → **authors** (created as `role: "editor"` with random 32-byte placeholder password, or reused by lowercase email) → **categories** (parent-before-child) & **tags** → **featured & inline media** (via `POST /api/admin/media` `imageURL`, deduplicated by source URL) → **posts (`article`) & pages (`page`)** with rewritten inline `<img src="/uploads/...">`, preserved slug, `authorId`, `publishedAt`, `coverMediaId`, term links, and status mapping (`publish` → `published`; `draft`/`private`/`pending`/`future` → `draft`).
   - Rare `<iframe>` embeds in WordPress HTML are converted to a safe `<a href="...">` fallback link prior to submission so `sanitizeHtml()` stays strict without losing the reference.
   - Supports single-URL execution (`--url <wp-url>`), full/batch execution, and safe reverse-order REST rollback (`--rollback <manifest>` and `--rollback-url <wp-url>`).
7. **FR-7 — GitHub Per-URL Sub-Issue Tracking:**
   - A throttled, idempotent sync script creates and updates the GitHub hierarchy for `relak.la`: **1 Main Migration Issue** (on Project #14) → **10 Batch Parent Issues** (9 post batches of ≤100 + 1 pages batch of 16) → **862 URL Sub-Issues** (kept off Project #14).

---

### Technical Requirements

- **Package & Layer Boundaries:** Follow `AGENTS.md` and `.agents/rules/architecture.md`:
  - All core API/repo/utility/UI changes live in `packages/core/`.
  - Migration runner and GitHub sub-issue sync scripts live under `scripts/migration/` (or `packages/cli` if packaged; prefer `scripts/migration/` for `relak.la`-specific operational scripts so `packages/cli` stays focused on platform commands).
  - Never add new directories under `packages/`.
- **Repository & DI Conventions:**
  - `UserRepository` lives at `packages/core/src/repo/user.repo.ts`, exports `class UserRepository extends BaseRepository<UserDto>`, uses `NEWSDIFY_DB` DI, and is re-exported from `packages/core/src/repo/index.ts`.
  - `UserController` lives at `packages/core/src/controllers/api/UserController.ts`, is registered in `packages/core/src/TsedServer.ts`, and wired in `packages/core/src/runtime.ts`.
- **Utility Placement:**
  - SSRF-safe remote media fetcher lives at `packages/core/src/ulti/remote-media.ulti.ts`.
- **Zero New Runtime Dependencies Where Standard Node APIs Suffice:**
  - Use Node built-in `dns`, `net`, `http`/`https` (or `undici`/native `fetch` with custom pinned lookup), and `crypto.randomBytes` for remote fetching and placeholder passwords.
- **Gitignore Hygiene:**
  - Add `.migration.env` and `migration-state/` to `.gitignore`.

---

### Data Model Changes

**Not applicable — zero PostgreSQL schema migrations required.**

Verified against existing Drizzle schemas in `packages/core/src/db/schema/`:
- `users.ts` (`UsersSchema`): already has `id`, `email` (unique), `name`, `role`, `passwordHash`, `createdAt`, `updatedAt`.
- `user_sessions.ts` (`UserSessionsSchema`): already links `userId` with `ON DELETE CASCADE` (supports session revocation on password/role change).
- `contents.ts` (`ContentsSchema`): already has `authorId` (`ON DELETE SET NULL`), `publishedAt`, `coverMediaId` (`ON DELETE SET NULL`), `status`, `slug`, `body`, `bodyText`.
- `content_media.ts` (`ContentMediaSchema`): `contentId` is `ON DELETE CASCADE`, `mediaId` is `ON DELETE RESTRICT` (enforces `409 MEDIA_IN_USE` unless content is deleted first).
- `content_terms.ts` (`ContentTermsSchema`): `contentId` is `ON DELETE CASCADE`, `termId` is `ON DELETE CASCADE`.
- `terms.ts` (`TermsSchema`): already has `parentId` (`ON DELETE SET NULL`) and `coverMediaId` (`ON DELETE SET NULL`).

---

### API Changes

All new/modified endpoints are non-breaking extensions under `/api/admin/*`. All require `requireAdminAuth`; all mutating requests (`POST`, `PATCH`, `DELETE`) require `verifyCsrfRequest` (`X-Requested-With: newsdify-admin`).

#### 1. Users API (`/api/admin/users`) — New (`UserController.ts`)

Requires new admin-only RBAC permissions in `packages/core/src/admin/rbac.ts`: `"user:read" | "user:create" | "user:update" | "user:delete"` (assigned to `admin` only; split `ADMIN_ONLY_PERMISSIONS` from `EDITOR_PERMISSIONS`).

| Method & Path | Permission | Request Body / Query | Success Response | Error Codes |
|---|---|---|---|---|
| `GET /api/admin/users` | `user:read` | Optional `?role=&search=&limit=&offset=` | `200 { items: UserDto[], total }` | `401`, `403` |
| `GET /api/admin/users/:id` | `user:read` | — | `200 UserDto` | `400 INVALID_ID`, `401`, `403`, `404 NOT_FOUND` |
| `POST /api/admin/users` | `user:create` | `{ email, name, role, password }` | `201 UserDto` | `400 VALIDATION_ERROR` / `INVALID_ROLE`, `401`, `403`, `409 DUPLICATE_EMAIL` |
| `PATCH /api/admin/users/:id` | `user:update` | `{ email?, name?, role?, password? }` | `200 UserDto` | `400 CANNOT_DEMOTE_SELF` / `INVALID_ROLE`, `401`, `403`, `404`, `409 DUPLICATE_EMAIL` / `LAST_ADMIN_REQUIRED` |
| `DELETE /api/admin/users/:id` | `user:delete` | — | `200 { deleted: true }` (or `204`) | `400 CANNOT_DELETE_SELF`, `401`, `403`, `404`, `409 LAST_ADMIN_REQUIRED` |

- `UserDto` (`packages/core/src/dto/user.dto.ts`): `{ id, email, name, role, createdAt, updatedAt }` — `passwordHash` is never serialized.
- Email is trimmed and normalized to lowercase before uniqueness check and storage.

#### 2. Media API (`POST /api/admin/media`) — Extended (`MediaController.ts`)

- Existing `multipart/form-data` with `file` continues to work unchanged.
- New mode: `application/json` `{ imageURL: string, alt?: string, termIds?: string[] }` (or `multipart/form-data` with `imageURL` text field when no `file` is provided).
- Check `req.is("application/json")` before invoking `parseMultipart`.
- Response: `201` with existing `MediaDto` shape (including `url: "/uploads/..."`).
- Errors: `400 INVALID_IMAGE_URL` (malformed URL, disallowed scheme, credentials in URL, SSRF-blocked IP/host, unsupported MIME/magic bytes), `413 PAYLOAD_TOO_LARGE` (> 10 MB), `422` or `502 REMOTE_FETCH_FAILED` (upstream timeout/HTTP error/redirect limit exceeded).

#### 3. Contents API (`POST /api/admin/contents`, `PATCH /api/admin/contents/:id`) — Extended (`ContentController.ts` + `ContentRepository`)

- New optional fields on `POST` and `PATCH`:
  - `authorId?: string | null`:
    - If provided and different from `session.user.id`: caller must have `admin` or `editor` role (`author` receives `403 FORBIDDEN`).
    - Must be a valid UUID (`400 INVALID_AUTHOR_ID`) referencing an existing row in `users` (`400 AUTHOR_NOT_FOUND`).
    - On `POST`, defaults to `session.user.id` when omitted.
  - `publishedAt?: string | null`:
    - If provided as non-null string, must parse to a valid ISO-8601 `Date` (`400 INVALID_PUBLISHED_AT`).
    - On `POST` and `PATCH`, explicit `publishedAt` is persisted directly; if omitted when transitioning to `published`, existing auto-`now()` behavior remains.

---

### Security Considerations

1. **SSRF Protection on `POST /api/admin/media` (`imageURL`):**
   - Allowlist protocols `http:` and `https:` only; reject `file:`, `data:`, `ftp:`, `gopher:`, and any URL containing `username`/`password` credentials.
   - Resolve target hostname via `dns.lookup(hostname, { all: true })` and verify **every** returned IP is public — block loopback (`127.0.0.0/8`, `::1`), RFC1918 private (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`), link-local / cloud metadata (`169.254.0.0/16`, `fe80::/10`), CGNAT (`100.64.0.0/10`), IPv6 ULA (`fc00::/7`), unspecified (`0.0.0.0/8`, `::`), multicast/reserved ranges, and IPv4-mapped IPv6 addresses (`::ffff:...`) by unwrapping and validating the embedded IPv4.
   - Pin the validated IP address on the outbound socket/request lookup to prevent DNS rebinding (TOCTOU).
   - Handle redirects manually (`redirect: "manual"`, max 3 hops), re-running full URL + DNS + IP validation on every redirect `Location`.
   - Enforce a hard request timeout (`15s`) and streaming byte cap (`MAX_MEDIA_UPLOAD_BYTES` = 10 MB) so oversized or slowloris responses cannot exhaust memory.
   - Validate downloaded bytes using existing `validateUploadInput()` magic-byte sniffing (normalizing `Content-Type` header and sniffing when remote returns `application/octet-stream`).
2. **Admin-Only User Management & Lockout Guards:**
   - Split `user:read`, `user:create`, `user:update`, `user:delete` into `ADMIN_ONLY_PERMISSIONS`; `editor` and `author` cannot call `/api/admin/users`.
   - Prevent self-deletion (`400 CANNOT_DELETE_SELF`) and self-demotion (`400 CANNOT_DEMOTE_SELF`).
   - Enforce last-admin protection inside a PostgreSQL transaction (`409 LAST_ADMIN_REQUIRED`) when deleting or demoting an `admin`.
   - Revoke active `user_sessions` for a target user whenever their password is changed or their role is downgraded.
3. **Author Attribution Authorization:**
   - Prevent `author`-role users from spoofing `authorId` on `POST`/`PATCH /api/admin/contents` (`403`).
4. **Secret Hygiene (`.migration.env`):**
   - Load WordPress credentials (`USERNAME`, `PASSWORD`) and Newsdify admin login credentials strictly from `.migration.env` / environment variables at runtime.
   - `.migration.env` and `migration-state/` are gitignored; never log, echo, or persist raw credentials, cookies, or auth headers in logs, manifests, or GitHub issues.
5. **HTML Sanitization Integrity:**
   - Keep `sanitizeHtml()` strict (do not allowlist `<iframe>`, `<script>`, or `<svg>`).

---

### Integration Points

1. **WordPress REST API (`https://relak.la/wp-json/wp/v2/`):**
   - Endpoints consumed: `/users`, `/categories`, `/tags`, `/media`, `/posts` (`status=publish,draft,private,pending,future`), `/pages` (`status=publish,draft,private,pending,future`) using HTTP Basic Auth (WordPress Application Password from `.migration.env`) with pagination (`per_page=100`, `page=N`).
   - Failure behavior: retry transient `429`/`5xx` with exponential backoff (max 3 attempts); fail fast on `401`/`403` auth errors.
2. **External Image Hosts (Inline `<img>` URLs in `relak.la` content):**
   - Includes `relak.la` uploads and third-party domains (`upload.wikimedia.org`, `cdn.britannica.com`, `science.nasa.gov`, `i.guim.co.uk`, etc.).
   - Failure behavior: send a polite `User-Agent`; if an external inline image fails (`403`/`404`/timeout/SSRF reject), log a structured warning in the migration report and leave the image unresolved (or record it in the URL's issue comment) without aborting the post migration. Featured image failure is logged prominently as a warning/partial item for review.
3. **Newsdify Admin REST API (`/api/auth/login`, `/api/admin/users`, `/api/admin/terms`, `/api/admin/media`, `/api/admin/contents`):**
   - Authenticated via session cookie + `X-Requested-With: newsdify-admin`.
   - Failure behavior: idempotent lookup-or-create by email (users) / slug+taxonomy (terms) / source URL map (media) / slug+type (contents) so retries never duplicate records.
4. **GitHub REST/GraphQL API (`gh` CLI on `Antpolis/newsdify`):**
   - Used by the throttled sub-issue sync script to create the 10 batch parent issues and 862 URL sub-issues (linked via sub-issue relationship, kept off Project #14) and close each URL sub-issue with migration evidence upon verification.
   - Failure behavior: throttle requests (~1 req/sec with `Retry-After` / secondary rate-limit backoff) and persist created issue numbers in local state so re-runs are idempotent.

---

### Observability Requirements

- **Structured Migration & Rollback Logs:** Emit timestamped JSON/structured progress logs (phase, WP ID, Newsdify ID, slug, URL, action `created`/`reused`/`skipped`/`failed`, duration, sanitized error message — zero secrets/cookies).
- **Append-Only Run Manifest (`migration-state/<run-id>.jsonl`):**
  - Written immediately after each successful `POST` to Newsdify:
    ```json
    {"ts":"...","entityType":"user|term|media|content","action":"created|reused","wpId":123,"newsdifyId":"...","slug":"...","url":"..."}
    ```
  - Enables deterministic resume, auditability, and exact rollback.
- **Run Summary Report:** At the end of each run (or rollback), print and save `migration-state/<run-id>-summary.json` with counts of created/reused/failed entities per type, broken external image warnings, and any manual follow-up items.
- **Core Server Logs:** Use existing `LoggerService` for `/api/admin/users` mutations and remote media fetch failures (logging target host and error code, never raw credentials).

---

### Error Handling

- **User Management API Errors:**
  - `400 INVALID_ID` / `VALIDATION_ERROR` / `INVALID_ROLE` / `CANNOT_DELETE_SELF` / `CANNOT_DEMOTE_SELF`
  - `404 NOT_FOUND`
  - `409 DUPLICATE_EMAIL` / `LAST_ADMIN_REQUIRED`
- **Remote Media Import Errors:**
  - `400 INVALID_IMAGE_URL` (bad URL, disallowed protocol, SSRF-blocked IP, unsupported file type/magic bytes)
  - `413 PAYLOAD_TOO_LARGE` (exceeds 10 MB)
  - `502 REMOTE_FETCH_FAILED` (upstream non-2xx, DNS failure, timeout, > 3 redirects)
- **Content API Errors:**
  - `403 FORBIDDEN` (non-admin/editor attempting to assign another `authorId`)
  - `400 INVALID_AUTHOR_ID` / `AUTHOR_NOT_FOUND` / `INVALID_PUBLISHED_AT`
- **Migration Runner Resilience:**
  - Third-party inline image `403`/`404`/timeout degrades gracefully (logged warning, post still migrates).
  - Re-running migration reuses existing records (by email/slug/manifest) instead of failing on `409` conflicts.
- **Rollback Resilience:**
  - Deletes **only** `action === "created"` entries from the manifest in strict reverse dependency order: `contents` → `terms` → `media` → `users` (avoiding `409 MEDIA_IN_USE` because `DELETE /api/admin/contents/:id` cascades `content_media`).
  - Treats `404` on `DELETE` as idempotent success so interrupted rollbacks can be re-run cleanly.
  - Explicitly refuses to delete the currently authenticated admin user.

---

### Testing Strategy

- **TDD & Unit/Integration Tests (Builder per slice):**
  - **Slice 1 (Users API & RBAC):** Unit + HTTP integration tests covering admin CRUD, email normalization, `409 DUPLICATE_EMAIL`, `403` for `editor`/`author`, `400 CANNOT_DELETE_SELF`, `400 CANNOT_DEMOTE_SELF`, `409 LAST_ADMIN_REQUIRED`, session revocation on password/role change, and `passwordHash` omission.
  - **Slice 2 (Remote Media `imageURL` + SSRF):** Unit tests for `remote-media.ulti.ts` covering blocked IPs (`127.0.0.1`, `::1`, `10.x`, `172.16.x`, `192.168.x`, `169.254.169.254`, `::ffff:127.0.0.1`, `fc00::1`), disallowed protocols, credentials in URL, redirect-to-private-IP rejection, >3 redirects rejection, >10 MB cap, timeout, and magic-byte sniffing; integration tests on `POST /api/admin/media` for both JSON `imageURL` and regression on multipart `file`.
  - **Slice 3 (Content `authorId`/`publishedAt` + Cover Media Fix):** Integration tests for `POST`/`PATCH /api/admin/contents` with explicit `authorId` (admin/editor allowed, author 403, invalid/missing UUID 400) and backdated `publishedAt` (preserved vs. auto-`now()` fallback, invalid date 400); unit/integration test verifying `hydrateContents()` in `public-queries.ts` outputs `/uploads/...` for `coverMedia.url`.
  - **Slice 4 (Admin UI Users Page):** Component/router tests or build verification ensuring `/users` route, admin-only nav visibility, and Users CRUD flows compile cleanly (`pnpm build && pnpm test && pnpm lint`).
  - **Slice 5 (Migration & Rollback Runner + GitHub Sync):** Unit tests with mocked WordPress + Newsdify HTTP servers covering author/term/media/content migration, inline `<img>` rewriting, `<iframe>` fallback link conversion, status mapping, graceful third-party image failure, manifest generation, reverse-order rollback (including `404` idempotency and preserving `reused` records), and GitHub sub-issue batch partitioning (≤100 children per batch).
- **Staged Live/Staging Smoke Test (Slice 6):**
  - Execute `--url <single-relak-url>` against target staging/live server, verify post/media/date/author/cover image, then execute `--rollback-url` and verify zero residual records/files before running full migration.
- **Full CI Gate:** `pnpm build && pnpm test && pnpm lint` must pass on the integrated `spec/SPEC-007` branch before merge to `master`.

---

### Architecture Notes

- **Canonical Repo Architecture Docs:**
  - `AGENTS.md` — package boundaries (`core`, `cli`, `sdk`), repo/controller/service/ulti conventions, hooks, secret handling.
  - `.agents/rules/architecture.md` — non-negotiable architectural guardrails.
  - `docs/architecture/index.md` — overall platform architecture and plugin trust model.
  - `docs/architecture/data-architecture.md` — PostgreSQL tables, FK constraints (`ON DELETE RESTRICT` on `content_media.mediaId`, `ON DELETE CASCADE` on `content_media.contentId` & `content_terms.contentId`).
- **Existing Defect Addressed:** `packages/core/src/theme/public-queries.ts` (`hydrateContents`, line 95) currently constructs `coverMedia.url` as `/${m.path}` instead of `/uploads/${m.path}`. Fixing this in Slice 3 ensures migrated cover images render on the public site.
- **No New ADR Needed:** All changes follow existing repository, controller, RBAC, and Vue 3 SPA patterns established in `SPEC-001`–`SPEC-006`.
- **Vault Note:** Central Obsidian vault documentation path (`ANT_TEAM_DOCS_PROJECT_PATH`) is not yet initialized for this repo (per `AGENTS.md`); `docs/specs/SPEC-007-wordpress-rest-migration.md` is the canonical in-repo spec.

---

### Acceptance Criteria

- **AC-1 (Users API & RBAC):** `GET/POST/PATCH/DELETE /api/admin/users` work for `admin` with `UserRepository` extending `BaseRepository<UserDto>`; `passwordHash` is never returned; `editor` and `author` receive `403`. *(Traceable to Slice 1 — `#70`)*
- **AC-2 (User Safety Guards):** Self-delete (`400`), self-demotion (`400`), last-admin deletion/demotion (`409 LAST_ADMIN_REQUIRED`), duplicate email (`409 DUPLICATE_EMAIL`), and session revocation on password/role change are enforced and tested. *(Traceable to Slice 1 — `#70`)*
- **AC-3 (Remote Media Import):** `POST /api/admin/media` accepts `imageURL` (JSON or multipart field), downloads and validates the image (≤10 MB, magic bytes), stores it via `MediaRepository.uploadMedia()`, and preserves existing multipart `file` upload behavior. *(Traceable to Slice 2 — `#71`)*
- **AC-4 (SSRF Protection):** `remote-media.ulti.ts` blocks non-HTTP(S) schemes, URL credentials, private/loopback/link-local/metadata/CGNAT/ULA/IPv4-mapped-IPv6 IPs on initial request and every manual redirect hop (max 3), pins resolved IPs, and enforces a 15s timeout + 10 MB streaming cap. *(Traceable to Slice 2 — `#71`)*
- **AC-5 (Content `authorId` & `publishedAt`):** `POST/PATCH /api/admin/contents` accept `authorId` (admin/editor only, validated UUID & existing user; `author` gets `403`) and ISO-8601 `publishedAt` (preserved when supplied; auto-`now()` fallback when omitted on publish); `ContentEditorView.vue` displays and edits `authorId` and `publishedAt`. *(Traceable to Slice 3 — `#72` & Slice 4b — `#76`)*
- **AC-6 (Public Cover Media Fix):** `hydrateContents()` in `packages/core/src/theme/public-queries.ts` outputs `/uploads/...` URLs for `coverMedia.url`, verified by tests. *(Traceable to Slice 3 — `#72`)*
- **AC-7 (Admin Users UI):** Admin SPA includes `views/UsersView.vue` at `/users` with admin-only navigation and full create/list/edit/delete UI supporting `admin`, `editor`, and `author` roles. *(Traceable to Slice 4 — `#73`)*
- **AC-8 (REST Migration Runner):** Migration runner reads `relak.la` via WP REST API using `.migration.env` (zero secret leakage) and writes exclusively via Newsdify Admin REST API in order: inventory → authors (`editor` role + random password) → hierarchical categories & tags → featured & inline media (`imageURL`) → posts (`article`) & pages (`page`) with rewritten `/uploads/...` inline images, preserved slugs, `authorId`, `publishedAt`, and status mapping (`publish` → `published`, non-publish → `draft`); documented in the Migration & Rollback Runbook. *(Traceable to Slice 5a — `#74`, Slice 5b — `#77`, Slice 5c — `#78`, Slice 7 — `#81`)*
- **AC-9 (Graceful Degradation & Idempotency):** Unreachable third-party inline images log warnings without aborting posts; `<iframe>` embeds degrade to safe fallback links; re-running migration reuses existing records without duplicates. *(Traceable to Slice 5b — `#77` & Slice 5c — `#78`)*
- **AC-10 (Manifest & Reverse-Order Rollback):** Runner writes append-only `migration-state/<run-id>.jsonl` (gitignored alongside `.migration.env`); `--rollback <manifest>` and `--rollback-url <url>` delete only `action === "created"` records in reverse order (`contents` → `terms` → `media` → `users`), treating `404` as idempotent success and never deleting the active admin user. *(Traceable to Slice 5a — `#74`, Slice 5b — `#77`, Slice 5c — `#78`, Slice 7 — `#81`)*
- **AC-11 (GitHub Sub-Issue Hierarchy Sync):** Throttled, idempotent script generates and syncs the 10 batch parent issues (≤100 children each) and 862 URL sub-issues under the Main Migration Issue (`#75`), keeping the 862 sub-issues off Project #14. *(Traceable to Slice 5d — `#79`, Slice 6b — `#75`, Slice 7 — `#81`)*
- **AC-12 (Staged Smoke Test & Rollback Verification):** Single-URL migration + `--rollback-url` test on target staging/live server completes cleanly with zero residual records/files before full migration begins. *(Traceable to Slice 6a — `#80` & Slice 7 — `#81`)*
- **AC-13 (Full `relak.la` Migration Verification):** All 862 posts/pages, 14 authors, 643 categories, and 2,373 tags are migrated and accounted for across the 862 URL sub-issues; published posts render with correct dates, authors, cover images, and self-hosted inline images; non-published items return HTTP 404 to public visitors. *(Traceable to Slice 6a — `#80` & Slice 6b — `#75`)*
- **AC-14 (CI & Code Quality Gate):** `pnpm build && pnpm test && pnpm lint` pass with zero errors across all slices and on the integrated `spec/SPEC-007` branch. *(Traceable to `#70`–`#74`, `#76`–`#79`, `#81`)*

---

### Rollout and Rollback Plan

1. **Phase 1 — Platform APIs & UI (`#70`, `#71`, `#72`, `#73`, `#76`):**
   - Merge Slices 1–3 (`#70`, `#71`, `#72`, parallel-safe) and Admin UI Slices 4 & 4b (`#73`, `#76`) into `spec/SPEC-007`, verify `pnpm build && pnpm test && pnpm lint`, and deploy updated Newsdify build to target staging/live server.
2. **Phase 2 — Modular Migration Runner, Sub-Issue Sync & Runbook (`#74`, `#77`, `#78`, `#79`, `#81`):**
   - Merge Slice 5a (`#74`), Slice 5b (`#77`), Slice 5c (`#78`), Slice 5d (`#79`), and Slice 7 (`#81` Runbook) into `spec/SPEC-007`.
3. **Phase 3 — Staged Single-URL Smoke Test, Rollback Gate & Authors/Taxonomies Seeding (`#80`):**
   - Run `--inventory` and execute migration on 1 representative `relak.la` post (with cover image, inline images, author, categories/tags).
   - Verify on target server: `/article/<slug>` renders cover image (`/uploads/...`), inline images, original `publishedAt`, and author.
   - Run `--rollback-url <url>` and verify all created content, media (DB + disk), terms, and test user records are removed cleanly while pre-existing data and the admin account remain untouched.
   - Seed all 14 authors, 643 hierarchical categories, and 2,373 tags via REST and verify counts.
4. **Phase 4 — Full `relak.la` Posts & Pages Migration & Verification (`#75`):**
   - Run `#79` throttled GitHub sub-issue sync to create the 10 batch parent issues and 862 URL sub-issues under `#75` (kept off Project #14).
   - Execute `#78` across all 862 posts/pages against target server, closing verified URL sub-issues as batches complete.
   - Verify spot-checked published posts/pages, draft 404 privacy, Admin UI views (`#73`, `#76`), and zero `relak.la` hotlinks in migrated HTML.
5. **Emergency Rollback:**
   - At any point during or after Phase 4, run `--rollback migration-state/<run-id>.jsonl` to remove all records created by that run in reverse dependency order (`contents` → `terms` → `media` → `users`).

---

### Open Decisions

None blocking planning or execution. Non-blocking operational details to confirm at Slice 6 execution time:
- **Target Newsdify Server URL (Owner: Founder, Non-Blocking):** Confirm the exact staging/live Newsdify base URL and admin credentials in `.migration.env` immediately prior to Slice 6 smoke test.
- **Third-Party Broken Inline Images Policy (Owner: Founder, Non-Blocking):** Review the post-migration warning list of any unreachable third-party inline images (if any) and decide whether to manually replace or leave as-is after Slice 6 completes.
