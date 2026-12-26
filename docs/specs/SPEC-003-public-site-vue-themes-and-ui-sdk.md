---
id: SPEC-003
title: Public User Site with Vue 3 Themes, Dynamic Template Hierarchy & Theme UI SDK
status: Approved (Ready for Execution)
owner: strategist (Business Sections) / tech-lead (Technical Sections)
repo: Antpolis/newsdify
milestone: https://github.com/Antpolis/newsdify/milestone/3
depends_on:
  - SPEC-001 (Milestone #1)
  - SPEC-002 (Milestone #2)
created: 2026-12-26
updated: 2026-12-26
sources_of_truth:
  - docs/adr/ADR-003-controlled-routing-and-vue-themes.md
  - docs/adr/ADR-002-plugin-packaging-and-supply-chain-security.md
  - docs/architecture.md
  - docs/data-architecture.md
  - docs/specs/SPEC-001-postgresql-data-structure-and-migrations.md
  - docs/specs/SPEC-002-administrative-page-mvp.md
  - .agents/rules/architecture.md
  - AGENTS.md
---

# SPEC-003: Public User Site with Vue 3 Themes, Dynamic Template Hierarchy & Theme UI SDK

## 1. Problem Statement

With `SPEC-001` (PostgreSQL schema & migrations) and `SPEC-002` (Administrative Page MVP) establishing data storage and editorial publishing, Newsdify still has no public-facing website rendering layer:

- Visitors cannot view a site's Home page, Category archive pages, individual Article pages, or standalone Pages over HTTP.
- Core content routing (`resolveUrl()` with `path-to-regexp` and `redirects` lookup) decided in [ADR-003](../adr/ADR-003-controlled-routing-and-vue-themes.md) is not yet implemented.
- There is no dedicated Vue 3 Theme UI SDK (`@newsdify/ui`) providing `N`-prefixed components so designers can build public pages with plain HTML and scoped CSS.
- There is no WordPress-style template hierarchy resolver, Vue 3 SSR theme renderer, or `newsdify theme build` + static security scanning pipeline, and `site/themes/` currently contains only `.gitkeep`.
- The repository's sample site currently sits directly at `./site/` rather than following a clean multi-site `site/<site-id>/` layout (`site/default/`).

Without a public site rendering engine, Theme UI SDK, and official default theme, content published in the Admin UI cannot be viewed by readers or styled by theme authors.

## 2. Business Value

- **Completes the end-to-end CMS loop (Publish → Read):** Connects editorial publishing in `SPEC-002` directly to a fast, SEO-friendly, server-rendered public website where readers can browse the Home page, Category archives, Articles, and Pages.
- **HTML/CSS-first theme authoring with zero boilerplate:** Designers can author clean `.vue` templates using plain `<template>` HTML, `<style scoped>` CSS, and drop-in `N`-prefixed SDK components (`<NLink>`, `<NImage>`, `<NRichContent>`, `<NArticleList>`, `<NCategoryList>`, `<NPagination>`, `<NDate>`, `<NBreadcrumb>`) without writing `<script>` boilerplate or shipping client-side JavaScript in v1.
- **Familiar, dynamic WordPress-style template hierarchy:** Gives theme developers predictable, intuitive file-based overrides (`article-<slug>.vue` → `article.vue` → `index.vue`, `category-<slug>.vue` → `category.vue` → `archive.vue` → `index.vue`, etc.) while keeping 100% of URL routing core-owned so switching themes never breaks permalinks or SEO.
- **Extensible from day one via `theme.template_hierarchy`:** Exposing a filter seam wired to Newsdify's unified Filter/Event hook model (`BaseEvent<TInput, TOutput>`) lets future plugins and custom sites dynamically override or reorder template selection without modifying core.
- **Production-safe multi-site hosting & supply-chain security:** Pre-bundled, statically scanned themes under `site/<site-id>/themes/<theme-id>/` eliminate `npm install` on hosting servers ([ADR-002](../adr/ADR-002-plugin-packaging-and-supply-chain-security.md)), while pure SSR HTML + extracted scoped CSS delivers fast first-byte performance on 1-process-per-site hosting.

## 3. Success Metrics

Delivery of `SPEC-003` is successful when all of the following are verifiably true:

1. **Public Pages & Redirects Work End to End:**
   - Core `resolveUrl()` checks `redirects` (`301`/`302`, blocking open/unsafe redirects) first, then resolves Home (`/`), Category (`/category/:slug`), Article (`/article/:slug`), Page (`/:slug`), and Not Found (`404`).
   - Only `status = 'published'` content is rendered publicly (`draft` content returns `404`), and Home/Category archives paginate cleanly at `10` articles per page via `?page=N`.
2. **Dynamic WordPress-Style Template Hierarchy:**
   - Template resolution follows the generalized fallback order with no `single-` prefix (Home: `home.vue` → `index.vue`; Category: `category-<slug>.vue` → `category.vue` → `archive.vue` → `index.vue`; Article: `article-<slug>.vue` → `article.vue` → `index.vue`; Page: `page-<slug>.vue` → `page.vue` → `index.vue`; 404: `404.vue` → core fallback; all wrapped by optional `Layout.vue`).
   - The candidate list passes through the `theme.template_hierarchy` filter hook before template selection, allowing plugins/customizations to override which template renders.
3. **Zero-`<script>` Vue 3 Pure SSR Rendering:**
   - `@newsdify/core` renders the matched template via `vue/server-renderer` into full SSR HTML + extracted scoped CSS (`dist/theme.css` served at `/themes/:themeId/*` with `X-Content-Type-Options: nosniff`), shipping zero client-side JS bundle in v1.
   - All 8 `@newsdify/ui` components are globally registered per request and page context (`site`, `article`, `page`, `articles`, `category`, `categories`, `pagination`, `route`) is available directly in `<template>`-only SFCs without requiring `<script setup>`.
4. **Theme UI SDK (`@newsdify/ui`) & Lint Compliance:**
   - `packages/ui` (`@newsdify/ui`) exports all 8 `N`-prefixed components: `<NLink>`, `<NImage>`, `<NRichContent>`, `<NArticleList>`, `<NCategoryList>`, `<NPagination>`, `<NDate>`, and `<NBreadcrumb>`.
   - `pnpm lint` automatically validates `packages/ui` against `/^N[A-Z][A-Za-z0-9]*$/` with zero findings, and `@newsdify/sdk` remains zero-dependency.
5. **Pre-Bundled, Scanned Theme Pipeline & `site/<site-id>/` Layout:**
   - `newsdify theme build themes/default --out site/default/themes/default` bundles `themes/default/` into `dist/theme.mjs` + `dist/theme.css`, runs the `ADR-002` static security scanner, and installs it into `site/default/themes/default/`.
   - The repository sample site is migrated cleanly to `site/default/` (with `pnpm dev` and default `--site` updated to `./site/default`, while `--site <any-dir>` remains flexible), and `pnpm build`, `pnpm test`, `pnpm lint`, and PostgreSQL E2E tests all pass.

## 4. Goals

1. **Create the `@newsdify/ui` Vue 3 Theme SDK (`packages/ui`):**
   - Implement and export 8 `N`-prefixed SSR-ready Vue 3 components: `<NLink>`, `<NImage>`, `<NRichContent>`, `<NArticleList>`, `<NCategoryList>`, `<NPagination>`, `<NDate>`, and `<NBreadcrumb>`.
   - Keep `@newsdify/sdk` zero-dependency and ensure `pnpm lint` passes cleanly on `packages/ui`.
2. **Implement Core Public Routing (`resolveUrl()`), Redirects & Published Data Loaders (`packages/core`):**
   - Check `redirects` (`301`/`302`) first, then match Home (`/`), Category (`/category/:slug`), Article (`/article/:slug`), Page (`/:slug`), and 404 using `path-to-regexp`.
   - Query only `status = 'published'` content and associated categories, tags, and media from PostgreSQL with default `10`-per-page pagination (`?page=N`).
   - Reserve `/themes` alongside core prefixes and mount the public catch-all `GET *` route last per `ADR-003`.
3. **Implement Dynamic Template Hierarchy & Pure Vue 3 SSR Renderer (`packages/core`):**
   - Implement WordPress-style template resolution (`<type>-<slug>` → `<type>` → `index`, `<taxonomy>-<slug>` → `<taxonomy>` → `archive` → `index`, `home` → `index`, `404` → core fallback, optional `Layout.vue`).
   - Wire the `theme.template_hierarchy` filter hook (using the unified `BaseEvent<TInput, TOutput>` Filter/Event hook model) so plugins/sites can dynamically filter the template candidate list.
   - Render pure SSR HTML + extracted scoped CSS (`dist/theme.css`) via `vue/server-renderer` with per-request global component registration, injected page context (enabling zero-`<script>` `.vue` templates), HTML-escaped `<head>` metadata, and error isolation.
4. **Build the Theme Packaging & Scanning Pipeline (`packages/cli`) + Official Default Theme (`themes/default`):**
   - Add `newsdify theme build <theme-dir> [--out <site-themes-dir>]` to compile `.vue` templates into a single SSR ESM bundle (`dist/theme.mjs`) + extracted CSS (`dist/theme.css`) and pass the `ADR-002` static security scanner.
   - Author a clean, responsive official default theme (`themes/default`) using `@newsdify/ui` covering `Layout.vue`, `home.vue`, `category.vue`, `article.vue`, `page.vue`, `index.vue`, and `404.vue`, installed into `site/default/themes/default/`.
5. **Migrate the Sample Site to `site/<site-id>/` (`site/default/`):**
   - Move `./site/` sample files to `./site/default/` (`newsdify.config.json`, `plugins/`, `themes/`, `uploads/`), add `themesDir` support in `StartServerOptions`, and update `pnpm dev` / default `--site` to `./site/default` without restricting `--site <any-dir>`.

## 5. Non-Goals

The following are explicitly **out of scope** for `SPEC-003`:

- **Client-side Vue hydration or interactive SPA transitions:** v1 public themes render pure SSR HTML + extracted scoped CSS with zero client-side JavaScript bundle.
- **Custom/configurable permalink patterns UI (`settings` table editor):** v1 uses fixed default URL patterns (`/`, `/category/:slug`, `/article/:slug`, `/:slug`); configurable permalinks and permalink settings UI belong to a future spec.
- **Public search page, Tag archive (`/tag/:slug`), Author archive, RSS/Atom feeds, or XML sitemap:** Deferred to later specs (though the generalized `<taxonomy>-<slug>.vue` hierarchy rule is ready for Tag archives when added).
- **Theme marketplace, live theme switching UI in Admin, or theme customization/widgets UI:** Theme selection in v1 is controlled via `site/<site-id>/newsdify.config.json` (`"theme": "default"`) with graceful process reload per `ADR-001`.
- **Full-page HTML caching / CDN invalidation / edge rendering:** Out of scope for v1.
- **Dynamic runtime compilation of `.vue` files on hosting servers:** Themes must always be pre-bundled and statically scanned via `newsdify theme build` prior to installation.

## 6. Stakeholders

| Stakeholder | Role / Interest | Primary Need from SPEC-003 |
| --- | --- | --- |
| **Site Visitors / Readers** | Read published articles & browse categories | Fast, clean, accessible SSR web pages for Home, Category archives, Articles, and Pages with working links, images, and pagination. |
| **Theme Designers & Frontend Developers** | Build & style Newsdify themes | Intuitive HTML/CSS-first `.vue` authoring (zero `<script>` boilerplate), predictable WordPress-style template hierarchy, and ready-to-use `N`-prefixed SDK components (`@newsdify/ui`). |
| **Site Operators / Hosters** | Deploy & operate Newsdify sites | Safe, pre-bundled & statically scanned themes in `site/<site-id>/themes/<id>/` with zero `npm install` on servers, reliable `redirects`, and error-isolated SSR rendering. |
| **Plugin & Core Developers** | Extend rendering & maintain platform | Filter-ready `theme.template_hierarchy` hook seam, core-owned `resolveUrl()` routing (`ADR-003`), and clean package separation (`@newsdify/sdk` stays zero-dependency). |

## 7. Constraints

1. **Upstream Dependencies (`SPEC-001` & `SPEC-002`):** Public PostgreSQL loaders depend on `SPEC-001` (`#1`, `#2`, `#4`); final Express route integration depends on `SPEC-002` (`#7` `ADR-003` route ordering & unified Filter/Event hook model). `@newsdify/ui`, pure template hierarchy/SSR renderer, and `newsdify theme build` + `themes/default` may proceed in parallel where independent.
2. **Core Owns 100% of Public Routing (`ADR-003`):** Themes never define, register, or override URL routes. Core mounts routes in strict `ADR-003` order with `/themes` reserved alongside `/health`, `/ready`, `/api/admin`, `/admin`, and `/uploads`, and public catch-all `GET *` mounted strictly last.
3. **Supply-Chain Security (`ADR-002`):** No `npm install` or `.vue` compilation on hosting servers. Themes must be pre-bundled via `newsdify theme build` into `dist/theme.mjs` + `dist/theme.css` and pass the static security scanner before loading.
4. **SDK & Package Boundaries:**
   - `@newsdify/sdk` must remain zero-dependency for backend plugins.
   - All Theme SDK UI components live in `packages/ui` (`@newsdify/ui`) and must strictly follow the `N` prefix convention (`/^N[A-Z][A-Za-z0-9]*$/`), verified by `pnpm lint`.
   - Site-owned theme artifacts live under `site/<site-id>/themes/<theme-id>/`; reusable theme sources live under `themes/<theme-id>/`.
5. **Security & Rendering Hygiene:**
   - Render only `status = 'published'` content publicly (`draft` returns `404`).
   - Strictly HTML-escape `<title>`, meta tags, and asset URLs in the SSR HTML shell; block `javascript:` URLs in `<NLink>` and open/unsafe redirect targets in `resolveUrl()`.
   - Serve `/themes/:themeId/*` CSS with `X-Content-Type-Options: nosniff` and path-traversal guards.
   - Isolate theme SSR errors in `try/catch` so a broken theme cannot crash the website process.
6. **Canonical Documentation Location (Founder Override):** `SPEC-003` and related documentation live in the repository's `docs/` directory (`docs/specs/SPEC-003-public-site-vue-themes-and-ui-sdk.md`).

## 8. Functional Requirements

- **FR-1 (`@newsdify/ui` Vue 3 Theme SDK Components):** Create workspace package `packages/ui` (`@newsdify/ui`) exporting 8 SSR-ready `N`-prefixed Vue 3 components: `<NLink>`, `<NImage>`, `<NRichContent>`, `<NArticleList>`, `<NCategoryList>`, `<NPagination>`, `<NDate>`, and `<NBreadcrumb>`, passing `pnpm lint` (`/^N[A-Z][A-Za-z0-9]*$/`) with zero findings while keeping `@newsdify/sdk` zero-dependency.
- **FR-2 (Dynamic, Filter-Ready WordPress-Style Template Hierarchy):** Implement pure `resolveTemplate(availableTemplates, resolvedRoute, applyFilters?)` in `@newsdify/core` with no `single-` prefix and optional `Layout.vue` wrapper:
  - Home: `["home", "index"]`
  - Category (generalized `<taxonomy>`): `[`${taxonomy}-${slug}`, taxonomy, "archive", "index"]`
  - Article / Page (generalized `<type>`): `[`${type}-${slug}`, type, "index"]`
  - Not Found (`404`): `["404"]` (falling back to core default 404 HTML when absent)
  - Before picking the first available template, pass the candidate list through the `theme.template_hierarchy` `FilterHook` (`TInput` → `TOutput`, inheriting from `BaseHook<TInput, TOutput>` in `SPEC-002`) so plugins/customizations can dynamically override or reorder template selection.
- **FR-3 (Core URL Router `resolveUrl()`, Redirects & Published Data Loaders):** Implement `resolveUrl()` using `path-to-regexp` (`match()`):
  - Normalize incoming pathname and check PostgreSQL `redirects` table first (`301`/`302`, blocking `javascript:` and `//evil.com` open redirects).
  - Match `/` (Home, paginated `?page=N`, default `10` articles/page), `/category/:slug` (Category archive, paginated `?page=N`, `10` articles/page), `/article/:slug` (Article), `/:slug` (Page), and otherwise return `not_found` (`404`).
  - Query only `status = 'published'` content (`draft` returns `404`), along with cover media, linked categories/tags (`content_terms`), and pagination metadata.
- **FR-4 (Pure Vue 3 SSR Renderer & Zero-`<script>` Ergonomics):** Implement `renderThemePage()` using `vue/server-renderer`:
  - Create a fresh per-request `createSSRApp(...)` instance (zero cross-request state leakage).
  - Globally register all 8 `@newsdify/ui` components (`app.component("NLink", NLink)`, etc.) and expose `site`, `article`, `page`, `articles`, `category`, `categories`, `pagination`, `route` via `app.config.globalProperties`, `app.provide(NEWSDIFY_PAGE_CONTEXT, pageContext)`, and root props so designers can write `<template>` + `<style scoped>` `.vue` files with zero `<script>` block.
  - Wrap rendered HTML in a complete HTML5 document shell with strictly escaped `<title>`, `<meta name="description">`, Open Graph `<meta>` tags, and `<link rel="stylesheet" href="/themes/<themeId>/theme.css">` (zero client-side JS bundle in v1).
- **FR-5 (`newsdify theme build` + `ADR-002` Static Scanner):** Add `newsdify theme build <theme-dir> [--out <site-themes-dir>]` to `@newsdify/cli` that validates `theme.json` + required `templates/index.vue`, compiles `Layout.vue` + `templates/*.vue` into a single SSR ESM bundle (`dist/theme.mjs`) + extracted scoped CSS (`dist/theme.css`), scans `dist/theme.mjs` with `scanPluginSource()` (`ADR-002`), and installs `theme.json` + `dist/` into `--out`.
- **FR-6 (Official Default Theme & `site/<site-id>/` Layout):** Author `themes/default/` using `@newsdify/ui` (`Layout.vue`, `templates/{index,home,category,article,page,404}.vue`), install pre-bundled output to `site/default/themes/default/`, migrate repo sample `./site/` to `./site/default/` (updating `pnpm dev` and CLI default `--site` to `./site/default` while keeping `--site <any-dir>` flexible), and add `themesDir?: string` to `StartServerOptions`.
- **FR-7 (Runtime Theme Loading, Static CSS Serving & Catch-All `GET *`):** Load the active theme configured in `site/<site-id>/newsdify.config.json` (`"theme": "default"`) during `startWebsiteServer()`, reserve `/themes` in `RESERVED_CORE_PREFIXES`, serve `/themes/:themeId/*` CSS with `X-Content-Type-Options: nosniff` + path-traversal guards, and mount catch-all `GET *` strictly last per `ADR-003`.

---

## 9. Technical Requirements

- **Dependencies:**
  - `packages/ui`: `vue` (peer/runtime dependency), `vite`, `@vitejs/plugin-vue`, `typescript`.
  - `packages/core`: `vue`, `vue/server-renderer` (bundled with `vue`), `path-to-regexp`, `@newsdify/ui` (`workspace:*`). Externalize `vue`, `vue/*`, `@vue/*`, `path-to-regexp`, and `@newsdify/ui` (including subpath regexes) in `packages/core/vite.config.ts`.
  - `packages/cli`: `vite`, `@vitejs/plugin-vue` (for programmatic SSR theme bundling in `newsdify theme build`).
  - `@newsdify/sdk` remains zero-dependency.
- **Vite SSR Theme Bundling (`newsdify theme build`):**
  - Generate a Vite virtual entry module (no temporary files written into `themes/<id>/`) that statically imports `Layout.vue` (when present) and every `templates/*.vue` into `export default { layout, templates }`.
  - Configure Vite programmatic build with:
    - `build.ssr = true`
    - `build.ssrEmitAssets = true` and `build.cssCodeSplit = false` so all `<style scoped>` CSS reliably emits into a single `dist/theme.css`
    - `external: ["vue", /^vue\//, /^@vue\//, "@newsdify/ui", /^@newsdify\/ui\//]` so `@newsdify/core` supplies the single Vue + `@newsdify/ui` runtime instance at SSR time (preventing dual-Vue `inject()` / global component failures)
    - `define: { "process.env.NODE_ENV": JSON.stringify("production") }` so Vite/Vue SSR output does not leave `process.env.NODE_ENV` references that would trip `scanner.ts`'s `no-process-env` rule
- **Per-Site Directory & Theme Config (`packages/core/src/interfaces/server.ts`):**
  - Add optional `themesDir?: string` to `StartServerOptions` (defaulting to `path.join(resolvedSiteDir, "themes")`).
  - `site/<site-id>/newsdify.config.json` specifies `"theme": "<theme-id>"` (defaulting to `"default"` if omitted).

---

## 10. Data Model Changes

**No new SQL tables or DDL migrations are introduced in `SPEC-003`.**

`SPEC-003` reads from the 14 PostgreSQL tables delivered by `SPEC-001` (Milestone `#1`) and populated by `SPEC-002` (Milestone `#2`):

| Table (`SPEC-001`) | Read Usage in `SPEC-003` |
| --- | --- |
| `redirects` | Checked first in `resolveUrl()` by `from_path` (`status_code` `301`/`302`, `to_path`). |
| `contents` | Queried strictly with `status = 'published'`: Home & Category paginated `article` lists (`ORDER BY published_at DESC NULLS LAST, created_at DESC`, limit `10`), `/article/:slug` (`type = 'article'`), `/:slug` (`type = 'page'`). Uses `body` (`text`, sanitized HTML) for `<NRichContent>`. |
| `terms` | Category lookup (`taxonomy = 'category'`, `slug = :slug`), site category navigation list, and article linked categories/tags. |
| `content_terms` | Joins published articles to categories/tags (`is_primary` for breadcrumb/primary category). |
| `media` | Resolves `contents.cover_media_id` and `terms.cover_media_id` into `{ url: "/uploads/<path>", alt, width, height }` for `<NImage>`. |
| `settings` | Optional site metadata fallback alongside `newsdify.config.json` (`site.name`, `site.domain`). |

---

## 11. API & Contract Changes

### 11.1 `@newsdify/ui` Exports (`packages/ui`)
All 8 components strictly match `/^N[A-Z][A-Za-z0-9]*$/` (enforced by `pnpm lint`):
- `NLink` (`to: string`, `external?: boolean`) — safe anchor stripping `javascript:` URLs.
- `NImage` (`src?: string`, `media?: { url, alt?, width?, height? }`, `alt?: string`, `width?: number`, `height?: number`, `loading?: "lazy" | "eager"`).
- `NRichContent` (`html: string`) — renders sanitized HTML inside a semantic wrapper.
- `NArticleList` (`articles: PublicArticleSummary[]`, scoped slot `#item="{ article }"`).
- `NCategoryList` (`categories: PublicTermSummary[]`).
- `NPagination` (`page: number`, `totalPages: number`, `basePath: string` → `?page=N` links).
- `NDate` (`date: string | Date`, `format?: "short" | "long"`) — semantic `<time :datetime="...">`.
- `NBreadcrumb` (`items: Array<{ label: string; to?: string }>`).
- Export `NEWSDIFY_UI_COMPONENTS` map for one-step global registration in `@newsdify/core` and `NEWSDIFY_PAGE_CONTEXT` injection symbol.

### 11.2 Theme Manifest (`theme.json`) & Bundle Contract (`dist/theme.mjs`)
```json
{
  "id": "default",
  "name": "Newsdify Default Theme",
  "version": "0.1.0",
  "entry": "dist/theme.mjs",
  "css": "dist/theme.css"
}
```
`dist/theme.mjs` default-exports:
```ts
export interface CompiledThemeModule {
  layout?: Component;
  templates: Record<string, Component>; // e.g. { index, home, category, article, page, "404" }
}
```

### 11.3 Public Theme Filter & Event Hooks (Unified `BaseHook<TInput, TOutput>` Model from `SPEC-002`)

| Hook Name | Kind | `TInput` → `TOutput` | When Fired / Used |
| --- | --- | --- | --- |
| `theme.template_hierarchy` | Filter | `{ candidates: string[], route: ResolvedPublicRoute }` → `{ candidates: string[], route }` | Before selecting the first matching template from `theme.templates` |
| `theme.page_context` | Filter | `PublicPageContext` → `PublicPageContext` | Before rendering the Vue 3 SSR app (allows plugins to enrich `site`/SEO metadata) |
| `theme.rendered` | Event | `{ pathname, kind, templateName, statusCode }` → `null` | After SSR HTML is rendered (isolated error handling, fire-and-forget) |

### 11.4 CLI (`@newsdify/cli`)
- Add subcommand:
  ```bash
  newsdify theme build <theme-dir> [--out <site/<site-id>/themes/<theme-id>>]
  ```
- Update default `--site` in `packages/cli/src/bin.ts` and root `package.json` `"dev"` script to `./site/default` (keeping `--site <any-dir>` flexible).

### 11.5 Public HTTP Routes (`ADR-003` Mount Order)
1. `/health`, `/ready`, `/api/admin/*` (System & Admin APIs)
2. Plugin API routes (`pluginRouter`)
3. `/uploads/*`, `/admin/assets/*`, `/admin` + `/admin/*` SPA fallback, `/themes/:themeId/*` (serves `dist/theme.css` with `X-Content-Type-Options: nosniff`)
4. Catch-all `GET *` public content route:
   - `GET /` (`?page=N`) → Home (`200`)
   - `GET /category/:slug` (`?page=N`) → Category archive (`200`, or `404` if unknown slug)
   - `GET /article/:slug` → Published article (`200`, or `404` if draft/unknown)
   - `GET /:slug` → Published page (`200`, or `404` if draft/unknown)
   - Matched `redirects` row → `301`/`302` `Location: <to_path>`

---

## 12. Security Considerations

- **Supply-Chain Scanning (`ADR-002`):** Every theme bundle (`dist/theme.mjs`) must pass `scanPluginSource()` before installation (`newsdify theme build`) and never run `npm install` or `.vue` compilation on hosting servers.
- **Open-Redirect Prevention:** `resolveUrl()` validates `redirects.to_path` — allowing relative `/...` paths (rejecting protocol-relative `//...`) or explicit `http://`/`https://` URLs, and blocking `javascript:` / `data:` targets.
- **XSS Prevention:**
  - SSR HTML shell strictly HTML-escapes `<title>`, `<meta>` tags, and stylesheet URLs.
  - `<NLink>` rejects `javascript:` and `data:` URLs (rendering safe `#` or plain text).
  - `<NRichContent>` renders `contents.body` (already sanitized on write in `SPEC-002`).
- **Static CSS Path Safety:** `/themes/:themeId/*` validates `themeId` (`^[a-z0-9-]+$`), restricts serving to `<themesDir>/<themeId>/dist/`, sets `X-Content-Type-Options: nosniff`, and prevents directory traversal.
- **Draft Content Isolation:** Public DB loaders strictly filter `WHERE status = 'published'` — unpublished drafts are never leaked on public URLs (`404`).
- **SSR Error Isolation:** Public catch-all wraps theme rendering in `try/catch` so a buggy theme returns a safe `500` HTML error page without crashing the Node.js host process.

---

## 13. Integration Points

- **`SPEC-001` (`packages/core/src/db/`):** Consumes Drizzle `schema` (`redirects`, `contents`, `terms`, `contentTerms`, `media`, `settings`) and `DatabaseConnection`.
- **`SPEC-002` (`packages/core/src/runtime.ts`, `packages/sdk`):** Integrates with `SPEC-002` `#7`'s `ADR-003` route mount ordering, `RESERVED_CORE_PREFIXES` (adding `/themes`), and unified `BaseHook<TInput, TOutput = null>` filter/event runtime (`applyFilters` / `emitEvent`).
- **`packages/ui` (`@newsdify/ui`):** Consumed by `@newsdify/core` (registered globally on per-request SSR apps) and externalized from `dist/theme.mjs` by `newsdify theme build`.
- **`packages/cli/src/scanner.ts` & `sdk-component-lint.ts`:** Reused directly by `newsdify theme build` and `pnpm lint` (which already includes `packages/ui`).

---

## 14. Observability Requirements

- **Startup log (`startWebsiteServer()`):** Include active `theme` ID and `themesDir` in the structured JSON boot log (`{ level: "info", msg: "Newsdify website runtime ready", ..., theme, themesDir }`).
- **Theme SSR error logging:** Log structured `error` entries (`{ level: "error", msg: "Theme SSR render failed", themeId, templateName, pathname }`) when a theme throws during rendering (without leaking stack traces to public HTTP clients).
- **Theme build CLI output:** Emit clear build/scan summary (`Built and verified theme bundle: ...`, CSS path, and install destination) or itemized scanner rule violations on failure.

---

## 15. Error Handling

- **404 Not Found:** Unmatched routes, unknown category slugs, or `draft` content return HTTP `404`, rendered via the theme's `404.vue` if present, or a clean core default 404 HTML page if absent.
- **500 Internal Server Error:** Theme SSR exceptions are caught in `try/catch`, logged via structured logger, and return a safe minimal `500` HTML response without crashing the process.
- **Invalid/Missing Theme on Boot:** If `newsdify.config.json` specifies a theme whose `theme.json` or `dist/theme.mjs` is missing/invalid when a themes directory is configured, log a clear error (or fail cleanly when explicitly configured) without breaking minimal DB-free/theme-free `createWebsiteRuntime()` unit tests.
- **Theme Build / Scanner Failure:** `newsdify theme build` exits `1` if `theme.json` is invalid, `templates/index.vue` is missing, Vite compilation fails, or `scanPluginSource()` reports any forbidden API.
- **No-DB Mode:** If `GET *` hits public routing when no PostgreSQL DB is attached to the runtime, return `503` (or clean fallback) without throwing unhandled promise rejections.

---

## 16. Testing Strategy

Follow TDD (`pnpm test` remains fast and runnable offline without PostgreSQL):

1. **Offline Unit & Component Tests (always run in `pnpm test`):**
   - **`@newsdify/ui` (`packages/ui/test/`):** SSR render tests (`renderToString`) for all 8 `N`-prefixed components (`NLink` blocking `javascript:`, `NImage`, `NRichContent`, `NArticleList`, `NCategoryList`, `NPagination`, `NDate`, `NBreadcrumb`); `pnpm lint` verifying zero `sdk-component-lint` findings.
   - **Template Hierarchy & Filter Seam (`packages/core/test/theme-hierarchy.test.ts`):** Verify exact fallback order for `home`, `category` (`category-<slug>` → `category` → `archive` → `index`), `article` (`article-<slug>` → `article` → `index`), `page` (`page-<slug>` → `page` → `index`), `404` (`404` → core fallback), and `theme.template_hierarchy` filter dynamically reordering/overriding selection.
   - **URL Pattern Matcher & SSR Renderer (`packages/core/test/theme-ssr.test.ts`):** Verify `path-to-regexp` matching (`/`, `/category/:slug`, `/article/:slug`, `/:slug`), open-redirect rejection (`//evil.com`, `javascript:`), zero-`<script>` `.vue` template rendering with `globalProperties` + global `N`-components, `<head>` HTML escaping, and SSR `try/catch` error isolation (`500`).
   - **Theme Build & Scanner (`packages/cli/test/theme-build.test.ts`):** Build a valid theme into a temp dir and verify `dist/theme.mjs` + `dist/theme.css` exist, `vue`/`@newsdify/ui` are externalized, and scanner passes; build a malicious theme importing `child_process` or `process.env` and verify build fails with scanner error.
2. **PostgreSQL Integration & E2E Tests (gated on `NEWSDIFY_TEST_DB_*`, verified via Docker Postgres):**
   - Seed published + draft articles, pages, categories, media, and a `301` redirect row into Docker Postgres.
   - Verify `GET /` (Home + `?page=2` pagination at 10/page), `GET /category/:slug`, `GET /article/:slug` (published `200`, draft `404`), `GET /:slug` (published page `200`), `GET <redirect>` (`301`), `GET /nonexistent` (`404` via `404.vue`), `GET /themes/default/theme.css` (`200` + `nosniff`), and that `/health`, `/ready`, `/api/admin/*`, `/admin/*`, and `/plugins/commerce/*` remain unaffected.

---

## 17. Architecture Notes

- **5-Slice Decomposition & Immediate Parallelism:**
  - **Slices 1, 2, and 3** (`@newsdify/ui`, pure `resolveTemplate()`/`renderThemePage()`, and `newsdify theme build` + `themes/default` + `site/default/`) have **zero dependency** on `SPEC-001` or `SPEC-002` and can run immediately in parallel!
  - **Slice 4** (PostgreSQL public loaders + `resolveUrl()`) depends on `SPEC-001` (`#1`, `#2`, `#4`) + Slice 2.
  - **Slice 5** (Runtime theme loader, `/themes/:themeId/*`, catch-all `GET *`, E2E & docs) depends on `SPEC-002` (`#7`) + Slices 3 & 4.
- **Single Vue Instance Guarantee:** Externalizing `vue` and `@newsdify/ui` from `dist/theme.mjs` guarantees that `@newsdify/core`'s `createSSRApp` and the compiled theme templates share the exact same Vue runtime instance.
- **Zero-`<script>` Designer Ergonomics:** Populating `app.config.globalProperties` on each per-request `createSSRApp` lets `<template>`-only SFCs reference `{{ article.title }}` and `<NLink>` directly without `<script setup>`, while `app.provide()` + props also support `<script setup>` themes.
- **Canonical Docs Path:** Stored repo-local at `docs/specs/SPEC-003-public-site-vue-themes-and-ui-sdk.md` per founder override.

---

## 18. Acceptance Criteria

- **AC-1 (`@newsdify/ui` 8 Components & Lint):** `packages/ui` (`@newsdify/ui`) exports SSR-ready `<NLink>` (blocking `javascript:` URLs), `<NImage>`, `<NRichContent>`, `<NArticleList>`, `<NCategoryList>`, `<NPagination>`, `<NDate>`, and `<NBreadcrumb>`; `pnpm lint` passes with zero findings on `packages/ui`; `@newsdify/sdk` remains zero-dependency.
- **AC-2 (Dynamic Filter-Ready Template Hierarchy):** Pure `resolveTemplate()` implements the exact founder-confirmed hierarchy (no `single-` prefix: `home` → `index`; `<taxonomy>-<slug>` → `<taxonomy>` → `archive` → `index`; `<type>-<slug>` → `<type>` → `index`; `404` → core fallback; optional `Layout.vue`) and applies the `theme.template_hierarchy` filter hook before selecting the template.
- **AC-3 (Pure Vue 3 SSR Renderer & Zero-`<script>` Ergonomics):** `renderThemePage()` creates a per-request `createSSRApp`, globally registers all 8 `@newsdify/ui` components, exposes `site`/`article`/`page`/`articles`/`category`/`categories`/`pagination`/`route` to zero-`<script>` `.vue` templates (and `<script setup>` via `provide`/props), renders pure SSR HTML + `<link rel="stylesheet" href="/themes/<id>/theme.css">` (zero client JS), strictly escapes `<head>` metadata, and isolates SSR exceptions (`500`).
- **AC-4 (`newsdify theme build` & `ADR-002` Scanner):** `newsdify theme build <theme-dir> [--out <dir>]` validates `theme.json` + `templates/index.vue`, compiles `Layout.vue` + `templates/*.vue` into `dist/theme.mjs` (externalizing `vue` & `@newsdify/ui`, setting `NODE_ENV="production"`) + `dist/theme.css` (`ssrEmitAssets: true`, `cssCodeSplit: false`), runs `scanPluginSource()` (failing on forbidden APIs), and installs artifacts into `--out`.
- **AC-5 (Official Default Theme & `site/default/` Layout):** `themes/default/` provides clean, responsive `Layout.vue` + `templates/{index,home,category,article,page,404}.vue` using `@newsdify/ui`, builds and installs cleanly into `site/default/themes/default/`; repo sample site is migrated to `site/default/` with `pnpm dev` and default `--site` updated to `./site/default` while `--site <any-dir>` stays flexible.
- **AC-6 (Core `resolveUrl()`, Redirects & Published-Only DB Loaders):** `resolveUrl()` checks `redirects` (`301`/`302`, blocking open/unsafe redirects) first, then matches `/` (`?page=N`, 10/page), `/category/:slug` (`?page=N`, 10/page), `/article/:slug`, `/:slug`, and `not_found` (`404`) via `path-to-regexp`, querying strictly `status = 'published'` content (`draft` returns `404`).
- **AC-7 (Runtime Integration, `/themes/:themeId/*` & `ADR-003` Mount Order):** `startWebsiteServer()` loads the configured theme from `themesDir`, reserves `/themes` alongside core prefixes, serves `/themes/:themeId/*` CSS with `X-Content-Type-Options: nosniff` + path-traversal guards, mounts catch-all `GET *` strictly last per `ADR-003`, and fires `theme.page_context` filter + `theme.rendered` event (`TOutput = null`).
- **AC-8 (Full Verification & Documentation):** `pnpm build`, `pnpm test` (offline unit suite), and `pnpm lint` pass; Docker PostgreSQL E2E tests verify Home, Category, Article, Page, `301` redirect, `404`, draft hiding, pagination, and `/themes/default/theme.css`; `README.md` and `AGENTS.md` document `site/<site-id>/` and `newsdify theme build`.

---

## 19. Rollout and Rollback Plan

### Rollout (5 Sequenced Slices)
1. **Slice 1 (`packages/ui`):** `@newsdify/ui` 8 `N`-prefixed Vue 3 SSR components + unit tests + `pnpm lint`. *(No dependencies — parallelizable with `SPEC-001` & `SPEC-002`)*
2. **Slice 2 (`packages/core`):** Pure `resolveTemplate()` (with `theme.template_hierarchy` filter seam), `path-to-regexp` URL pattern matcher, HTML shell escaper, and Vue 3 SSR renderer (`renderThemePage()`). *(Depends on Slice 1 — parallelizable with `SPEC-001`, `SPEC-002`, and Slice 3)*
3. **Slice 3 (`packages/cli` + `themes/default` + `site/default/`):** `newsdify theme build` (Vite SSR + CSS + `ADR-002` scanner), `site/default/` migration, and official `themes/default/` theme. *(Depends on Slice 1 — parallelizable with Slice 2)*
4. **Slice 4 (`packages/core`):** PostgreSQL public data loaders & `resolveUrl()` (`redirects` + published `contents`/`terms`/`media` queries + 10/page pagination). *(Depends on `SPEC-001` `#1`, `#2`, `#4` + Slice 2)*
5. **Slice 5 (`packages/core` + docs):** Runtime theme loader, `/themes/:themeId/*` CSS serving, catch-all `GET *` route in `ADR-003` order, `theme.page_context`/`theme.rendered` hooks, E2E integration tests, and `README.md`/`AGENTS.md` docs. *(Depends on `SPEC-002` `#7` + Slices 3 & 4)*

### Rollback Plan
- **Application rollback:** `SPEC-003` introduces zero database DDL changes. Rolling back `@newsdify/core`, `@newsdify/cli`, and `@newsdify/ui` cleanly removes public SSR routes without affecting PostgreSQL data, Admin APIs, or uploaded media.
- **Theme rollback:** Switching `"theme"` in `site/<site-id>/newsdify.config.json` and performing a graceful process reload (`ADR-001`) rolls back a theme without altering URLs or database records.

---

## 20. Open Decisions

**None.** Zero planning-blocking open decisions remain. All scope boundaries (`site/<site-id>/` layout, `site/default/` sample migration, dynamic filter-ready template hierarchy with no `single-` prefix, pure Vue 3 SSR + extracted `dist/theme.css` for v1, 8 `@newsdify/ui` components, `10`/page pagination, default URLs `/`, `/category/:slug`, `/article/:slug`, `/:slug` + `redirects` lookup, and `ADR-002`/`ADR-003` guardrails) have been confirmed by the founder.
