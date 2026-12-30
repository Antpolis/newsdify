---
id: SPEC-010
title: Built-in Multi-Lang Module
status: Approved (Business & Technical Sections Complete)
owner: strategist (Business Sections) / tech-lead (Technical Sections)
repo: Antpolis/newsdify
milestone: "https://github.com/Antpolis/newsdify/milestone/10"
prerequisite: SPEC-008 (Milestone #8)
coordinates_with: SPEC-009
created: 2026-12-30
updated: 2026-12-30
sources_of_truth:
  - docs/specs/SPEC-008-core-module-architecture.md
  - docs/specs/SPEC-009-builtin-seo-module.md
  - docs/architecture/index.md
  - docs/architecture/data-architecture.md
  - docs/adr/ADR-003-controlled-routing-and-vue-themes.md
  - AGENTS.md
---

# SPEC-010: Built-in Multi-Lang Module

## 1. Business Sections (Strategist)

### Problem Statement
In traditional CMS platforms like WordPress, publishing in more than one language requires installing heavy third-party plugins (such as WPML or Polylang) that bolt onto core routing, duplicate or hijack database tables, frequently conflict with SEO plugins, and leave the editorial interface inconsistent. In Newsdify today, the platform is strictly single-language: `<html lang="en">` is hardcoded in SSR, `UrlPatternRegistry` only resolves unprefixed routes, `contents` (`UNIQUE(type, slug)`) and `terms` (`UNIQUE(taxonomy, slug)`) prevent identical slugs across locales, no translation linking exists between localized records, and the Admin Vue SPA consists of hardcoded English strings.

Without a first-party **Built-in Multi-Lang Module**, publishers targeting regional or international audiences cannot manage localized content, localized URLs, translated theme copy, or a localized Admin UI without either running separate Newsdify instances per language or building fragile custom workarounds. Building Multi-Lang as a core module on top of `SPEC-008: Core Module Architecture` gives sites native, opt-in multi-language publishing that integrates cleanly with PostgreSQL schemas, public SSR routing, Vue themes (`@newsdify/sdk`), Admin UI localization, and `SPEC-009` (Built-in SEO Module) for `hreflang` and localized sitemaps.

### Business Value
- **Native multi-language publishing without third-party plugin bloat:** Site owners who need regional or international sites can enable built-in multi-language support directly in Newsdify — no third-party plugin licenses, fragile routing overrides, or schema conflicts.
- **Zero overhead for single-language sites:** Because the `multilang` module defaults to `false` (and is not enabled in the starter `site/newsdify.config.json`), single-language sites incur no editorial complexity or forced URL prefixing until they explicitly opt in.
- **First-class editorial and international SEO alignment:** Separate content and term records per locale linked via `translationGroupId` give editors full per-language control over titles, slugs, content, and metadata while providing the exact relational structure needed for language switchers and `SPEC-009` `hreflang` / localized sitemap coordination.
- **Accessible Admin experience for non-English teams:** Replacing hardcoded English UI strings in `packages/core/src/ui/` with a structured i18n layer and Admin locale switcher enables international editorial teams to work comfortably in their preferred language.
- **Consistent theme developer experience:** Exposing `UiContext.locale`, locale-aware `<NLink>`, language switcher data, and theme string translations lets Vue theme authors build multi-lingual themes declaratively using standard Newsdify conventions.

### Success Metrics
Delivery of `SPEC-010` is successful when all of the following are verifiably true at spec completion:

1. **Opt-in activation & config-lock compliance:** The `multilang` module defaults to `false` when unset (and remains disabled in starter `site/newsdify.config.json`), can be enabled/disabled in Admin Settings when `undefined`/`null` in `newsdify.config.json`, and is read-only / `409 Conflict` when explicitly set in `newsdify.config.json` per `SPEC-008`.
2. **Locale-scoped content & term model verified:** `contents` and `terms` support a single BCP-47 `locale` field (e.g., `en-US`, `th-TH`) and `translationGroupId`, allowing identical slugs across distinct locales without collision while preserving backward compatibility for existing single-language records.
3. **Path-prefix routing & default locale behavior verified:** Public routes resolve cleanly under locale path prefixes (e.g., `/en-US/...`, `/th-TH/...`), with the default locale unprefixed by default and an optional setting to prefix the default locale as well.
4. **Public SSR & theme localization verified:** Rendered public pages emit the active `<html lang="...">` (and basic `dir` attribute), populate `UiContext.locale` and language switcher data, preserve locale context in `<NLink>`, and resolve theme string translations.
5. **Admin UI localization & translation workflow verified:** Hardcoded English strings across the Admin SPA (`packages/core/src/ui/`) are backed by an i18n layer with a working Admin locale switcher, and editors can filter by locale and create/link/switch translations directly in Content and Term editors.
6. **SEO module coordination verified:** When both `multilang` (`SPEC-010`) and `seo` (`SPEC-009`) are enabled, localized pages emit accurate `hreflang` alternate links and localized sitemap entries using `translationGroupId` relationships; when `seo` is disabled, `multilang` still operates cleanly without hard failures.
7. **Zero architectural regressions:** `pnpm lint`, `pnpm build`, and `pnpm test` pass with zero `packages/` boundary violations (`core`, `cli`, `sdk` only) and zero `core → sdk` imports.

### Goals
1. **Implement `multilang` as a first-party core module on `SPEC-008`:** Place backend module code in `packages/core/src/modules/multilang/` and Admin UI components in `packages/core/src/ui/modules/multilang/`, registered statically and governed by `SPEC-008` activation precedence (defaulting to `false` and disabled in starter config).
2. **Introduce a clean multi-locale content and term model:** Store separate records per language with a single BCP-47 `locale` field (language + country, e.g., `en-US`, `th-TH`) and a `translationGroupId` on `contents` and `terms` to link translations across locales and permit per-locale slug reuse.
3. **Support path-prefix public URL routing:** Route localized content, terms, and archives via path prefixes (e.g., `/en-US/...`, `/th-TH/...`), keeping the default locale unprefixed by default with a configurable option to prefix the default locale.
4. **Deliver public SSR and Vue theme localization:** Provide locale-aware routing and public queries, dynamic `<html lang>` (plus basic `dir` attribute support), `UiContext.locale`, locale-aware `<NLink>`, language switcher data for themes, and theme string translation lookup.
5. **Localize the Admin UI and editorial translation workflow:** Introduce an i18n layer in `packages/core/src/ui/` replacing hardcoded English strings, add an Admin locale switcher, and add translation management workflows (locale filtering, creating/linking/switching translations) inside Content and Term editors.
6. **Coordinate cleanly with `SPEC-009` (Built-in SEO Module):** Expose translation alternate data and locale metadata via core hooks/services so that when both `multilang` and `seo` are enabled, `hreflang` tags and localized sitemaps work automatically.

### Non-Goals
- **Subdomain or query-parameter locale routing:** Routing via `th.example.com` or `?lang=th-TH` is out of scope for v1; path prefixes are the sole URL strategy.
- **Automated machine translation APIs:** Integrations with DeepL, Google Translate, LLM auto-translation, or background translation queues are out of scope for v1.
- **Full RTL layout mirroring overhaul:** While basic HTML `dir` attribute support (`ltr`/`rtl`) is included, a comprehensive CSS logical-property / RTL visual layout redesign of the Admin UI and starter theme is out of scope for v1.
- **External TMS / localization platform sync:** Integrations with Crowdin, Lokalise, Phrase, Transifex, or XLIFF/PO file import/export pipelines are out of scope for v1.
- **Per-field JSON translation blobs on a single content row:** v1 explicitly uses separate records per language linked by `translationGroupId`, not inline multi-language JSON columns.
- **Per-locale separate media asset libraries or currency/e-commerce localization:** Media localization beyond referencing existing media from localized content records is out of scope for v1.

### Stakeholders
| Stakeholder | Role / Authority | Primary Need from SPEC-010 |
| --- | --- | --- |
| **Founder / Product Owner** | Final approver & platform architect | Built-in, opt-in multi-language publishing that replaces WordPress WPML/Polylang cleanly without bloating single-language installs. |
| **International Publishers / Editors** | Primary Admin UI users | Intuitive translation management in Content/Term editors, clear locale filtering, and an Admin UI usable in their own language. |
| **Site Visitors / Readers** | Public website consumers | Clean, predictable localized URLs, accurate language switching between equivalent pages, and properly localized site UI and metadata. |
| **Theme Developers** | Build Vue 3 themes using `@newsdify/sdk` | Ergonomic `UiContext.locale`, locale-aware `<NLink>`, language switcher data, and theme string translation support without custom routing hacks. |
| **Site Developers / DevOps** | Configure & deploy Newsdify sites | Declarative locale and module activation configuration via `newsdify.config.json`, safe database migrations, and seamless coordination with the SEO module. |
| **Engineering (Tech-Lead, Builder, Reviewer)** | Spec authors, implementers, and verifiers | Clear business boundaries for schema migration, path-prefix routing, Admin i18n, and `SPEC-008`/`SPEC-009` integration points. |

### Constraints
- **Prerequisite on `SPEC-008` (Core Module Architecture):** `multilang` must conform to the `SPEC-008` module contract (`packages/core/src/modules/multilang/`, Admin UI in `packages/core/src/ui/modules/multilang/`), static registration, and activation precedence (`newsdify.config.json` > Admin Settings > default `false`).
- **3-Package & SDK Boundary (`AGENTS.md` & ESLint):** Core module code lives inside `packages/core` and must never import `@newsdify/sdk` or `@newsdify/cli`. Any public theme-facing helper or `<NLink>` locale behavior exposed to user space must follow the `@newsdify/sdk` boundary and `N`-prefix component convention.
- **Admin UI Boundary (`AGENTS.md` & `vite.ui.config.ts`):** All Admin UI code — including the shared i18n layer and `multilang` Admin panels — must reside under `packages/core/src/ui/`.
- **PostgreSQL & Drizzle ORM Rules (`AGENTS.md` & `data-architecture.md`):** Schema changes for `locale` and `translationGroupId` on `contents` and `terms` must use PostgreSQL via Drizzle ORM with no SQL `ENUM`s or SQL `DEFAULT` values, and must safely backfill existing single-language rows.
- **BCP-47 Locale Format:** The single `locale` field must store language + country codes (e.g., `en-US`, `th-TH`) consistently across database records, URL prefixes, SSR `<html lang>`, and Admin UI configuration.
- **Route Precedence (`ADR-003` & `SPEC-008`):** Reserved core prefixes (`/health`, `/ready`, `/api/*`, `/admin`, `/uploads`, `/themes`) and `site/public/*` static files must remain protected and unaffected by locale prefix routing.
- **Loose Coupling with `SPEC-009` (SEO):** `multilang` must coordinate with `seo` for `hreflang` and localized sitemaps when both modules are enabled, without requiring `seo` to be enabled for `multilang` to function (and vice versa).
- **Lean v1 Scope:** Keep the initial release focused on core multi-language publishing, path-prefix routing, theme localization, and Admin i18n; defer machine translation, external TMS sync, and non-prefix URL strategies.

---

## 2. Technical Sections (Tech-Lead)

### Functional Requirements

1. **FR-1 — Opt-in First-Party Core Module (`SPEC-008` Compliance):**
   - Implement `multilang` under `packages/core/src/modules/multilang/` and register statically in `BUILT_IN_MODULES` (`packages/core/src/modules/index.ts`), with Admin UI components under `packages/core/src/ui/modules/multilang/` registered in `ADMIN_UI_MODULES`.
   - Follow `SPEC-008` activation precedence strictly (`newsdify.config.json` explicit boolean > Admin Settings `settings` table `namespace: "modules"` > default `false`). Starter `site/newsdify.config.json` must **not** enable `multilang`.
   - When disabled, all module routes, SSR hooks, locale-prefix routing, and Admin translation panels disengage live without server restart and single-language behavior remains intact.
2. **FR-2 — Locale Configuration & BCP-47 Validation:**
   - Site administrators configure enabled locales (BCP-47 language + country codes, e.g., `en-US`, `th-TH`, `zh-Hans-CN`, `ar-SA`), display name, native name, basic text direction (`ltr`/`rtl`), the site `defaultLocale`, and `prefixDefaultLocale` (boolean, default `false`).
   - `defaultLocale` must always be present and enabled in the configured locale list; attempts to disable or remove the active `defaultLocale` are rejected with `400 Bad Request`.
3. **FR-3 — Multi-Locale Content & Term Model with Translation Linking:**
   - Every row in `contents` and `terms` stores a non-null BCP-47 `locale` and a nullable UUID `translationGroupId`.
   - Identical slugs are permitted across distinct locales (`UNIQUE(type, locale, slug)` on `contents`, `UNIQUE(taxonomy, locale, slug)` on `terms`) while collisions within the same `(type|taxonomy, locale, slug)` are rejected.
   - Editors can view all translations in a record's `translationGroupId`, create a new draft translation for an untranslated locale (auto-assigning a UUIDv7 `translationGroupId` to the source record if unset), link an existing record of the same `type`/`taxonomy` and a distinct locale, or unlink a record from its group. At most one record per locale may exist in a given `translationGroupId`.
4. **FR-4 — Path-Prefix Public Routing & Locale-Scoped Queries:**
   - Public routes resolve configured non-default locales under `/<locale>/...` (e.g., `/th-TH/`, `/th-TH/article/:slug`, `/th-TH/category/:slug`, `/th-TH/tag/:slug`, `/th-TH/search`, `/th-TH/:slug`).
   - When `prefixDefaultLocale` is `false` (default): unprefixed paths resolve `defaultLocale`, and requests to `/<defaultLocale>/...` return a `301` redirect to the unprefixed path.
   - When `prefixDefaultLocale` is `true`: unprefixed public content/term paths redirect (`302`) to `/<defaultLocale>/...`, and `/<defaultLocale>/...` resolves directly.
   - Reserved core prefixes (`/api`, `/admin`, `/health`, `/ready`, `/themes`, `/uploads`) and `site/public/*` static files remain unaffected.
   - All public database queries (`findContentByTypeAndSlug`, `listPublishedArticles`, `findTermByTaxonomyAndSlug`, term archives, search) scope strictly to the resolved active `locale`.
5. **FR-5 — Public SSR & Vue Theme Localization (`@newsdify/sdk`):**
   - SSR emits `<html lang="<activeLocale>" dir="<ltr|rtl>">` (escaped) on rendered pages, 404s, and 500s.
   - `UiContext` exposes `locale`, `dir`, `locales` (language switcher entries linking to the exact translated sibling URL when published, or the target locale's home URL otherwise), and `translations` (theme string catalog loaded from `site/themes/<id>/locales/<locale>.json` with fallback to `defaultLocale` and key).
   - `<NLink>` automatically prefixes internal relative paths with the active locale prefix when required, skips external URLs, `#` anchors, already-prefixed paths, and reserved core prefixes, and accepts an optional `:locale="false | string"` override.
   - `@newsdify/sdk` exports `UseLocale()`, `UseLocaleSwitcher()`, and `UseT(key, params?)` helpers.
6. **FR-6 — Admin UI i18n Layer & Admin Locale Switcher:**
   - Replace hardcoded English strings across `packages/core/src/ui/` views with a reactive i18n layer (`packages/core/src/ui/i18n/`) shipping `en-US` and `th-TH` catalogs, fallback to `en-US` then key, and `localStorage` persistence (`newsdify_admin_locale`).
   - Provide a live Admin locale switcher in `App.vue` that updates UI strings and `document.documentElement.lang` without page reload.
7. **FR-7 — Editorial Translation Management & Locale Filtering in Admin:**
   - Expose a Multi-Lang Settings panel (`/admin/modules/multilang` / Settings slot), locale filter dropdowns in `ContentsListView.vue` and `TermsView.vue`, and translation panels in `ContentEditorView.vue` and `TermsView.vue` (hidden automatically when `multilang` is disabled).
8. **FR-8 — `SPEC-009` SEO Module Coordination (`hreflang` & Localized Sitemaps):**
   - Emit `<link rel="alternate" hreflang="<locale>" href="<absoluteUrl>">` for all **published** siblings in `translationGroupId` (plus self and `hreflang="x-default"` pointing to the default locale URL) via `public.head.tags`.
   - Hook `SPEC-009`'s sitemap filter (`seo.sitemap.entries`) so when both `multilang` and `seo` are enabled, `/sitemap.xml` includes localized entries with `xhtml:link rel="alternate" hreflang="..."` elements. Both modules remain loosely coupled and operate independently when the other is disabled.

### Technical Requirements

1. **TR-1 — Core Module Layout & Contracts (`packages/core/src/modules/multilang/`):**
   - `index.ts`: exports `MultiLangModule: CoreModuleDefinition` (`id: "multilang"`, no `defaultEnabled`), registers config service, Admin routes, SSR filters, routing hook, and `ctx.services.register("multilang", ...)`.
   - `locale.ts`: BCP-47 regex validator (`^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))$`), canonical case normalizer, and RTL language detector (`ar`, `he`, `fa`, `ur` → `"rtl"`, else `"ltr"`).
   - `config.ts`: `MultiLangConfigService` reading/writing `settings` table (`namespace: "multilang"`) with in-memory cache invalidated on `PUT /api/admin/modules/multilang/settings`.
   - `routing.ts`: safe path-prefix parser/stripper and localized URL builder (`buildLocalizedPath(path, locale, config)`).
   - `theme-translations.ts`: loads and caches `site/themes/<id>/locales/<locale>.json` with path-confinement checks.
   - `seo-integration.ts`: `public.head.tags` `hreflang` emitter and `seo.sitemap.entries` filter handler.
2. **TR-2 — Pre-Resolution Locale Hook (`packages/core/src/theme/middleware/resolve-context.middleware.ts`):**
   - Before invoking `urlPatternRegistry.match(pathname)`, execute `applyFilters("public.route.resolve_locale", { pathname, query, locale: undefined, strippedPathname: pathname, redirect: undefined })`.
   - If the filter returns a validated relative `redirect`, short-circuit to `redirect.middleware.ts`; otherwise pass `strippedPathname` to `urlPatternRegistry.match()` and pass `locale` into all `public-queries.ts` calls and `canonicalUrl` construction.
3. **TR-3 — Locale-Scoped Public Queries (`packages/core/src/theme/public-queries.ts`):**
   - Extend `findContentByTypeAndSlug`, `listPublishedArticles`, `findTermByTaxonomyAndSlug`, and term archive/search helpers with an optional `locale?: string` parameter. When provided, append `eq(contents.locale, locale)` / `eq(terms.locale, locale)`; when omitted (single-language mode), preserve existing behavior.
4. **TR-4 — `UiContext` & `@newsdify/sdk` Extensions:**
   - Extend `BaseUiContext` (`packages/core/src/interfaces/ui-context.ts`) and `packages/sdk/src/ui/types.ts` with:
     ```ts
     export interface UiLocaleSwitcherItem {
       code: string;
       name: string;
       nativeName: string;
       dir: "ltr" | "rtl";
       url: string;
       isCurrent: boolean;
       isDefault: boolean;
       hasTranslation: boolean;
     }
     ```
     and optional fields on `BaseUiContext`: `locale?: string`, `dir?: "ltr" | "rtl"`, `locales?: UiLocaleSwitcherItem[]`, `translations?: Record<string, string>`, `localePrefix?: string`.
   - Update `packages/sdk/src/ui/components/NLink.vue` to inject `NEWSDIFY_UI_CONTEXT` optionally (graceful no-op if absent) and prepend `ctx.localePrefix` to eligible relative links.
   - Export `UseLocale()`, `UseLocaleSwitcher()`, and `UseT()` from `packages/sdk/src/ui/helpers.ts` and `packages/sdk/src/index.ts`.
5. **TR-5 — SSR `<html lang dir>` Support (`packages/core/src/theme/ssr.ts`):**
   - Extend `buildHtmlShell`, `buildDefault404Html`, and `buildSafe500Html` to accept `lang` and `dir` (defaulting to `"en"` and `"ltr"`, both escaped via `escapeHtml()`), driven by `public.html.lang` and `ctx.dir`.
6. **TR-6 — Admin UI i18n & Module Slots (`packages/core/src/ui/`):**
   - `packages/core/src/ui/i18n/` (`index.ts`, `store.ts`, `locales/en-US.json`, `locales/th-TH.json`) with zero external runtime dependencies.
   - `packages/core/src/ui/modules/multilang/` (`index.ts`, `MultiLangSettingsPanel.vue`, `ContentTranslationPanel.vue`, `TermTranslationPanel.vue`) registered in `ADMIN_UI_MODULES`.
7. **TR-7 — Package Boundary & Build Compliance:**
   - Strictly maintain `core`, `cli`, `sdk` package allowlist and zero `core → sdk` imports (`pnpm lint`), Vite core + Admin UI builds (`pnpm build`), and all Vitest suites (`pnpm test`).

### Data Model Changes

All schema changes strictly follow `AGENTS.md` and `docs/architecture/data-architecture.md` (PostgreSQL via Drizzle ORM, **no SQL `ENUM`s**, **no SQL `DEFAULT` values**):

1. **`contents` Table (`packages/core/src/db/schema/contents.ts`):**
   - Add `locale: text("locale").notNull()` (BCP-47 code, e.g., `"en-US"`).
   - Add `translationGroupId: uuid("translation_group_id")` (nullable UUIDv7 grouping translated siblings).
   - Replace `unique("contents_type_slug_unique").on(table.type, table.slug)` with `unique("contents_type_locale_slug_unique").on(table.type, table.locale, table.slug)`.
   - Add indexes:
     - `index("idx_contents_translation_group").on(table.translationGroupId)`
     - `index("idx_contents_type_locale_status_published").on(table.type, table.locale, table.status, table.publishedAt.desc())`
2. **`terms` Table (`packages/core/src/db/schema/terms.ts`):**
   - Add `locale: text("locale").notNull()`.
   - Add `translationGroupId: uuid("translation_group_id")`.
   - Replace `unique("terms_taxonomy_slug_unique").on(table.taxonomy, table.slug)` with `unique("terms_taxonomy_locale_slug_unique").on(table.taxonomy, table.locale, table.slug)`.
   - Add indexes:
     - `index("idx_terms_translation_group").on(table.translationGroupId)`
     - `index("idx_terms_taxonomy_locale").on(table.taxonomy, table.locale)`
3. **Drizzle Migration (`packages/core/drizzle/0001_multilang_locale.sql`):**
   - **Step 1 (Add nullable columns):** `ALTER TABLE contents ADD COLUMN locale text; ALTER TABLE contents ADD COLUMN translation_group_id uuid;` (same for `terms`).
   - **Step 2 (Safe Backfill):** Populate `locale` on all existing rows using the site's configured default locale from `settings` (`namespace = 'site'`, JSON key `defaultLocale` if present, otherwise `'en-US'`).
   - **Step 3 (Enforce `NOT NULL` & Swap Constraints):** `ALTER TABLE contents ALTER COLUMN locale SET NOT NULL;` drop `contents_type_slug_unique`, add `contents_type_locale_slug_unique`, and create the new indexes (same for `terms`).
4. **Module Configuration Storage (`settings` Table — No Schema Change):**
   - Stored in existing `settings` table under `namespace: "multilang"`, JSONB `data`:
     ```json
     {
       "defaultLocale": "en-US",
       "prefixDefaultLocale": false,
       "adminDefaultLocale": "en-US",
       "locales": [
         { "code": "en-US", "name": "English (US)", "nativeName": "English", "dir": "ltr", "enabled": true },
         { "code": "th-TH", "name": "Thai (Thailand)", "nativeName": "ไทย", "dir": "rtl" | "ltr", "enabled": true }
       ]
     }
     ```
5. **DTO & Repository Updates:**
   - Add `locale: string` and `translationGroupId: string | null` to `ContentDto` and `TermDto`.
   - Update `ContentRepository` and `TermRepository` with optional `locale` filter, `findByTranslationGroupId(groupId)`, and application-layer default locale assignment (`"en-US"` or active `defaultLocale`) when callers omit `locale`.

### API Changes

All module endpoints live under `/api/admin/modules/multilang/*` (automatically gated by `SPEC-008` `moduleAdminRouter`: `requireAdminAuth`, `verifyCsrfRequest` on mutations, and `404` when `multilang` is disabled):

1. **`GET /api/admin/modules/multilang/settings`**
   - **Auth:** `admin` or `editor`.
   - **Response (`200 OK`):** Returns current `MultiLangSettings` (`defaultLocale`, `prefixDefaultLocale`, `adminDefaultLocale`, `locales[]`).
2. **`PUT /api/admin/modules/multilang/settings`**
   - **Auth & CSRF:** `admin` only + `verifyCsrfRequest`.
   - **Validation:** Every `locales[].code` must match BCP-47 regex; `defaultLocale` must exist in `locales` with `enabled: true`; duplicate locale codes rejected (`400 Bad Request`).
   - **Response (`200 OK`):** Persisted `MultiLangSettings`.
3. **`GET /api/admin/modules/multilang/translations/:entityType/:id`** (`entityType` ∈ `content | term`)
   - **Auth:** `admin` or `editor`.
   - **Response (`200 OK`):**
     ```json
     {
       "entityId": "<uuid>",
       "locale": "en-US",
       "translationGroupId": "<uuid | null>",
       "translations": [
         { "id": "<uuid>", "locale": "en-US", "slug": "hello", "title": "Hello", "status": "published" },
         { "id": "<uuid>", "locale": "th-TH", "slug": "hello", "title": "สวัสดี", "status": "draft" }
       ],
       "missingLocales": ["ja-JP"]
     }
     ```
4. **`POST /api/admin/modules/multilang/translations/:entityType/:id/create`**
   - **Auth & CSRF:** `admin` or `editor` + `verifyCsrfRequest`.
   - **Body:** `{ "locale": "th-TH", "title"?: string, "name"?: string, "slug"?: string }`.
   - **Behavior:** Validates `locale` is configured/enabled and not already present in the group (`409 Conflict` if duplicate locale in group). Assigns a new UUIDv7 `translationGroupId` to the source record if null, creates a draft localized sibling sharing `translationGroupId`, and returns `201 Created` with the created record.
5. **`POST /api/admin/modules/multilang/translations/:entityType/:id/link`** & **`DELETE /api/admin/modules/multilang/translations/:entityType/:id/link`**
   - **Auth & CSRF:** `admin` or `editor` + `verifyCsrfRequest`.
   - **Link Body:** `{ "targetId": "<uuid>" }` — verifies both records share the same `type`/`taxonomy`, have distinct locales, and no locale collision exists in the target group (`409 Conflict` on collision; `400 Bad Request` on mismatched `type`/`taxonomy` or same locale).
   - **Unlink (`DELETE`):** Clears `translationGroupId = null` on `:id` and returns `200 OK`.
6. **Existing Core Content & Term API Extensions (Backward Compatible):**
   - `GET /api/admin/contents?locale=th-TH` and `GET /api/admin/terms?locale=th-TH`: optional BCP-47 `locale` filter (`400 Bad Request` if invalid format).
   - `POST` / `PUT` `/api/admin/contents` and `/api/admin/terms`: accept optional `locale` (defaults to site `defaultLocale` when omitted) and `translationGroupId`.
7. **Breaking Changes:** None for existing clients; `locale` defaults cleanly to the site default locale when omitted.

### Security Considerations

1. **RBAC & CSRF Enforcement:**
   - `PUT /api/admin/modules/multilang/settings` is restricted strictly to `admin` role (`403 Forbidden` for `editor`/`author`) with `verifyCsrfRequest`.
   - Translation creation, linking, and unlinking endpoints require `admin` or `editor` role + `verifyCsrfRequest` (`403` for `author`/unauthenticated).
2. **Strict BCP-47 Locale Validation:**
   - Reject any locale code not matching `^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))$` at every API boundary, query param, and theme catalog loader to prevent injection, cache poisoning, or filesystem traversal.
3. **Safe Path-Prefix Stripping (No Open Redirect / Path Traversal):**
   - Leading locale segment is matched strictly against an exact in-memory allowlist of configured enabled locales (never arbitrary regex segments).
   - Before issuing any `301`/`302` prefix normalization redirect, normalize the pathname, collapse/reject protocol-relative `//` prefixes, reject `..` path traversal segments, and construct strictly relative paths beginning with a single `/`.
   - Reserved core prefixes (`/api`, `/admin`, `/health`, `/ready`, `/themes`, `/uploads`) are checked prior to locale extraction and can never be shadowed.
4. **Theme Locale File Confinement:**
   - Loading `site/themes/<id>/locales/<locale>.json` validates `locale` against BCP-47 and resolves the path strictly inside `site/themes/<id>/locales/` (`path.resolve` prefix check) to prevent directory traversal.
5. **Draft / Private Content Confidentiality:**
   - Language switcher (`UiContext.locales`), `hreflang` tags, and localized sitemap entries only include `published` translations — draft or private translations are never leaked to anonymous visitors.
6. **XSS Prevention:**
   - `<html lang="..." dir="...">` and `<link rel="alternate" hreflang="..." href="...">` values are escaped via `escapeHtml()`; `<NLink>` sanitizes all `href` values via `SanitizeUrl()`.

### Integration Points

1. **`SPEC-008` `CoreModuleContext` & `ModuleManager`:**
   - Registers `multilang` statically in `BUILT_IN_MODULES`; all routes, hooks, and UI slots gate live on `isModuleEnabled("multilang")`.
   - Failure behavior: Module setup or hook failures are isolated via `SPEC-008` `moduleErrors` without crashing core boot or SSR.
2. **`UrlPatternRegistry` & `resolve-context.middleware.ts`:**
   - Pre-resolution filter `public.route.resolve_locale` strips configured locale prefix before `urlPatternRegistry.match()`.
   - Failure behavior: If the filter throws, core logs the error, skips locale stripping, and falls back to standard unprefixed resolution.
3. **Locale-Scoped `public-queries.ts`:**
   - Receives resolved `locale` from `resolve-context.middleware.ts`.
   - Failure behavior: If `locale` is undefined (e.g., module disabled), queries execute identically to single-language mode.
4. **SSR Pipeline (`packages/core/src/theme/ssr.ts`) & `@newsdify/sdk`:**
   - `public.context.resolved` populates `UiContext.locale`, `dir`, `locales`, `localePrefix`, and `translations`; `public.html.lang` sets `<html lang dir>`.
   - Failure behavior: Missing theme locale JSON falls back to `defaultLocale` catalog, then raw translation key without throwing.
5. **`SPEC-009` Built-in SEO Module (`hreflang` & Localized Sitemaps):**
   - `multilang` registers `ctx.services.register("multilang", ...)` and hooks `public.head.tags` (for `hreflang`) and `seo.sitemap.entries` (for localized `/sitemap.xml`).
   - Failure behavior: Zero cross-module imports; if `seo` is disabled, `seo.sitemap.entries` simply never fires and `multilang` continues emitting `hreflang` and functioning cleanly.
6. **Admin Vue SPA (`packages/core/src/ui/`):**
   - `packages/core/src/ui/i18n/` wraps core views; `packages/core/src/ui/modules/multilang/` plugs into `ADMIN_UI_MODULES` settings, content editor, and term editor slots.
   - Failure behavior: Missing i18n keys fall back to `en-US` catalog then key string; API failures display inline alerts without crashing the editor.

### Observability Requirements

1. **Structured JSON Logging (via `ctx.logger` / core `runtime.ts` logger):**
   - `info`: `multilang` module config loaded at boot (`{ defaultLocale, enabledLocales, prefixDefaultLocale }`).
   - `info`: Admin settings updated (`{ actorUserId, defaultLocale, localeCount, prefixDefaultLocale }`).
   - `info`: Translation created, linked, or unlinked (`{ actorUserId, entityType, entityId, locale, translationGroupId, action }`).
   - `warn`: Invalid BCP-47 locale rejected, path-traversal/open-redirect attempt blocked during prefix resolution, or missing theme locale JSON file (`{ themeId, locale }`).
   - `error`: DB failure on translation link/create, or hook exception recorded in `runtime.moduleErrors`.
2. **Runtime Diagnostics:**
   - Hook/route failures surface in `SPEC-008` `runtime.moduleErrors` with `moduleId: "multilang"`.
3. **Metrics / Tracing:** Not applicable for MVP (structured JSON logs are Newsdify's active observability baseline; no Prometheus/OTel collector is deployed in v1).

### Error Handling

| Failure Mode | HTTP Status / Surface | Behavior & Recovery |
| --- | --- | --- |
| Invalid BCP-47 locale in settings, query, or create body | `400 Bad Request` | Return `{ error: "Invalid BCP-47 locale code", locale }`. |
| Attempt to disable/remove active `defaultLocale` | `400 Bad Request` | Return `{ error: "Default locale must remain enabled", defaultLocale }`. |
| Duplicate locale within same `translationGroupId` | `409 Conflict` | Return `{ error: "A translation for this locale already exists in the group", locale, translationGroupId }`. |
| Duplicate `(type, locale, slug)` or `(taxonomy, locale, slug)` | `409 Conflict` | Map PostgreSQL unique violation (`23505`) to `{ error: "Slug already exists for this locale" }`. |
| Linking records with mismatched `type` or `taxonomy` | `400 Bad Request` | Return `{ error: "Cannot link records of different types or taxonomies" }`. |
| Module disabled when calling `/api/admin/modules/multilang/*` | `404 Not Found` | Handled by `SPEC-008` `moduleAdminRouter`. |
| Unauthorized / non-admin settings update or missing CSRF | `401` / `403` | Standard `requireAdminAuth` / RBAC / `verifyCsrfRequest` JSON error. |
| Request for untranslated content/term in a valid locale | `404 Not Found` | Render localized 404 page (`<html lang="<locale>">`) with link to locale home. |
| Unknown path segment (not a configured locale) | Normal routing / `404` | Pass through unchanged to `UrlPatternRegistry` (never redirect). |
| Missing theme `locales/<locale>.json` or missing key | Graceful fallback | Fall back to `defaultLocale` JSON, then return raw key; log `warn` once per `(themeId, locale)`. |

### Testing Strategy

All tasks follow TDD (failing tests per acceptance criterion first, minimal implementation, green refactor):

1. **Database Migration & Repository Tests (`#95`, `#110`):**
   - Forward migration test against pre-populated single-language `contents` and `terms`: verifies 3-step backfill to site default locale (`en-US` fallback), `NOT NULL` enforcement, cross-locale duplicate slug insertion succeeds, same-locale duplicate slug fails with unique constraint violation.
   - Rollback verification test confirming schema reverts cleanly when no conflicting cross-locale slugs remain (and documents pre-check when duplicates exist).
2. **Core Module & Admin API Tests (`#96`, `#110`):**
   - Activation precedence (`newsdify.config.json` > Admin Settings > `false`, starter config disabled, `409 Conflict` lock, `404` when disabled).
   - `GET/PUT /api/admin/modules/multilang/settings` (RBAC, CSRF, BCP-47 validation, default locale guard).
   - Translation endpoints (`create`, `link`, `unlink`, duplicate locale `409`, mismatched type `400`) and `GET /api/admin/contents?locale=` / `terms?locale=`.
3. **Routing & Security Tests (`#97`, `#110`):**
   - Path-prefix resolution for home, article, page, category, tag, and search across multiple locales.
   - `prefixDefaultLocale: false` (`/<default>/...` → `301` unprefixed) vs `prefixDefaultLocale: true` (unprefixed → `302` prefixed).
   - Reserved core prefixes (`/api`, `/admin`, `/health`, `/ready`, `/themes`, `/uploads`) and `site/public/*` static precedence.
   - Security payloads (`//evil.com`, `/en-US/../../etc/passwd`, invalid BCP-47 segments) verified safe.
4. **Public SSR & `@newsdify/sdk` Tests (`#98`, `#110`):**
   - `<html lang="..." dir="ltr|rtl">` escaping and RTL detection.
   - `UiContext.locale`, `UiContext.locales` switcher (published sibling link vs locale home fallback, draft exclusion).
   - `<NLink>` auto-prefixing, external/anchor/reserved skip rules, and `:locale` prop override.
   - `UseT()` theme string lookup, interpolation, and fallback.
5. **Admin UI i18n & Multi-Lang Panel Tests (`#106`, `#108`, `#110`):**
   - Catalog key parity test (`th-TH.json` covers all `en-US.json` keys), interpolation, fallback, and live switcher persistence.
   - Admin SPA Vite build verification (`pnpm build`) and Multi-Lang panel state/error handling tests.
6. **SEO `hreflang` & Sitemap Coordination Tests (`#109`, `#110`):**
   - Verified `<link rel="alternate" hreflang="...">` + `x-default` output on localized pages (excluding drafts/private).
   - Verified localized `/sitemap.xml` with `xhtml:link` alternates when both `multilang` and `seo` are enabled, and clean independent operation when either is disabled.
7. **Repository-Wide Gates:**
   - `pnpm lint`, `pnpm build`, and `pnpm test` must pass with zero regressions and zero package-boundary violations.

### Architecture Notes

- **Referenced Architecture & ADR Docs:**
  - `docs/specs/SPEC-008-core-module-architecture.md` — Core module lifecycle, static registry, activation precedence, Admin/public routers, SSR hooks, and Admin UI slots.
  - `docs/specs/SPEC-009-builtin-seo-module.md` — SEO module sitemap and metadata hooks coordinated with Multi-Lang.
  - `docs/architecture/index.md` — 3-package boundary (`core`, `cli`, `sdk`) and module/plugin separation.
  - `docs/architecture/data-architecture.md` — PostgreSQL schema conventions (no SQL `ENUM`s or `DEFAULT`s, Drizzle ORM, `settings` JSONB namespaces).
  - `docs/project-layout.md` — `packages/core/src/` layout and dependency rules.
  - `docs/adr/ADR-003-controlled-routing-and-vue-themes.md` — Controlled content routing, `UrlPatternRegistry`, Vue SSR, and `N`-prefixed SDK components.
  - `AGENTS.md` — Admin UI in `packages/core/src/ui/`, repository/service/DTO conventions.
- **Documentation Updates Required (`#111`):**
  - Update `docs/architecture/data-architecture.md` with `locale`, `translation_group_id`, composite unique constraints, and `settings` `namespace: "multilang"`.
  - Update `docs/architecture/index.md` and `docs/project-layout.md` with `packages/core/src/modules/multilang/`, `packages/core/src/ui/i18n/`, and `packages/core/src/ui/modules/multilang/`.
  - Document theme localization helpers and the DB migration/rollback runbook. No new ADR is required beyond `ADR-004` (from `SPEC-008`), as `SPEC-010` follows the established `SPEC-008` module architecture and `ADR-003` routing/SDK contracts.
- **Central Obsidian Vault Note:** `ANT_TEAM_DOCS_PROJECT_PATH` is not yet initialized per `AGENTS.md`; repository `docs/` remains the active source of truth until `project-initialization` runs.

### Acceptance Criteria

Every acceptance criterion below is directly traceable to one or more GitHub execution issues in **Milestone #10 (`SPEC-010: Built-in Multi-Lang Module`)**:

- **AC-1 (Opt-in Activation & Config-Lock Compliance):** `multilang` is statically registered in `BUILT_IN_MODULES`, defaults to `false` (and remains disabled in starter `site/newsdify.config.json`), toggles live in Admin Settings when unlocked, returns `409 Conflict` when locked in `newsdify.config.json`, and cleanly disengages all routes/hooks/UI panels when disabled. *(Traced to: #96, #97, #108, #110)*
- **AC-2 (Locale-Scoped Schema & Safe Backfill Migration):** `contents` and `terms` store non-null BCP-47 `locale` and nullable `translationGroupId` UUIDs with `UNIQUE(type, locale, slug)` and `UNIQUE(taxonomy, locale, slug)`, pre-existing rows backfill cleanly to the site default locale, identical slugs across distinct locales succeed while same-locale duplicates fail, and rollback is verified. *(Traced to: #95, #110)*
- **AC-3 (Path-Prefix Routing & Locale-Scoped Queries):** Non-default locales resolve under `/<locale>/...`, default locale resolves unprefixed by default (`prefixDefaultLocale: false`, redirecting `/<default>/...` → `/...`) or prefixed when enabled (`prefixDefaultLocale: true`), public queries scope by active locale, and reserved core prefixes + `site/public/*` files remain unaffected. *(Traced to: #97, #110)*
- **AC-4 (Public SSR & Vue Theme Localization):** Public SSR emits escaped `<html lang="<bcp47>" dir="ltr|rtl">`, populates `UiContext.locale`, `dir`, `locales` (language switcher), and theme string translations; `@newsdify/sdk` `<NLink>` preserves locale context with override support and exports `UseLocale()`, `UseLocaleSwitcher()`, and `UseT()`. *(Traced to: #98, #110, #111)*
- **AC-5 (Admin UI i18n & Locale Switcher):** Hardcoded English strings across core Admin SPA views (`packages/core/src/ui/`) are backed by `packages/core/src/ui/i18n/` (`en-US` and `th-TH` catalogs with key parity), and the Admin locale switcher updates the UI live and persists selection. *(Traced to: #106, #108, #110)*
- **AC-6 (Multi-Lang Admin Settings & Editor Panels):** When `multilang` is enabled, Admin exposes Multi-Lang Settings, locale filters on Contents/Terms lists, and Content/Term translation panels supporting create, link, switch, and unlink workflows; all panels hide cleanly when disabled. *(Traced to: #108, #110)*
- **AC-7 (Translation Management & Locale-Filtered Admin APIs):** `/api/admin/modules/multilang/*` endpoints manage settings and `translationGroupId` create/link/unlink operations (enforcing max one record per locale per group), and `GET /api/admin/contents?locale=` / `GET /api/admin/terms?locale=` filter accurately. *(Traced to: #96, #108, #110)*
- **AC-8 (Security & Boundary Safety):** `PUT .../settings` requires `admin` + CSRF; translation mutations require `admin`/`editor` + CSRF; all locale inputs enforce strict BCP-47 validation; path-prefix stripping blocks open redirects (`//`) and path traversal (`..`); draft/private translations are never leaked in `UiContext.locales`, `hreflang`, or sitemaps. *(Traced to: #96, #97, #109, #110)*
- **AC-9 (`SPEC-009` SEO Coordination & Loose Coupling):** Localized pages emit valid `<link rel="alternate" hreflang="...">` + `x-default` for published translations, and when both `multilang` and `seo` are enabled, `/sitemap.xml` emits localized entries with `xhtml:link` alternates; disabling either module leaves the other healthy. *(Traced to: #109, #110)*
- **AC-10 (End-to-End Verification & Migration Runbook):** Automated integration tests verify DB migration forward + rollback, routing matrix, SSR/SDK, Admin i18n, and SEO `hreflang`, and operational migration/rollback documentation is published. *(Traced to: #95, #110, #111)*
- **AC-11 (Zero Architectural Regressions):** `pnpm lint`, `pnpm build`, and `pnpm test` pass with zero `packages/` boundary violations (`core`, `cli`, `sdk` only), zero `core → sdk` imports, and updated architecture/layout documentation. *(Traced to: #95, #98, #106, #108, #110, #111)*

### Rollout and Rollback Plan

- **Rollout (Phased, Opt-In):**
  1. **Prerequisite Gate:** Complete and merge `SPEC-008: Core Module Architecture` (Milestone #8) before moving any `SPEC-010` issue out of `Backlog`.
  2. **Database Migration (Non-Breaking for Single-Language Sites):** Run Drizzle migration `0001_multilang_locale.sql` (adds nullable `locale` + `translation_group_id`, backfills existing `contents` and `terms` to the site's default locale with `'en-US'` fallback, sets `NOT NULL`, swaps unique constraints to `(type, locale, slug)` and `(taxonomy, locale, slug)`). Existing single-language sites continue running with `multilang` disabled (`false`) and zero URL changes.
  3. **Feature Activation:** Sites opting into multi-language enable `multilang` via `newsdify.config.json` (`modules.multilang.enabled: true`) or Admin Settings, configure additional BCP-47 locales, and begin translating content/terms.
  4. **Merge Gate:** Merge `spec/SPEC-010` into `master` only after all 9 issues (`#95`–`#98`, `#106`, `#108`–`#111`) pass review and full `pnpm lint && pnpm build && pnpm test` succeeds.
- **Rollback:**
  - **Runtime Rollback (Instant, Zero Data Loss):** Disable `multilang` via `newsdify.config.json` (`modules.multilang.enabled: false`) or Admin Settings toggle; public routing immediately reverts to unprefixed single-language mode and Admin translation panels hide without dropping any localized rows.
  - **Database Schema Rollback (If Reverting Migration Before Multi-Locale Data Exists):**
    1. Pre-check for cross-locale slug collisions: `SELECT type, slug, count(*) FROM contents GROUP BY type, slug HAVING count(*) > 1;` (and same for `terms(taxonomy, slug)`). Resolve or archive non-default-locale rows before rolling back constraints.
    2. Drop composite unique constraints (`contents_type_locale_slug_unique`, `terms_taxonomy_locale_slug_unique`) and new indexes, restore `contents_type_slug_unique` (`UNIQUE(type, slug)`) and `terms_taxonomy_slug_unique` (`UNIQUE(taxonomy, slug)`), drop `locale` and `translation_group_id` columns, and optionally remove `DELETE FROM settings WHERE namespace = 'multilang';`.
    3. Revert the `spec/SPEC-010` Git merge commit.

### Open Decisions

| Decision | Owner | Blocking Status | Resolution |
| --- | --- | --- | --- |
| Activation default & starter config | Founder | Resolved (Non-blocking) | Defaults to `false`; remains disabled in starter `site/newsdify.config.json` (opt-in only). |
| Content/term translation storage model | Founder / Tech-Lead | Resolved (Non-blocking) | Separate rows per locale linked by nullable UUIDv7 `translationGroupId`, with non-null BCP-47 `locale` and composite unique `(type, locale, slug)` / `(taxonomy, locale, slug)`. |
| URL routing strategy & default locale prefix | Founder / Tech-Lead | Resolved (Non-blocking) | Path prefixes only (`/<locale>/...`); default locale unprefixed by default (`prefixDefaultLocale: false`) with optional setting to prefix default locale. |
| Admin UI i18n initial catalogs | Tech-Lead | Resolved (Non-blocking) | Lightweight dependency-free i18n layer in `packages/core/src/ui/i18n/` shipping `en-US` + `th-TH` reference catalog. |
| `SPEC-009` SEO coordination mechanism | Tech-Lead | Resolved (Non-blocking) | Loose coupling via `SPEC-008` `public.head.tags`, `seo.sitemap.entries`, and `ctx.services.register("multilang", ...)` with zero cross-module imports. |
| Execution gating on `SPEC-008` | Tech-Lead | Resolved (Non-blocking) | All `SPEC-010` issues created in GitHub Project `#14` with Status `Backlog`, explicitly gated on `SPEC-008` Milestone #8 completion. |

**Zero planning-blocking decisions remain open.** `SPEC-010` technical sections and GitHub Milestone `#10` execution issues are complete and ready for Strategist co-sign.
