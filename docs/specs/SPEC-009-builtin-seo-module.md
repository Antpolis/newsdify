---
id: SPEC-009
title: Built-in SEO Module
status: Approved (Business & Technical Sections Complete)
owner: strategist (Business Sections) / tech-lead (Technical Sections)
repo: Antpolis/newsdify
milestone: "https://github.com/Antpolis/newsdify/milestone/9"
prerequisite: SPEC-008 ("https://github.com/Antpolis/newsdify/milestone/8")
created: 2026-12-30
updated: 2026-12-30
sources_of_truth:
  - docs/specs/SPEC-008-core-module-architecture.md
  - docs/architecture/index.md
  - docs/architecture/data-architecture.md
  - docs/adr/ADR-003-controlled-routing-and-vue-themes.md
  - AGENTS.md
---

# SPEC-009: Built-in SEO Module

## 1. Business Sections (Strategist)

### Problem Statement
In traditional CMS platforms like WordPress, search engine optimization is not built into the platform — every site owner must install, configure, and maintain a heavyweight third-party plugin (such as Yoast SEO) just to control page titles, meta descriptions, social sharing previews, search indexing rules, XML sitemaps, structured data, and URL redirects.

Newsdify's core SSR layer (`resolve-context.middleware.ts` and `ssr.ts`) currently emits only baseline `<title>`, `<meta name="description">`, `<link rel="canonical">`, basic OpenGraph tags, and minimal JSON-LD (`WebSite`, `Article`, `CollectionPage`). It lacks per-content and per-term SEO controls in Admin, global title/metadata templates, `noindex`/`nofollow` robots directives, OpenGraph/Twitter Card overrides, live SERP previews, basic on-page SEO checks, dynamic `/sitemap.xml` and `/robots.txt` endpoints, richer structured data (`Organization`/`Person`, `BreadcrumbList`), and an Admin UI for managing URL redirects over the existing `redirects` table.

Now that `SPEC-008: Core Module Architecture` establishes the first-party core module contract, building SEO as Newsdify's first built-in core module (`packages/core/src/modules/seo/` and `packages/core/src/ui/modules/seo/`) delivers immediate, zero-install search readiness for every Newsdify site without bloating core runtime files or requiring third-party plugins.

### Business Value
- **Out-of-the-box publishing SEO:** New sites initialized with the starter `site/newsdify.config.json` (`modules.seo.enabled: true`) immediately gain Yoast-inspired SEO controls, sitemaps, robots management, rich structured data, and redirect management with zero plugin installation.
- **Editorial empowerment without developer bottlenecks:** Editors and site administrators can customize titles, meta descriptions, social sharing cards, canonical URLs, indexing directives, and redirects directly in the Admin SPA — complete with SERP preview and basic on-page checks — without editing theme code or static files.
- **Zero-migration, low-risk rollout:** By reusing Newsdify's existing `content_metadata`, `term_metadata`, `settings`, and `redirects` PostgreSQL tables, v1 delivers high publishing value with zero breaking database migrations.
- **Clean modular opt-out and developer escape hatches:** Sites that do not need built-in SEO can disable the module via `newsdify.config.json` or Admin Settings (defaulting to `false` when unset), and developers can override dynamic `/robots.txt` or `/sitemap.xml` at any time by placing static files in `site/public/*`.
- **First real-world validation of `SPEC-008`:** Shipping SEO as the flagship core module proves the `SPEC-008` module lifecycle, SSR filter hooks, root public routes, Admin API routing, and Admin UI slots end-to-end before building Multi-Lang (`SPEC-010`).

### Success Metrics
Delivery of `SPEC-009` is successful when all of the following are verifiably true at spec completion:

1. **Full v1 Yoast-inspired feature coverage:** Administrators and editors can configure global SEO defaults, edit per-content and per-term SEO metadata (including social overrides, canonical URLs, `noindex`/`nofollow`, SERP preview, and basic focus-keyword/length checks), and create/update/delete redirects in Admin UI.
2. **Accurate SSR & crawler output:** Public pages render module-driven `<title>`, meta description, canonical URL, `robots` meta directives, OpenGraph/Twitter tags, and enhanced JSON-LD (`WebSite`, `Organization`/`Person`, `Article`, `BreadcrumbList`, `CollectionPage`), while `/sitemap.xml` and `/robots.txt` dynamically reflect published, indexable content and respect `site/public/*` static file precedence.
3. **Clean module activation and deactivation:** When `seo` is enabled (via starter `newsdify.config.json` or Admin Settings), all SEO Admin UI panels, Admin APIs, SSR overrides, and `/sitemap.xml` & `/robots.txt` routes are active; when disabled, they cleanly disengage without errors and public SSR falls back to core baseline metadata.
4. **Zero breaking database migrations:** All v1 SEO data persists strictly in existing `content_metadata`, `term_metadata`, `settings`, and `redirects` tables with zero schema regressions.
5. **Quality & architecture gates pass:** `pnpm lint`, `pnpm build`, and `pnpm test` pass with end-to-end test coverage across SEO settings, per-entity overrides, SSR tags/JSON-LD, sitemap/robots generation, static-file precedence, and redirects CRUD.

