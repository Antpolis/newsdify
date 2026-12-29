# SPEC-006: Phase 1 Public Publication & Admin Readiness (`relak.la` Reference)

- **Spec ID:** `SPEC-006`
- **Status:** Ready for Implementation
- **Reference Site:** `https://relak.la`
- **Repository:** `Antpolis/newsdify`
- **Target Branch:** `spec/SPEC-006`

---

## 1. Business Sections (Strategist)

### Problem Statement
Newsdify has core database schemas, Admin APIs, an Admin SPA, and a Vue SSR theme pipeline, but a founder cannot yet run a real Phase 1 publication comparable to `https://relak.la`. Specifically: Admin login is unreachable due to a routing omission, public SSR queries crash on mismatched Drizzle column names, `newsdify dev` skips SSR, public pages lack cover images/terms/authors, the Home page cannot be configured from Admin, and rich HTML content is sanitized with a bypassable regex.

### Business Value
Unblocks the first real production deployment of a Newsdify-powered publication: an administrator can log in, create and manage a designated Home page, Categories/Tags, and Articles with cover images, and unauthenticated public visitors can browse the Home page, Term archive pages, Individual Article pages, and Search with proper SEO metadata and XSS protection.

### Success Metrics
- **100% of core Phase 1 public routes** (`/`, `/category/:slug`, `/tag/:slug`, `/article/:slug`, `/search`) return HTTP 200 HTML for unauthenticated visitors with zero console/server errors.
- **100% of Admin Phase 1 workflows** (login, create/edit category & tag, upload cover media, create/publish article, designate a static `page` as Home) succeed end-to-end.
- **0 known XSS bypasses** in rich-text HTML sanitization (`NRichContent`).
- **All 8 execution issues** ship with automated unit/integration tests passing under `pnpm test`.

### Goals
1. Make Admin authentication (`/api/auth/*`) and public SSR (`newsdify dev` and `newsdify start`) work reliably out of the box.
2. Hydrate full public content data (cover media, categories/tags, author) and filter article feeds strictly to `type = "article"`.
3. Allow designating a static `page` (`type="page"`) as the site's Home page from Admin.
4. Harden rich-text HTML sanitization with a parser-based sanitizer.
5. Bring the default theme (`site/themes/default`) to Phase 1 parity: clean archive/tag template, author & tags display, cover `alt` fix, no placeholder `GTM-XXXXXXX` scripts.
6. Add essential Phase 1 SEO (`<link rel="canonical">`, JSON-LD) and public search (`/search` using `contents.searchVector`).
7. Remove duplicate legacy SSR code (`renderThemePage`, `matchPublicRoute`) to keep the codebase lean.

### Non-Goals
- Multi-site / multi-tenant hosting or userspace sandbox isolation (deferred per `AGENTS.md`).
- Comments, user registration for public readers, newsletters, or paywalls.
- Custom drag-and-drop page builder (Phase 1 uses a designated `type="page"` in Admin).
- Visual theme redesign beyond clean, functional Phase 1 templates in `site/themes/default`.

### Stakeholders
- **Founder / Publisher:** Primary admin user and final approver.
- **Public Readers:** Unauthenticated visitors reading Home, Term, and Article pages.
- **Engineering (Tech-Lead, Builder, Reviewer):** Implementers and verifiers of `SPEC-006`.

### Constraints
- Must obey all architectural guardrails in `AGENTS.md` and `.agents/rules/architecture.md` (package boundary `core`/`cli`/`sdk`, Drizzle ORM on PostgreSQL, Vue 3 SSR with `N`-prefixed SDK components, zero client JS required for public SSR).
- Every issue must be independently testable and parallel-safe where file boundaries allow.

---

## 2. Technical Sections (Tech-Lead)

### Functional Requirements
1. **FR-1 (Auth Routing):** `/api/auth/*` must be routed to Ts.ED `AuthController` so `/api/auth/login`, `/api/auth/logout`, and `/api/auth/me` work in the running server.
2. **FR-2 (Dev & Prod SSR Boot):** `runtime.ts` must execute the 5-stage public SSR pipeline when either `loadedTheme` OR `options.devThemeLoader` is active. `site/themes/default` must build cleanly via `newsdify theme build`.
3. **FR-3 (Public Queries & Hydration):** Public SSR queries must use valid Drizzle camelCase schema properties, filter article feeds by `type = "article"` and `status = "published"`, and hydrate cover media (`media`), linked terms (`content_terms` + `terms`), and author (`users`).
4. **FR-4 (Designated Home Page):** Admin must provide a Site Settings endpoint and UI to select a published `type="page"` as the Home page (stored in `settings` via `SettingsRepository`, e.g. `site.homePageId`). When set, `GET /` resolves and passes that page alongside recent published articles; when unset, `GET /` falls back to the recent articles feed.
5. **FR-5 (Parser-Based HTML Sanitization):** `sanitizeHtml()` in `packages/core/src/admin/content-format.ts` must use a real HTML parser/sanitizer (`sanitize-html`) blocking `<script>`, event handlers, `javascript:`/`data:` URIs, and entity-encoded XSS vectors.
6. **FR-6 (Default Theme Parity):** `site/themes/default` must remove placeholder `GTM-XXXXXXX` scripts from `Layout.vue` and `theme.ts`, add `archive.vue` (or `tag.vue`) for `/tag/:slug`, fix `coverMedia.alt` in `article.vue`, and display author and tags on `article.vue`.
7. **FR-7 (SEO & Public Search):** `buildHtmlShell()` must emit `<link rel="canonical">` and JSON-LD structured data (`WebSite` / `Article` / `CollectionPage`). A public `/search?q=...` route must query published articles via PostgreSQL `contents.searchVector` and render results through SSR.
8. **FR-8 (Legacy SSR Cleanup):** Remove legacy `renderThemePage` (`packages/core/src/theme/ssr.ts`) and `matchPublicRoute` (`packages/core/src/theme/hierarchy.ts`) and migrate any remaining tests to `resolveTemplate` and `UrlPatternRegistry`.