### Goals
1. **Build the SEO Core Module on `SPEC-008`:** Implement backend logic in `packages/core/src/modules/seo/` and Admin UI components in `packages/core/src/ui/modules/seo/`, following `SPEC-008` activation rules (default `false` when unset, enabled in starter `site/newsdify.config.json` via `modules.seo.enabled: true`, toggleable in Admin Settings when `undefined`/`null` in config).
2. **Provide Global SEO Settings:** Enable administrators to configure site-wide title templates and title separator, default OpenGraph/social sharing image, default `robots` directives, and site-level `Organization` or `Person` structured data identity.
3. **Provide Per-Content and Per-Term SEO Panels in Admin:** Add SEO editing panels to Content and Term editors supporting custom SEO title, meta description, canonical URL, `noindex`/`nofollow` directives, OpenGraph and Twitter Card title/description/image overrides, a live SERP snippet preview, and basic focus-keyword and title/description length checks.
4. **Serve Dynamic `/sitemap.xml` and `/robots.txt`:** Generate valid XML sitemaps (excluding drafts, private, and `noindex` items) and configurable `/robots.txt` via `SPEC-008` root public routes, while honoring `site/public/*` static file precedence.
5. **Emit Enhanced JSON-LD Structured Data:** Extend SSR JSON-LD output via `SPEC-008` hooks to emit valid `WebSite`, `Organization`/`Person`, `Article`, `BreadcrumbList`, and `CollectionPage` schemas grounded in site settings and resolved content/term context.
6. **Provide Redirects Management UI:** Expose an Admin UI and module Admin API for creating, editing, listing, and deleting URL redirects backed by Newsdify's existing `redirects` table.
7. **Reuse Existing Database Tables:** Store all v1 SEO configuration and metadata in `settings`, `content_metadata`, `term_metadata`, and `redirects` with zero breaking DB migrations.

### Non-Goals
- **Multi-language NLP readability scoring:** Flesch reading ease, passive voice, sentence-length NLP analyzers, and language-specific linguistic scoring are out of scope for v1.
- **External search-engine OAuth / push integrations:** Google Search Console, Bing Webmaster Tools, and IndexNow API/OAuth integrations are out of scope for v1.
- **Paid Yoast-style vertical add-ons:** Local SEO, News SEO, Video SEO, and e-commerce/WooCommerce SEO schemas are out of scope for v1.
- **Automated AI metadata generation:** LLM-generated titles, descriptions, or keyword suggestions are out of scope for v1.
- **Multi-language `hreflang` and localized sitemaps:** Cross-locale `hreflang` alternates and locale-partitioned sitemaps belong to the upcoming Built-in Multi-Lang Module spec (`SPEC-010`), which will integrate with `SPEC-009` once Multi-Lang exists.
- **Breaking database schema changes:** Introducing new SEO-specific database tables or altering existing core tables is out of scope for v1.

### Stakeholders
| Stakeholder | Role / Authority | Primary Need from SPEC-009 |
| --- | --- | --- |
| **Founder / Product Owner** | Final approver & product strategist | Practical, Yoast-inspired built-in SEO that makes Newsdify search-ready out of the box without plugin bloat or premature complexity. |
| **Content Editors & Marketers** | Daily Admin UI users | Intuitive per-content/term SEO panel with SERP preview, social card controls, basic focus-keyword/length feedback, and self-service redirect management. |
| **Site Administrators** | Manage site-wide configuration | Central Global SEO settings for title templates, default OG image, robots defaults, and Organization/Person identity, plus clear enable/disable control. |
| **Site Developers / DevOps** | Configure & deploy Newsdify sites | Predictable `newsdify.config.json` activation control, clean `site/public/*` override precedence for `/robots.txt` and `/sitemap.xml`, and clean SSR output without theme lock-in. |
| **Engineering (Tech-Lead, Builder, Reviewer)** | Spec authors, implementers, and verifiers | Clear v1 boundary, zero-migration storage contract, and full alignment with `SPEC-008` extension points. |

### Constraints
- **Prerequisite Dependency (`SPEC-008`):** `SPEC-009` strictly builds on `SPEC-008: Core Module Architecture` (`CoreModuleDefinition`, `ModuleManager`, `modulePublicRouter`, `moduleAdminRouter`, SSR filter hooks, and Admin UI module slots) and must not bypass or duplicate its registration/activation contract.
- **Activation Precedence (`SPEC-008` & Founder Decision):** The `seo` module must default to `false` when unconfigured (no per-module `defaultEnabled`), be enabled in starter `site/newsdify.config.json` (`modules.seo.enabled: true`), and remain Admin-toggleable when `modules.seo.enabled` is `undefined` or `null`.
- **Module & UI Directory Boundaries (`AGENTS.md` & `SPEC-008`):** Backend code must live in `packages/core/src/modules/seo/` (never importing `@newsdify/sdk` or `@newsdify/cli`), and Admin UI code must live in `packages/core/src/ui/modules/seo/`.
- **Static File Precedence (`SPEC-008`):** Any static `site/public/sitemap.xml` or `site/public/robots.txt` must take precedence over the SEO module's dynamic root routes.
- **Zero Breaking DB Migrations (`AGENTS.md` & Founder Decision):** v1 must reuse existing PostgreSQL tables (`content_metadata`, `term_metadata`, `settings`, `redirects`) via Drizzle ORM repositories (no SQL `ENUM`s or `DEFAULT`s, no schema-breaking migrations).
- **Theme-Agnostic SSR Output (`ADR-003`):** All SEO tags, social meta tags, robots directives, and JSON-LD must be emitted through core SSR hooks so they work automatically across all Vue themes without requiring per-theme boilerplate.
- **Solo-Founder / Lean MVP Scope:** Focus on high-leverage, reliable Yoast-inspired fundamentals; avoid heavy third-party NLP libraries or external SaaS dependencies.

---

## 2. Technical Sections (Tech-Lead)

### Functional Requirements

1. **FR-1 — First-Party SEO Module Registration & Activation (`SPEC-008`):**
   - Implement the Built-in SEO Module under `packages/core/src/modules/seo/` (`seoModule: CoreModuleDefinition`, `id: "seo"`) and register it in `BUILT_IN_MODULES` (`packages/core/src/modules/index.ts`).
   - Follow `SPEC-008` activation strictly: no `defaultEnabled` property on `seoModule`; defaults to `false` when unconfigured; enabled in starter `site/newsdify.config.json` (`modules.seo.enabled: true`); toggleable in Admin Settings when `undefined`/`null` in config; live-gated without server restart.
   - Implement module Admin UI under `packages/core/src/ui/modules/seo/` (`seoAdminUiModule: AdminUiModuleDefinition`) registered in `ADMIN_UI_MODULES` (`packages/core/src/ui/modules/index.ts`).
2. **FR-2 — Global SEO Settings:**
   - Administrators can configure and persist site-wide SEO defaults:
     - Title separator (e.g., `|`, `-`, `—`, `·`, default `|`).
     - Per-context title templates (`home`, `article`, `page`, `term`) supporting tokens `%%title%%`, `%%sep%%`, `%%sitename%%`, `%%tagline%%`, `%%page%%`.
     - Default OpenGraph/social image URL (`defaultOgImage`).
     - Default robots directives (`defaultRobots: { noindex: boolean, nofollow: boolean }`, both defaulting to `false`).
     - Configurable `robots.txt` directives (`robotsTxt?: string`) with sensible defaults disallowing `/admin/` and `/api/`.
     - Site-level structured data identity (`identity: { type: "Organization" | "Person", name: string, logoUrl?: string, url?: string }`).
3. **FR-3 — Per-Content & Per-Term SEO Controls:**
   - Content Editors (`ContentEditorView.vue`) and Term Editors (`TermsView.vue`) display a reusable SEO panel via `SPEC-008` `contentEditorPanels` and `termEditorPanels` slots when `seo` is enabled.
   - Supported per-entity fields: `title`, `description`, `canonicalUrl`, `robots: { noindex, nofollow }`, `ogTitle`, `ogDescription`, `ogImage`, `twitterCard` (`"summary" | "summary_large_image"`), `twitterTitle`, `twitterDescription`, `twitterImage`, and `focusKeyword`.
   - Live SERP snippet preview reflecting effective title (custom title or template fallback), canonical/slug URL, and truncated meta description.
   - Deterministic, non-NLP on-page SEO checks: title length (optimal 30–60 chars), meta description length (optimal 120–160 chars), and focus keyword presence in effective title, meta description, and slug (when `focusKeyword` is entered).
4. **FR-4 — Theme-Agnostic SSR Metadata, Social Cards & Enhanced JSON-LD:**
   - Via `SPEC-008` SSR filter hooks (`public.seo.meta`, `public.head.tags`, `public.json_ld`), public SSR renders:
     - Effective `<title>` (entity SEO title → global template → core fallback), `<meta name="description">`, and `<link rel="canonical">` (entity override or normalized absolute URL).
     - `<meta name="robots" content="...">` combining global defaults and per-entity overrides, plus automatic `noindex, follow` on search and 404 pages.
     - OpenGraph (`og:title`, `og:description`, `og:image`, `og:url`, `og:type`, `og:site_name`) and Twitter Card (`twitter:card`, `twitter:title`, `twitter:description`, `twitter:image`) meta tags.
     - Valid JSON-LD `@graph` containing `WebSite`, `Organization` or `Person`, `Article` (with `headline`, `description`, `datePublished`, `dateModified`, `image`, `publisher`, `mainEntityOfPage`), `CollectionPage`, and `BreadcrumbList`.
   - When `seo` is disabled, SSR cleanly reverts to core baseline metadata without errors.