### Technical Requirements
- Public SSR responses must remain pure HTML + CSS (no required client JS bundle).
- Unauthenticated visitors must receive HTTP 404 for unpublished/draft content (`private-route-guard.middleware.ts`), never leaking draft titles or bodies.
- Public queries must avoid N+1 database queries when hydrating cover media and terms for article lists (batch-load by content IDs).

### Data Model Changes
- No new tables or SQL migrations required.
- Uses existing `settings` table (`SettingsRepository`) to store `site.homePageId` (and optional `site.name` / `site.description`).
- Uses existing `contents.searchVector` GIN index for `/search`.

### API Changes
- `GET /api/admin/settings` — returns site settings (including `homePageId`, `siteName`, `siteDescription`). Requires admin/editor auth.
- `PATCH /api/admin/settings` — updates site settings (`homePageId` must reference an existing `type="page"` or be `null`). Requires CSRF + admin/editor auth.
- `GET /api/auth/*` — existing endpoints now properly routed through `runtime.ts`.
- `GET /search?q=...` — public SSR search route.

### Security Considerations
- **XSS Prevention:** Replace regex `sanitizeHtml` with `sanitize-html` with a strict allowlist of tags/attributes/URL schemes.
- **Draft Isolation:** Unauthenticated requests to draft/archived articles or a draft designated Home page must not leak private content.
- **CSRF & RBAC:** `PATCH /api/admin/settings` must enforce `verifyCsrfRequest` and `admin`/`editor` role check.

### Integration Points
- PostgreSQL via Drizzle ORM (`NEWSDIFY_DB`).
- Vite SSR dev loader (`packages/cli/src/theme-dev.ts`) for `newsdify dev`.
- `sanitize-html` npm package added to `packages/core`.

### Observability Requirements
- Log SSR render failures and missing theme warnings as structured JSON (existing `log("error" | "warn", ...)` in `runtime.ts`).
- Emit `theme.rendered` event on all public SSR renders including `/search`.

### Error Handling
- Unknown `/api/auth/*` routes return JSON 404 (not HTML).
- Invalid `homePageId` in `PATCH /api/admin/settings` returns HTTP 400 with a clear error message.
- If a designated `homePageId` is later deleted or unpublished, `GET /` degrades gracefully to the default recent-articles feed (never 500).
- Empty or missing `q` on `/search` renders an empty search state (HTTP 200), never 500.

### Testing Strategy
- **TDD per issue:** Every issue must add focused automated tests (unit and/or integration) covering happy paths, edge cases, and regression cases.
- **Final Integration Gate (Issue #8):** End-to-end test covering Admin login → create term & media → create & publish article + static Home page → unauthenticated public SSR requests for `/`, `/category/:slug`, `/tag/:slug`, `/article/:slug`, `/search`, plus draft 404 verification.
- **CI:** `pnpm build && pnpm test && pnpm lint` must pass on the integrated `spec/SPEC-006` branch.

### Architecture Notes
- Follow [docs/architecture/index.md](../architecture/index.md), [docs/architecture/data-architecture.md](../architecture/data-architecture.md), and [ADR-003](../adr/ADR-003-controlled-routing-and-vue-themes.md).
- Keep public query logic in a dedicated module (`packages/core/src/theme/public-queries.ts`) rather than bloating `runtime.ts`.

### Acceptance Criteria
- [ ] **AC-1:** `/api/auth/login`, `/api/auth/me`, and `/api/auth/logout` are reachable through `createWebsiteRuntime()` and verified by tests.
- [ ] **AC-2:** `newsdify dev` (via `devThemeLoader`) and `newsdify start` (via built `site/themes/default/dist`) both render public SSR HTML.
- [ ] **AC-3:** Public `/`, `/category/:slug`, `/tag/:slug`, and `/article/:slug` execute valid Drizzle queries, hydrate cover media, terms, and author, and only list `type = "article"` in feeds.
- [ ] **AC-4:** Admin can designate a `type="page"` as Home via Settings API + UI, and `GET /` renders it for unauthenticated visitors (degrading gracefully if unpublished/deleted).
- [ ] **AC-5:** `sanitizeHtml` uses a parser-based sanitizer and blocks common XSS bypass payloads in unit tests.
- [ ] **AC-6:** Default theme has no `GTM-XXXXXXX` scripts, renders `/tag/:slug` with an archive template, fixes `coverMedia.alt`, and displays author & tags on articles.
- [ ] **AC-7:** Public HTML includes `<link rel="canonical">` and JSON-LD, and `/search?q=...` returns matching published articles.
- [ ] **AC-8:** Legacy `renderThemePage` and `matchPublicRoute` are removed with all tests green.
- [ ] **AC-9:** End-to-end integration test verifies the full unauthenticated Phase 1 flow.

### Rollout and Rollback Plan
- **Rollout:** Merge individual `issue/<id>` PRs into `spec/SPEC-006`, run full `pnpm build && pnpm test && pnpm lint`, then merge `spec/SPEC-006` into `master`.
- **Rollback:** No DB schema migrations are introduced; rolling back is a clean git revert of `spec/SPEC-006`.

### Open Decisions
- None (founder confirmed static Page designation for Home, full 11-gap scope, and `docs/specs/SPEC-006-*.md` location).