5. **FR-5 — Dynamic `/sitemap.xml` and `/robots.txt`:**
   - `GET /sitemap.xml` dynamically lists the homepage, all published public content items, and all indexable taxonomy terms, excluding drafts, private items, and any entity with `robots.noindex === true`.
   - `GET /robots.txt` serves configured directives (or default rules) plus `Sitemap: <origin>/sitemap.xml`.
   - Static files in `site/public/sitemap.xml` and `site/public/robots.txt` always take precedence over dynamic SEO routes (`SPEC-008` mount order).
   - Both routes disengage cleanly (`next()`) when `seo` is disabled.
6. **FR-6 — Redirects Management UI & API:**
   - Administrators and editors can list, search, create, update, and delete URL redirects (`fromPath`, `toPath`, `statusCode`) via `/api/admin/modules/seo/redirects` and the Admin UI Redirects view (`/admin/modules/seo/redirects`), backed directly by the existing `redirects` table and executed by core `redirect.middleware.ts`.

### Technical Requirements

1. **TR-1 — Module Directory & Package Boundaries:**
   - Backend code resides strictly under `packages/core/src/modules/seo/`:
     - `index.ts` (`seoModule: CoreModuleDefinition`)
     - `types.ts` (`SeoGlobalSettings`, `SeoEntityMeta`, `SeoSitemapEntry`, `SeoAlternateLink`)
     - `validation.ts` (strict payload, URL, status code, and redirect graph validation)
     - `seo-storage.ts` (Drizzle-backed reads/writes for `settings`, `content_metadata`, `term_metadata` with `namespace: "seo"`)
     - `seo-redirects.ts` (Redirects CRUD Admin routes + cycle/open-redirect validation)
     - `seo-ssr.ts` (title templates, `public.seo.meta`, `public.head.tags`, `public.json_ld`)
     - `seo-crawler.ts` (`/sitemap.xml` and `/robots.txt` root public routes)
   - Admin UI code resides strictly under `packages/core/src/ui/modules/seo/`:
     - `index.ts` (`seoAdminUiModule: AdminUiModuleDefinition`)
     - `api.ts` (typed `/api/admin/modules/seo/*` client)
     - `seo-checks.ts` (pure, DOM-free SERP preview & deterministic check helpers)
     - `SeoSettingsView.vue`, `SeoRedirectsView.vue`, `SeoEntityPanel.vue`
   - Never import `@newsdify/sdk` or `@newsdify/cli` from `packages/core/`.
2. **TR-2 — Title Template Interpolation:**
   - Supported tokens: `%%title%%`, `%%sep%%`, `%%sitename%%`, `%%tagline%%`, `%%page%%` (e.g., `"Page 2"` when `pagination.page > 1`, empty string on page 1).
   - Collapse duplicate separators and trim leading/trailing separators/whitespace when optional tokens resolve empty.
3. **TR-3 — Repository & Validation Conventions (`AGENTS.md`):**
   - Extend `RedirectRepository` (`packages/core/src/repo/redirect.repo.ts`) with `list({ search?, page?, perPage? })` and `listAll()` so all `redirects` SQL stays inside `packages/core/src/repo/`.
   - Validate UUID route params (`:contentId`, `:termId`, `:id`) using `uuid` `validate()` directly (no custom `isValidUuid` wrapper).
   - Reuse `isSafeRedirectTarget` (`packages/core/src/theme/hierarchy.ts`) and `RESERVED_URL_PREFIXES` (`packages/core/src/theme/url-pattern-registry.ts`).
4. **TR-4 — Caching & Protocol Limits for Crawler Endpoints:**
   - `/sitemap.xml` emits Sitemaps 0.9 XML (`application/xml; charset=utf-8`), caps output at 50,000 URLs (protocol maximum), and sets `Cache-Control: public, max-age=300`.
   - `/robots.txt` emits `text/plain; charset=utf-8` with `Cache-Control: public, max-age=300`.
5. **TR-5 — Optional `SPEC-010` Multi-Lang Extension Hooks:**
   - Expose two non-breaking internal filter hooks when `seo` is active:
     - `seo.alternate_links`: `({ links, ctx }) => { links: SeoAlternateLink[], ctx }` — allows `SPEC-010` to append `<link rel="alternate" hreflang="...">` tags into `public.head.tags` without modifying SEO internals.
     - `seo.sitemap.entries`: `({ entries, origin }) => { entries: SeoSitemapEntry[], origin }` — allows `SPEC-010` to augment or localize sitemap URLs and `xhtml:link` alternates.
   - Both hooks are no-ops when Multi-Lang is absent or disabled.

### Data Model Changes

- **Zero new tables, columns, indexes, or schema migrations are required for `SPEC-009`.**
- All v1 SEO data reuses existing PostgreSQL tables via Drizzle ORM:
  1. **Global SEO Settings → `settings` table (`packages/core/src/db/schema/settings.ts`):**
     - `namespace`: `"seo"`
     - `data` (JSONB): `SeoGlobalSettings` object (`titleSeparator`, `titleTemplates`, `defaultOgImage`, `defaultRobots`, `robotsTxt`, `identity`).
  2. **Per-Content SEO Metadata → `content_metadata` table (`packages/core/src/db/schema/content_metadata.ts`):**
     - Primary key `(content_id, namespace)` with `namespace = "seo"`.
     - `data` (JSONB): `SeoEntityMeta` object. Cascades automatically on content deletion (`onDelete: "cascade"`).
  3. **Per-Term SEO Metadata → `term_metadata` table (`packages/core/src/db/schema/term_metadata.ts`):**
     - Primary key `(term_id, namespace)` with `namespace = "seo"`.
     - `data` (JSONB): `SeoEntityMeta` object. Cascades automatically on term deletion (`onDelete: "cascade"`).
  4. **URL Redirects → `redirects` table (`packages/core/src/db/schema/redirects.ts`):**
     - Existing columns `id`, `from_path` (unique), `to_path`, `status_code`, `created_at` accessed via `RedirectRepository`.

### API Changes

All Admin API routes are registered through `SPEC-008` `ctx.adminRoutes` under `/api/admin/modules/seo/*` (automatically enforcing `requireAdminAuth`, `verifyCsrfRequest` on mutating methods, and `404 Not Found` when the `seo` module is disabled):

1. **Global SEO Settings:**
   - `GET /api/admin/modules/seo/settings` — Auth: `admin` | `editor`. Returns `200 OK` with `{ settings: SeoGlobalSettings }` (merged with safe defaults when no row exists).
   - `PUT /api/admin/modules/seo/settings` — Auth: `admin` only + CSRF. Validates payload; returns `200 OK` with updated `{ settings }`, or `400 Bad Request` on invalid fields/URLs.
2. **Per-Content & Per-Term SEO Metadata:**
   - `GET /api/admin/modules/seo/content/:contentId` — Auth: `admin` | `editor`. Validates UUID (`400`) and content existence (`404`); returns `200 OK` with `{ seo: SeoEntityMeta }`.
   - `PUT /api/admin/modules/seo/content/:contentId` — Auth: `admin` | `editor` + CSRF. Validates UUID (`400`), content existence (`404`), and `SeoEntityMeta` (`400`); upserts `content_metadata` (`namespace: "seo"`).
   - `GET /api/admin/modules/seo/term/:termId` — Auth: `admin` | `editor`. Validates UUID (`400`) and term existence (`404`); returns `200 OK` with `{ seo: SeoEntityMeta }`.
   - `PUT /api/admin/modules/seo/term/:termId` — Auth: `admin` | `editor` + CSRF. Validates UUID (`400`), term existence (`404`), and `SeoEntityMeta` (`400`); upserts `term_metadata` (`namespace: "seo"`).
3. **Redirects Management:**
   - `GET /api/admin/modules/seo/redirects?q=&page=1&perPage=25` — Auth: `admin` | `editor`. Returns `200 OK` with `{ items: RedirectRecord[], pagination: { page, perPage, total, totalPages } }`.
   - `POST /api/admin/modules/seo/redirects` — Auth: `admin` | `editor` + CSRF. Body: `{ fromPath, toPath, statusCode }`. Returns `201 Created` with `{ redirect }`, `400 Bad Request` on validation/loop/open-redirect/reserved-prefix failure, or `409 Conflict` (`code: "REDIRECT_EXISTS"`) on duplicate `fromPath`.
   - `PUT /api/admin/modules/seo/redirects/:id` — Auth: `admin` | `editor` + CSRF. Returns `200 OK` with `{ redirect }`, `400`, `404`, or `409`.
   - `DELETE /api/admin/modules/seo/redirects/:id` — Auth: `admin` | `editor` + CSRF. Returns `200 OK` `{ deleted: true }` or `404 Not Found`.
4. **Public Root Routes (`ctx.publicRoutes`, overridden by `site/public/*`):**
   - `GET /sitemap.xml` — Public, `application/xml; charset=utf-8`.
   - `GET /robots.txt` — Public, `text/plain; charset=utf-8`.
5. **Breaking Changes:** None.

### Security Considerations

1. **RBAC & CSRF Enforcement:**
   - `PUT /api/admin/modules/seo/settings` is restricted strictly to `admin` (`403 Forbidden` for `editor` and `author`), since global robots/robots.txt/identity settings affect site-wide crawlability.
   - Per-entity SEO metadata and Redirects CRUD allow `admin` and `editor` (`403` for `author`).
   - All `POST`/`PUT`/`DELETE` routes enforce `verifyCsrfRequest` via `SPEC-008` `moduleAdminRouter`.
2. **XSS, HTML, XML & JSON-LD Injection Prevention:**
   - Every meta tag attribute (`robots`, `twitter:*`, `og:*`, `hreflang`) is escaped via `escapeHtml()`.
   - JSON-LD serialization escapes `<` as `\u003c` to prevent `</script>` breakout.
   - `/sitemap.xml` applies strict XML entity escaping (`&`, `<`, `>`, `"`, `'`) to all `<loc>` and `<lastmod>` values.
   - All URL inputs (`canonicalUrl`, `ogImage`, `twitterImage`, `defaultOgImage`, `identity.logoUrl`) reject dangerous schemes (`javascript:`, `data:`, `vbscript:`) and control characters.
   - `/robots.txt` strips CR/LF from generated `Sitemap:` origin lines to prevent header/directive injection.
3. **Redirect Loop, Reserved-Prefix & Open-Redirect Protection:**
   - `fromPath` must be a normalized relative path starting with `/` and must not match `RESERVED_URL_PREFIXES` (`/api`, `/admin`, `/health`, `/ready`, `/themes`, `/uploads`).
   - `toPath` is validated via `isSafeRedirectTarget` (allows relative `/` paths or explicit `http://`/`https://` URLs; blocks `javascript:`, `data:`, protocol-relative `//evil.com`, and control characters).
   - `statusCode` is restricted to `[301, 302, 307, 308]`.
   - Creating or updating a redirect rejects self-redirects (`fromPath === normalized(toPath)`) and walks existing relative redirect hops (bounded to 20 hops) to reject cycles (`A → B → A`) with `400 Bad Request` (`code: "REDIRECT_LOOP"`).
4. **Private & Draft Content Non-Leakage:**
   - `/sitemap.xml` strictly queries only `status = "published"` public content and never includes drafts, private content, or `noindex` items.

### Integration Points

1. **`SPEC-008` `CoreModuleContext` & `ModuleManager`:**
   - Registers Admin routes (`ctx.adminRoutes`), public root routes (`ctx.publicRoutes`), and SSR filter hooks (`ctx.filters`).
   - Failure behavior: If `seo` is disabled, `SPEC-008` live gating returns `404` on `/api/admin/modules/seo/*`, calls `next()` on `/sitemap.xml` and `/robots.txt`, and skips all SEO SSR filters so core baseline SSR renders normally.
2. **Public SSR Pipeline (`packages/core/src/theme/ssr.ts` & `resolve-context.middleware.ts`):**
   - Hooks into `public.seo.meta`, `public.head.tags`, and `public.json_ld` (and optionally `public.context.resolved` if needed to attach preloaded entity SEO metadata).
   - Failure behavior: If a DB read for SEO settings/metadata fails during SSR, log structured error via `ctx.logger.error` and return unmodified core baseline `seo` / `jsonLd` / `tags` so public pages never 500.
3. **Core Redirect Execution (`packages/core/src/theme/middleware/redirect.middleware.ts` & `RedirectRepository`):**
   - Redirects created via SEO Admin UI/API write directly to the `redirects` table and take effect immediately on public requests via `resolveContext` → `redirect.middleware.ts`.
4. **Admin Vue SPA (`packages/core/src/ui/modules/index.ts`):**
   - Registers navigation items, `/admin/modules/seo/settings`, `/admin/modules/seo/redirects`, `contentEditorPanels`, and `termEditorPanels`.
   - Failure behavior: API errors display inline banners inside the SEO view/panel without crashing the Content/Term editor.
5. **Optional `SPEC-010` Multi-Lang Integration Points:**
   - Exposes `seo.alternate_links` and `seo.sitemap.entries` filter hooks so `SPEC-010` can inject `hreflang` tags and localized sitemap entries cleanly once implemented.

### Observability Requirements

1. **Structured JSON Logging (via `ctx.logger`):**
   - `info`: Global SEO settings updated (`{ actorUserId }`), redirect created/updated/deleted (`{ redirectId, fromPath, toPath, statusCode, actorUserId }`).
   - `warn`: Rejected redirect loop, reserved-prefix, or open-redirect attempt (`{ fromPath, toPath, reason, actorUserId }`).
   - `error`: DB/storage read failure during SSR hook or `/sitemap.xml` / `/robots.txt` generation (`{ phase: "ssr" | "sitemap" | "robots", error }`).
2. **Runtime Error Tracking:**
   - Uncaught SEO hook/route exceptions are captured automatically in `SPEC-008` `runtime.moduleErrors` for diagnostics and test assertions.
3. **Metrics / Tracing:** Not applicable for MVP (structured JSON stdout logs are Newsdify's active telemetry surface).

### Error Handling

| Failure Mode | HTTP Status / Surface | Behavior & Recovery |
| --- | --- | --- |
| `seo` module disabled on Admin API | `404 Not Found` | Handled by `SPEC-008` `moduleAdminRouter` live gate. |
| `seo` module disabled on `/sitemap.xml` or `/robots.txt` | Fallthrough (`next()`) | Handled by `SPEC-008` `modulePublicRouter`; falls through to SSR/404. |
| Non-admin `PUT /api/admin/modules/seo/settings` | `403 Forbidden` | Standard JSON RBAC error; Admin UI renders settings read-only for `editor`. |
| Invalid UUID or payload | `400 Bad Request` | Return `{ error, details }` with field-level message. |
| Unknown content/term/redirect ID | `404 Not Found` | Return `{ error: "Not found" }`. |
| Duplicate redirect `fromPath` | `409 Conflict` | Return `{ error: "Redirect already exists for this source path", code: "REDIRECT_EXISTS" }`. |
| Redirect loop / self-redirect / open-redirect / reserved prefix | `400 Bad Request` | Return `{ error, code: "REDIRECT_LOOP" | "INVALID_REDIRECT_TARGET" | "RESERVED_PATH" }`. |
| DB error during SSR SEO filter | `200 OK` (degraded) | Log error, fall back to core baseline metadata so page still renders. |
| DB error during `/sitemap.xml` generation | `503 Service Unavailable` | Log error, return safe plain-text/JSON error without stack trace. |
| Unsaved new content/term in Admin Editor | Inline UI notice | SEO panel prompts editor to save the content/term first before saving SEO overrides. |

### Testing Strategy

All implementation follows Newsdify's TDD workflow:

1. **Unit Tests (`packages/core/test/`):**
   - Title template interpolation (all tokens, empty token collapsing, pagination page > 1).
   - Input validation (URL schemes, `robots` flags, `twitterCard` allowlist, redirect `statusCode`, reserved prefixes, open-redirect schemes, self-redirect & multi-hop cycle detection).
   - `seo-checks.ts` deterministic SERP preview, title/description length thresholds, and focus-keyword checks.
   - XML entity escaping and JSON-LD `@graph` builders (`WebSite`, `Organization`/`Person`, `Article`, `CollectionPage`, `BreadcrumbList`).
2. **Route & SSR Tests (`packages/core/test/`):**
   - Admin API CRUD, RBAC (`admin` vs `editor` vs `author`), CSRF, `400`/`404`/`409`, and disabled-module `404`.
   - SSR filter hook output across home, article, page, term, search, and 404 contexts, plus XSS escaping and disabled-module fallback.
   - `/sitemap.xml` and `/robots.txt` generation, draft/private/`noindex` exclusion, and `site/public/*` static precedence.
3. **End-to-End Integration Suite (`packages/core/test/seo-module.integration.test.ts`):**
   - Full `createWebsiteRuntime` verification covering starter `newsdify.config.json`, live toggle without restart, Admin APIs, SSR HTML, sitemap/robots + static overrides, live redirect execution, and zero `runtime.moduleErrors`.
4. **Repository Quality Gates:**
   - `pnpm lint`, `pnpm build` (including `vite.ui.config.ts` Admin SPA bundle), and `pnpm test` must all pass with zero regressions.

### Architecture Notes

- **Referenced Architecture & ADR Docs:**
  - `docs/specs/SPEC-008-core-module-architecture.md` — Core module contract, activation precedence, SSR hooks, root public & Admin routers, and Admin UI slots.
  - `docs/architecture/index.md` — 3-package boundary (`core`, `cli`, `sdk`) and module vs. external plugin separation.
  - `docs/architecture/data-architecture.md` — `settings`, `content_metadata`, `term_metadata`, and `redirects` schemas and Drizzle ORM conventions.
  - `docs/project-layout.md` — `packages/core/src/` layout and dependency rules.
  - `docs/adr/ADR-003-controlled-routing-and-vue-themes.md` — Controlled content routing and theme-agnostic Vue SSR.
  - `AGENTS.md` — Repository, service, DTO, UUID validation, and Admin UI conventions.
- **New Documentation Required (No New ADR Needed):**
  - `SPEC-009` follows `ADR-004` (Core Module Architecture from `SPEC-008`) without introducing new architectural patterns; create `docs/modules/seo.md` and update `docs/project-layout.md` & `docs/architecture/index.md` in `#107`.
- **Central Obsidian Vault Note:** `ANT_TEAM_DOCS_PROJECT_PATH` is not yet initialized per `AGENTS.md`; repository `docs/` remains the active source of truth.

### Acceptance Criteria

Every criterion below is directly traceable to GitHub execution issues in Milestone #9 (`SPEC-009: Built-in SEO Module`):

- **AC-1 (Core Module Registration & Boundaries):** `seoModule` (`id: "seo"`) lives in `packages/core/src/modules/seo/`, registers in static `BUILT_IN_MODULES` with no `defaultEnabled`, Admin UI lives in `packages/core/src/ui/modules/seo/`, and `pnpm lint` passes with zero boundary violations. *(Traced to: #99, #103, #104, #105)*
- **AC-2 (Global SEO Settings):** Administrators can view and save global SEO settings (title separator, title templates, default OG image, default robots, custom `robots.txt`, Organization/Person identity) persisted in `settings` (`namespace: "seo"`), with `admin`-only write RBAC and read-only view for `editor`. *(Traced to: #99, #103, #105)*
- **AC-3 (Per-Content & Per-Term SEO Panels):** Editors and administrators can edit per-content and per-term SEO metadata (title, description, canonical, `noindex`/`nofollow`, OG/Twitter overrides, focus keyword) in Content and Term editors with live SERP preview and basic length/focus-keyword checks, persisted in `content_metadata`/`term_metadata` (`namespace: "seo"`). *(Traced to: #99, #104, #105)*
- **AC-4 (SSR Metadata, Social Cards & Enhanced JSON-LD):** Public SSR emits module-driven `<title>`, meta description, canonical URL, `<meta name="robots">`, OpenGraph & Twitter Card tags, and valid JSON-LD `@graph` (`WebSite`, `Organization`/`Person`, `Article`, `CollectionPage`, `BreadcrumbList`) across all Vue themes without theme boilerplate. *(Traced to: #101, #105)*
- **AC-5 (Dynamic `/sitemap.xml` & `/robots.txt` + Static Precedence):** `/sitemap.xml` dynamically lists published indexable content and terms while excluding drafts, private items, and `noindex` entities; `/robots.txt` serves configured rules and `Sitemap:`; static `site/public/sitemap.xml` and `site/public/robots.txt` take precedence. *(Traced to: #102, #105)*
- **AC-6 (Redirects Management):** Administrators and editors can list, search, create, update, and delete URL redirects in Admin UI and API backed by the existing `redirects` table, with strict rejection of reserved prefixes, open redirects, self-redirects, multi-hop loops (`400`), and duplicate `fromPath` (`409`), and live execution via `redirect.middleware.ts`. *(Traced to: #100, #103, #105)*
- **AC-7 (Clean Activation & Deactivation):** Starter `site/newsdify.config.json` activates `seo`; disabling `seo` immediately disengages Admin APIs (`404`), `/sitemap.xml` & `/robots.txt` (`next()`), Admin UI panels/nav items, and SSR overrides (cleanly reverting to core baseline metadata) without server restart or errors. *(Traced to: #99, #100, #101, #102, #103, #104, #105)*
- **AC-8 (Zero Breaking DB Migrations):** All v1 SEO data persists strictly in `settings`, `content_metadata`, `term_metadata` (`namespace: "seo"`), and `redirects` with zero new tables or schema migrations. *(Traced to: #99, #100, #105)*
- **AC-9 (Security & Escaping):** RBAC, CSRF, HTML/XML/JSON-LD escaping, URL scheme validation, and redirect safety checks are enforced and verified by automated tests. *(Traced to: #99, #100, #101, #102, #105)*
- **AC-10 (Quality Gates & Documentation):** End-to-end integration tests, `pnpm lint`, `pnpm build`, and `pnpm test` pass cleanly, and `docs/modules/seo.md`, `docs/project-layout.md`, and `docs/architecture/index.md` are updated. *(Traced to: #105, #107)*

### Rollout and Rollback Plan

- **Rollout:**
  1. Complete and merge `SPEC-008: Core Module Architecture` (Milestone #8, `#82`–`#91`) into `master` first.
  2. Implement `SPEC-009` issues `#99` → `#100`/`#101`/`#102` → `#103`/`#104` → `#105`/`#107` on `spec/SPEC-009` worktree branch.
  3. Existing sites without `modules.seo.enabled` stay unaffected (default `false`); new sites using starter `site/newsdify.config.json` (`modules.seo.enabled: true`) get Built-in SEO automatically; existing sites can opt in via Admin Settings or `newsdify.config.json`.
  4. Merge `spec/SPEC-009` into `master` after full `pnpm lint && pnpm build && pnpm test` passes.
- **Rollback:**
  - Immediate operator rollback without redeployment: set `modules.seo.enabled: false` in `newsdify.config.json` or toggle SEO off in Admin Settings to revert immediately to core baseline SSR and disengage SEO routes.
  - Full code rollback: standard Git revert of the `spec/SPEC-009` merge commit. Because zero DB migrations are introduced, any `namespace = 'seo'` rows in `settings`, `content_metadata`, and `term_metadata` are harmlessly ignored by prior core versions.

### Open Decisions

| Decision | Owner | Blocking Status | Resolution |
| --- | --- | --- | --- |
| Storage strategy for v1 SEO data | Founder / Tech-Lead | Resolved (Non-blocking) | Zero new tables/migrations; reuse `settings`, `content_metadata`, `term_metadata` (`namespace: "seo"`), and existing `redirects` table. |
| Default activation behavior | Founder | Resolved (Non-blocking) | Default `false` when unconfigured (no `defaultEnabled`); enabled in starter `site/newsdify.config.json` (`modules.seo.enabled: true`). |
| Static vs. dynamic `/sitemap.xml` and `/robots.txt` | Founder | Resolved (Non-blocking) | `site/public/*` static files take precedence via `SPEC-008` `modulePublicRouter` mount order. |
| NLP readability & AI metadata generation | Founder / Strategist | Resolved (Non-blocking) | Explicitly out of scope for v1; ship deterministic length + focus-keyword checks and SERP preview. |
| Multi-Lang (`hreflang` & localized sitemaps) boundary | Tech-Lead / Strategist | Resolved (Non-blocking) | Deferred to `SPEC-010`; `SPEC-009` exposes non-breaking `seo.alternate_links` and `seo.sitemap.entries` filter hooks. |

**Zero planning-blocking decisions remain open.** `SPEC-009` is ready for execution once prerequisite `SPEC-008` (Milestone #8) completes.
