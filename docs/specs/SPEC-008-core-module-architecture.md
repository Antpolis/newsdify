---
id: SPEC-008
title: Core Module Architecture
status: Approved (Business & Technical Sections Complete)
owner: strategist (Business Sections) / tech-lead (Technical Sections)
repo: Antpolis/newsdify
milestone: "https://github.com/Antpolis/newsdify/milestone/8"
created: 2026-12-30
updated: 2026-12-30
sources_of_truth:
  - docs/architecture/index.md
  - docs/architecture/data-architecture.md
  - docs/adr/ADR-001-in-process-plugin-architecture.md
  - docs/adr/ADR-002-plugin-packaging-and-supply-chain-security.md
  - docs/adr/ADR-003-controlled-routing-and-vue-themes.md
  - AGENTS.md
---

# SPEC-008: Core Module Architecture

## 1. Business Sections (Strategist)

### Problem Statement
In traditional CMS platforms like WordPress, essential publishing capabilities such as SEO and multi-language support are not built into the platform — site owners must discover, install, configure, and maintain third-party plugins just to cover table-stakes publishing needs. In Newsdify, external plugins (`site/plugins/<id>`) are intentionally restricted to the zero-dependency `@newsdify/sdk` boundary, pre-bundled ESM distribution, and scoped `plugin_records` storage. They cannot access core repositories, Drizzle schemas, Admin SPA views, root-level public routes (such as `/sitemap.xml` or `/robots.txt`), or SSR `<head>`/`<html>` rendering pipelines.

Without a first-party **Core Module Architecture**, Newsdify faces a lose-lose choice when building essential first-party capabilities like SEO and Multi-Lang: either hardcode every feature directly into monolithic core runtime files (creating tight coupling and forcing every site to carry every feature), or weaken external plugin boundaries to give third-party plugins unsafe internal access.

This matters now because Built-in SEO and Built-in Multi-Lang are the immediate next product capabilities on the roadmap. Establishing the Core Module foundation first gives both modules a clean, reusable, and predictable home inside `@newsdify/core` without duplicating wiring or compromising the external plugin model.

### Business Value
- **Zero-install first-party capabilities:** Site owners get modular, built-in capabilities (starting with SEO and Multi-Lang in follow-up specs) compiled directly with `@newsdify/core`, eliminating third-party plugin installation friction and version drift.
- **Clean per-site control for both developers and operators:** Infrastructure/Git-managed sites can lock module activation declaratively in `newsdify.config.json`, while non-technical administrators can toggle unlocked modules directly in Admin Settings without code changes or server restarts.
- **Safe separation between internal modules and external plugins:** First-party modules gain direct access to `@newsdify/core` internals and core extension points while external third-party plugins remain strictly sandboxed to `@newsdify/sdk`.
- **Accelerated roadmap delivery:** Unblocks both the **Built-in SEO Module** (follow-up Spec 2) and **Built-in Multi-Lang Module** (follow-up Spec 3) with a shared registration, lifecycle, activation, routing, SSR hook, and Admin UI extension contract.

### Success Metrics
Delivery of `SPEC-008` is successful when all of the following are verifiably true at spec completion:

1. **100% deterministic module activation precedence:** Automated tests verify all activation states (`newsdify.config.json` explicit `true`/`false` overrides Admin Settings and locks toggles with `409 Conflict`; `undefined`/`null` delegates to Admin Settings `settings` table under `namespace: "modules"`; unset defaults to `false`).
2. **Starter config readiness:** The starter/default `newsdify.config.json` ships with a `modules` section with `seo` explicitly set to `true`, while all modules default to `false` when unconfigured.
3. **Full core extension surface verified:** At least one internal test/reference module verifies all required core extension points end-to-end — direct `@newsdify/core` internal imports, dynamic enable/disable gating without server restart, root public routes (with `site/public/*` static files taking precedence), module Admin API routes, SSR `<head>`/`<html>`/`UiContext` filter hooks, and Admin UI module registration (`packages/core/src/ui/modules/<id>/`).
4. **Admin Settings Module Management UI live:** Administrators can view all registered core modules, see whether each is enabled or locked by `newsdify.config.json`, and toggle unlocked modules in Admin Settings with immediate effect.
5. **Zero architectural regressions:** `pnpm lint`, `pnpm build`, and `pnpm test` pass with zero `packages/` boundary violations (`core`, `cli`, `sdk` only) and zero `core → sdk` imports.

### Goals
1. **Define the Core Module model and repository layout:** Establish `packages/core/src/modules/<id>/` for backend module code (compiled directly with `@newsdify/core`) and `packages/core/src/ui/modules/<id>/` for module Admin UI components, backed by a static module registry.
2. **Enable elevated internal permissions cleanly:** Allow core modules to directly import `@newsdify/core` internals (repositories, services, hooks, Drizzle schemas, utilities) while keeping external plugins bound to `@newsdify/sdk`.
3. **Implement deterministic per-site module activation and locking:** Support activation precedence `newsdify.config.json` > Admin Settings (`settings` table, `namespace: "modules"`) > default `false`, with no per-module `defaultEnabled` flag; treat `undefined`/`null` in `newsdify.config.json` as Admin-toggleable and explicit `true`/`false` as config-locked (read-only in Admin UI, `409 Conflict` on API toggle).
4. **Configure starter defaults:** Include a `modules` section in the starter/default `newsdify.config.json` with `seo` enabled (`true`) so new sites start with SEO active by configuration while the module system itself remains strictly opt-in (`false` by default).
5. **Expose required core extension points for modules:** Provide clean extension points for root-level public routes (with `site/public/*` static files taking precedence over dynamic module root routes), module Admin API routes, SSR `<html lang>`/`<head>`/`UiContext` hooks, and Admin UI module navigation/settings/editor slots.
6. **Provide Admin Settings UI & API for module management:** Allow authorized administrators to inspect module status, lock state, and toggle unlocked modules with live runtime effect.

### Non-Goals
- **Built-in SEO Module implementation:** All Yoast-inspired SEO features (per-content/term SEO panels, global SEO settings, dynamic `/sitemap.xml` and `/robots.txt`, enhanced JSON-LD, Redirects UI) are explicitly out of scope and will be specified and delivered in **Spec 2 (Built-in SEO Module)**.
- **Built-in Multi-Lang Module implementation:** All localization features (path-prefix routing, separate content/term records with a `locale` field, translation linking, theme `hreflang`/locale switching, and Admin UI localization) are explicitly out of scope and will be specified and delivered in **Spec 3 (Built-in Multi-Lang Module)**.
- **Dynamic runtime loading or third-party module marketplace:** Core modules are first-party and compiled into `@newsdify/core`; third-party extensions continue to use the external plugin system (`site/plugins/<id>` via `@newsdify/sdk`).
- **Expanding external plugin permissions:** External plugins do not receive elevated internal imports, root public route overrides, or direct database access as part of this spec.
- **Userspace sandbox isolation:** Out of scope per `AGENTS.md` (not an MVP gate).

### Stakeholders
| Stakeholder | Role / Authority | Primary Need from SPEC-008 |
| --- | --- | --- |
| **Founder / Product Owner** | Final approver & primary platform architect | Clean, WordPress-better core module foundation that unblocks SEO and Multi-Lang without bloating core or breaking architectural boundaries. |
| **Site Administrators / Publishers** | Primary Admin UI users | Clear visibility and one-click control over optional core modules in Admin Settings, with transparent read-only indicators when managed by config. |
| **Site Developers / DevOps** | Configure & deploy Newsdify sites | Declarative, version-controlled module activation via `newsdify.config.json` that reliably overrides Admin UI state and respects `site/public/*` static overrides. |
| **Engineering (Tech-Lead, Builder, Reviewer)** | Spec authors, implementers, and verifiers | Unambiguous module contract, lifecycle, activation precedence, and extension points ready to support Spec 2 (SEO) and Spec 3 (Multi-Lang). |

### Constraints
- **3-Package Boundary (`AGENTS.md` & ESLint `newsdify/packages-allowed-dirs`):** Only `packages/core`, `packages/cli`, and `packages/sdk` may exist under `packages/`. Core modules must live inside `packages/core/src/modules/<id>/` and compile with `@newsdify/core`. `core` must never import `@newsdify/sdk` or `@newsdify/cli`.
- **Admin UI Boundary (`AGENTS.md` & `vite.ui.config.ts`):** All Admin UI code must live under `packages/core/src/ui/`. Module Admin UI views and panels must reside in `packages/core/src/ui/modules/<id>/`.
- **Bundle-Safe Registration:** `@newsdify/core` is bundled by Vite into a single ESM entrypoint (`dist/index.js`), so core module discovery cannot rely on runtime filesystem scanning of `src/modules/`.
- **Route Precedence (`ADR-003` & Founder Decision):** Reserved core prefixes (`/api`, `/admin`, `/themes`, `/uploads`) retain highest priority, and `site/public/*` static files must take precedence over dynamic module root routes.
- **Data & Service Conventions (`AGENTS.md`):** PostgreSQL via Drizzle ORM only (no SQL `ENUM`s or `DEFAULT`s), repositories under `packages/core/src/repo/`, services under `packages/core/src/service/`, and existing `ConfigService` precedence (`db > const > env`) must not be broken globally.
- **Solo-Founder / Lean Team Scope:** Keep the architecture minimal, composable, and strictly bounded to what Spec 2 (SEO) and Spec 3 (Multi-Lang) actually require — no speculative abstractions or plugin marketplace infrastructure.

---

## 2. Technical Sections (Tech-Lead)

### Functional Requirements

1. **FR-1 — First-Party Core Module Layout & Static Registry:**
   - Backend core modules live under `packages/core/src/modules/<id>/` and are compiled directly into `@newsdify/core` (`dist/index.js`).
   - Built-in modules are registered explicitly via a static registry (`packages/core/src/modules/index.ts` exporting `BUILT_IN_MODULES: readonly CoreModuleDefinition[]`) — no runtime filesystem scanning of `src/modules/`.
   - Module Admin UI components, routes, and panels live under `packages/core/src/ui/modules/<id>/` and register via a static UI registry (`packages/core/src/ui/modules/index.ts`).
2. **FR-2 — Elevated Internal Permissions:**
   - Core modules may directly import `@newsdify/core` internals (repositories, Drizzle schemas, services, hooks, utilities, DTOs) without going through `@newsdify/sdk`.
   - Core modules must never import `@newsdify/sdk` or `@newsdify/cli` (enforced by existing ESLint `no-restricted-imports`).
3. **FR-3 — Deterministic Per-Site Activation Precedence & Locking:**
   - Every core module defaults to disabled (`false`) when unconfigured. There is **no** per-module `defaultEnabled` property on `CoreModuleDefinition`.
   - Activation state is resolved with strict precedence:
     1. `newsdify.config.json` → `modules.<id>.enabled` when explicitly a boolean (`true` or `false`): overrides Admin Settings, marks the module as `source: "config"` and `lockedByConfig: true`, renders the Admin UI toggle read-only, and causes `PATCH /api/admin/modules/:id` to return `409 Conflict`.
     2. Admin Settings (`settings` table, `namespace: "modules"`, key `<id>.enabled` boolean) when `newsdify.config.json` omits `modules.<id>.enabled` or sets it to `undefined`/`null`: marks the module as `source: "settings"` and `lockedByConfig: false`.
     3. Default fallback `false` when neither config nor Admin Settings specifies a boolean: marks the module as `source: "default"` and `lockedByConfig: false`.
   - The starter `site/newsdify.config.json` includes `"modules": { "seo": { "enabled": true } }` so newly initialized sites start with SEO enabled by configuration while the module engine itself remains strictly opt-in (`false` by default).
4. **FR-4 — Live Runtime Enable/Disable Gating (No Server Restart):**
   - All built-in modules are initialized once at server boot, and every module-contributed route, event listener, filter handler, public middleware, and Admin API sub-route is dynamically gated via an in-memory `moduleManager.isModuleEnabled(id)` check.
   - Toggling an unlocked module via `PATCH /api/admin/modules/:id` immediately updates the in-memory cache and persists to PostgreSQL so public routes, Admin APIs, SSR hooks, and Admin UI panels take effect without restarting the Node.js process.
5. **FR-5 — Core Extension Points for Modules:**
   - **Root Public Routes:** Modules can register root-level public HTTP routes (e.g., `/sitemap.xml`, `/robots.txt`) on a dedicated `modulePublicRouter`. Reserved core prefixes (`/health`, `/ready`, `/api/admin`, `/api/auth`, `/admin`, `/uploads`, `/themes`) are forbidden. `site/public/*` static files take precedence over dynamic module root routes.
   - **Module Admin API Routes:** Modules can register authenticated Admin API routes under `/api/admin/modules/<id>/*` automatically protected by `requireAdminAuth`, `verifyCsrfRequest` (for state-changing HTTP methods), role checks, and live `isModuleEnabled(id)` gating.
   - **Public SSR & Context Filter Hooks:** Core exposes filter hooks across the public SSR pipeline (`public.context.resolved`, `public.seo.meta`, `public.json_ld`, `public.head.tags`, `public.html.lang`) so modules can augment `UiContext`, SEO metadata, JSON-LD, `<head>`/`<body>` tags, and `<html lang="...">`.
   - **Admin UI Module Slots:** The Admin SPA exposes a module UI registry supporting navigation items, module routes (`/admin/modules/<id>/*`), Settings panels, Content Editor panels (`ContentEditorView.vue`), and Term Editor panels (`TermsView.vue`), shown only when the owning module is enabled.
6. **FR-6 — Admin Settings Module Management UI:**
   - Administrators can view all registered core modules in Admin Settings (`/admin/settings`), including name, description, ID, enabled status, and activation source (`config`, `settings`, or `default`).
   - Unlocked modules provide an interactive toggle backed by `PATCH /api/admin/modules/:id`; config-locked modules display a disabled toggle with a `"Managed by newsdify.config.json"` indicator.

### Technical Requirements

1. **TR-1 — Core Module Interfaces (`packages/core/src/interfaces/module.ts`):**
   - `ModuleConfigEntry`: `{ enabled?: boolean | null; [key: string]: unknown }`.
   - `SiteConfig` (`packages/core/src/interfaces/server.ts`): add optional `modules?: Record<string, ModuleConfigEntry>`.
   - `ModuleActivationSource`: `"config" | "settings" | "default"`.
   - `CoreModuleState`: `{ id: string; name: string; description: string; version: string; enabled: boolean; source: ModuleActivationSource; lockedByConfig: boolean }`.
   - `CoreModuleDefinition`: `{ id: string; name: string; description: string; version: string; setup(ctx: CoreModuleContext): void | Promise<void> }` (strictly no `defaultEnabled` field; `id` must match `/^[a-z0-9-]+$/`).
   - `CoreModuleContext`: `{ moduleId: string; db?: NewsdifyDatabase; siteConfig: SiteConfig; moduleConfig: Record<string, unknown>; isEnabled: () => boolean; events: ...; filters: ...; publicRoutes: { get, post, use }; adminRoutes: { get, post, put, patch, delete }; publicMiddlewares: { use }; services: { register, get }; logger: { info, warn, error } }`.
2. **TR-2 — ModuleManager (`packages/core/src/modules/module-manager.ts`):**
   - Pure, testable class owning static module definitions, `SiteConfig.modules`, optional `SettingsRepository` (when DB is configured), and an in-memory `Map<string, CoreModuleState>`.
   - Methods: `loadFromDatabase(): Promise<void>`, `isModuleEnabled(id: string): boolean`, `getModuleState(id: string): CoreModuleState | undefined`, `listModules(): CoreModuleState[]`, `setModuleEnabled(id: string, enabled: boolean): Promise<CoreModuleState>`.
   - When DB is absent (e.g., headless/unit runtime without PostgreSQL), `loadFromDatabase()` is a no-op and `setModuleEnabled()` fails cleanly with a service-unavailable error if persistence is required.
   - `WebsiteRuntimeOptions` accepts an optional `extraModules?: readonly CoreModuleDefinition[]` so automated tests can inject reference/fixture modules without polluting production `BUILT_IN_MODULES`.
3. **TR-3 — Express Mounting Order (`packages/core/src/runtime.ts`):**
   - Preserve exact precedence from highest to lowest:
     1. `/uploads` static files
     2. Reserved core Ts.ED API routes (`/health`, `/ready`, `/api/auth/*`, `/api/admin/*`) — including `ModulesController` (`GET /api/admin/modules`, `PATCH /api/admin/modules/:id`)
     3. `moduleAdminRouter` mounted at `/api/admin/modules` (for `/api/admin/modules/:moduleId/*` sub-routes), before the `/api/admin` JSON 404 catch-all
     4. `/api/admin` and `/api/auth` JSON 404 catch-alls
     5. `/admin` SPA static assets and history fallback
     6. External `pluginRouter`
     7. `/themes/:themeId` static assets
     8. `site/public/*` static files (`express.static` with `index: false, fallthrough: true`)
     9. `modulePublicRouter` (root-level dynamic module routes, gated by `isModuleEnabled(id)`)
     10. 5-stage public SSR middleware pipeline (`resolveContext` → `redirect` → `privateRouteGuard` → `pluginPublicMiddlewareRunner` → `resolveTemplate`)
4. **TR-4 — SSR Filter Hooks (`packages/core/src/theme/ssr.ts` & middlewares):**
   - `resolve-context.middleware.ts`: run `applyFilters("public.context.resolved", ctx)` after resolving `req.uiContext`.
   - `resolve-template.middleware.ts` / `ssr.ts`:
     - Run `applyFilters("public.seo.meta", { seo: ctx.seo, ctx })` before HTML shell generation.
     - Run `applyFilters("public.json_ld", { jsonLd: buildJsonLd(ctx), ctx })` before serializing `<script type="application/ld+json">`.
     - Run `applyFilters("public.head.tags", { tags: [], ctx })` and push returned `HeadTag[]` into `headCollector`.
     - Run `applyFilters("public.html.lang", { lang: "en", ctx })` (fallback `"en"`, escaped via `escapeHtml`) for `<html lang="...">` in `buildHtmlShell`, `buildDefault404Html`, and `buildSafe500Html`.
5. **TR-5 — Admin UI Module Registry (`packages/core/src/ui/modules/`):**
   - Export `AdminUiModuleDefinition` (`id`, `navItems?`, `routes?`, `settingsPanels?`, `contentEditorPanels?`, `termEditorPanels?`) and static `ADMIN_UI_MODULES` array.
   - Maintain a reactive module store (`packages/core/src/ui/modules/store.ts`) hydrated via `GET /api/admin/modules` after login/session load and updated immediately after `PATCH /api/admin/modules/:id`.
6. **TR-6 — Build & Lint Compliance:**
   - All new files must pass `pnpm lint` (ESLint `newsdify/packages-allowed-dirs`, `no-restricted-imports`, naming conventions), `pnpm build` (Vite bundle for `@newsdify/core` + `vite.ui.config.ts` for Admin SPA), and `pnpm test`.

### Data Model Changes

- **No schema migrations or new tables are required for `SPEC-008`.**
- Module activation overrides managed via Admin Settings are persisted in the existing PostgreSQL `settings` table (`packages/core/src/db/schema/settings.schema.ts`) via `SettingsRepository` under:
  - `namespace`: `"modules"`
  - `data` (JSONB): `{ "<moduleId>": { "enabled": true | false } }`
- Existing `settings` rows (such as `namespace: "site"`) are untouched.
- Future modules that need dedicated tables or columns (e.g., `SPEC-009` / Multi-Lang `locale` & `translationGroupId`) will introduce their own Drizzle migrations in their respective specs.

### API Changes

All new Admin API endpoints live under `/api/admin/modules` and follow existing Newsdify Admin API conventions (`requireAdminAuth`, `verifyCsrfRequest`, JSON error payloads):

1. **`GET /api/admin/modules`**
   - **Auth:** Authenticated Admin session (`admin` or `editor` role). Returns `401 Unauthorized` if unauthenticated, `403 Forbidden` for `author` or unknown roles.
   - **Response (`200 OK`):**
     ```json
     {
       "modules": [
         {
           "id": "seo",
           "name": "SEO",
           "description": "Built-in search engine optimization",
           "version": "1.0.0",
           "enabled": true,
           "source": "config",
           "lockedByConfig": true
         }
       ]
     }
     ```
2. **`PATCH /api/admin/modules/:id`**
   - **Auth & CSRF:** Requires valid CSRF token (`verifyCsrfRequest` → `403` on failure), authenticated session (`401`), and `admin` role (`403` for `editor`/`author`).
   - **Request Body:** `{ "enabled": boolean }` (`400 Bad Request` if `enabled` is not a strict boolean).
   - **Responses:**
     - `200 OK`: Updated `CoreModuleState` object.
     - `400 Bad Request`: `{ "error": "enabled must be a boolean" }`.
     - `404 Not Found`: `{ "error": "Module not found", "moduleId": "<id>" }`.
     - `409 Conflict`: `{ "error": "Module activation is locked by newsdify.config.json", "code": "MODULE_LOCKED_BY_CONFIG", "moduleId": "<id>" }`.
     - `503 Service Unavailable`: `{ "error": "Database unavailable" }` (if persistence is attempted without a DB connection).
3. **Module-Owned Admin Sub-Routes (`/api/admin/modules/:moduleId/*`)**
   - Registered by core modules via `ctx.adminRoutes.*`.
   - Automatically wrapped by core middleware enforcing: `verifyCsrfRequest` on mutating methods (`POST`, `PUT`, `PATCH`, `DELETE`), `requireAdminAuth`, role authorization (default `admin` | `editor`, customizable per route), and live `isModuleEnabled(moduleId)` check (returns `404 Not Found` when disabled).
4. **Breaking Changes:** None. Existing `/api/admin/settings`, `/api/admin/*`, `/api/auth/*`, and external plugin routes remain unchanged.

### Security Considerations

1. **Privilege Separation (RBAC):**
   - Viewing module states (`GET /api/admin/modules`) is allowed for `admin` and `editor` roles (consistent with `SettingsController`).
   - Toggling core modules (`PATCH /api/admin/modules/:id`) is restricted strictly to the `admin` role (`403 Forbidden` for `editor` and `author`), because enabling/disabling core modules alters site-wide routing and SSR behavior.
2. **CSRF Protection:**
   - `PATCH /api/admin/modules/:id` and all mutating module Admin API routes (`POST`/`PUT`/`PATCH`/`DELETE` under `/api/admin/modules/:moduleId/*`) enforce `verifyCsrfRequest`.
3. **Config-Lock Integrity:**
   - `newsdify.config.json` is server-side configuration owned by the site operator/DevOps. When `modules.<id>.enabled` is an explicit boolean, Admin UI users (even `admin`) cannot bypass it via API (`409 Conflict`).
4. **Reserved Route Protection:**
   - `ctx.publicRoutes` rejects any route matching `RESERVED_CORE_PREFIXES` (`/health`, `/ready`, `/api/admin`, `/api/auth`, `/admin`, `/uploads`, `/themes`) at setup time to prevent modules from hijacking auth, admin, health, or static asset routes.
5. **External Plugin Boundary Preserved:**
   - External plugins (`site/plugins/<id>`) continue to use `@newsdify/sdk` only and gain zero access to `CoreModuleContext`, `ModuleManager`, Drizzle DB, or root public routes.
6. **Secrets Handling & XSS Prevention:**
   - `captureAndStripSecrets()` continues to run before any plugin or module boot. Never log DB credentials, session tokens, or secrets.
   - `<html lang="...">` and all `UiSeoMeta` values injected via SSR filters are escaped with `escapeHtml()`; JSON-LD escapes `<` as `\u003c`.

### Integration Points

1. **`startWebsiteServer` (`packages/core/src/server.ts`) & `createWebsiteRuntime` (`packages/core/src/runtime.ts`):**
   - Passes `siteConfig` and `db` into `ModuleManager`, loads persisted DB module states before `listen()`, and boots registered modules.
   - Failure behavior: If a single module's `setup()` throws, the error is logged and recorded in `runtime.moduleErrors`, and the module is marked disabled/failed without crashing core boot (fail-isolated).
2. **`SettingsRepository` (`packages/core/src/repo/settings.repo.ts`):**
   - Used by `ModuleManager` to read/write `namespace: "modules"`.
   - Failure behavior: If DB read fails during boot, log structured error and fall back to config/default (`false`) rather than hanging startup; if DB write fails on `PATCH`, return `500` and do **not** mutate in-memory state (preserving consistency).
3. **`TsedServer` (`packages/core/src/TsedServer.ts`):**
   - Mounts `ModulesController` alongside `SettingsController`.
4. **Public SSR Middleware Pipeline (`packages/core/src/theme/`):**
   - Invokes `applyFilters` at `public.context.resolved`, `public.seo.meta`, `public.json_ld`, `public.head.tags`, and `public.html.lang`.
   - Failure behavior: If a module filter throws, `applyFilters` catches it, records it in `moduleErrors`, logs a structured error, and continues with the previous valid value so SSR never 500s due to a faulty module filter.
5. **Admin Vue SPA (`packages/core/src/ui/`):**
   - Integrates with `App.vue`, `router.ts`, `SettingsView.vue`, `ContentEditorView.vue`, and `TermsView.vue`.
   - Failure behavior: If `GET /api/admin/modules` fails, core Admin views continue working normally and Settings displays an inline error alert.

### Observability Requirements

1. **Structured JSON Logging (via existing `runtime.ts` logger):**
   - Emit `info` log on server boot listing registered core modules with their resolved `{ id, enabled, source, lockedByConfig }`.
   - Emit `info` log on `PATCH /api/admin/modules/:id` recording `{ moduleId, previousEnabled, nextEnabled, actorUserId }`.
   - Emit `warn` log when a `409 Conflict` toggle attempt occurs on a config-locked module (`{ moduleId, actorUserId }`).
   - Emit `error` log with `{ moduleId, phase: "setup" | "event" | "filter" | "route" | "publicMiddleware", target, error }` whenever a module callback throws.
2. **Runtime Diagnostics:**
   - Expose `runtime.moduleErrors: CoreModuleErrorRecord[]` (parallel to `runtime.pluginErrors`) for programmatic inspection and test assertions.
   - Expose `runtime.moduleManager` on `WebsiteRuntime` so health/diagnostics or tests can inspect active modules.
3. **Metrics / Tracing:** Not applicable for MVP (Newsdify currently uses structured JSON stdout logs without an OpenTelemetry/Prometheus collector; structured logs provide the baseline signal).

### Error Handling

| Failure Mode | HTTP Status / Surface | Behavior & Recovery |
| --- | --- | --- |
| Unknown module ID on toggle | `404 Not Found` | Return `{ error: "Module not found", moduleId }`. |
| Toggle on config-locked module | `409 Conflict` | Return `{ error: "Module activation is locked by newsdify.config.json", code: "MODULE_LOCKED_BY_CONFIG", moduleId }`; UI keeps toggle disabled and shows alert if invoked directly. |
| Invalid `PATCH` payload (`enabled` not boolean) | `400 Bad Request` | Return `{ error: "enabled must be a boolean" }`. |
| Unauthorized / non-admin toggle | `401` / `403` | Standard `requireAdminAuth` / RBAC / CSRF JSON error; no state mutation. |
| Disabled module Admin sub-route or root public route | `404` / `next()` | Admin sub-route returns `404 Not Found`; public route calls `next()` so SSR/404 handles the path cleanly. |
| Module `setup()` throws at boot | Logged + isolated | Record in `moduleErrors`, log structured error, keep core runtime healthy. |
| Module event/filter/middleware throws at request time | Logged + isolated | Record in `moduleErrors`, skip failing handler, continue pipeline with safe fallback value. |
| Module route handler throws | `500 Internal Server Error` | Record in `moduleErrors`, log error, return safe JSON `{ error: "Module route error", moduleId }` without stack traces. |
| DB write fails on `PATCH /api/admin/modules/:id` | `500 Internal Server Error` | Do not update in-memory cache; return safe error so UI reverts toggle state and displays alert. |

### Testing Strategy

All implementation follows Newsdify's TDD workflow (failing test per acceptance criterion first, minimal implementation, refactor green):

1. **Unit Tests (`packages/core/test/`):**
   - `ModuleManager` activation precedence matrix (`config true/false`, `config undefined/null` + DB `true/false`, unset default `false`, `lockedByConfig`, `ModuleLockedError`, `ModuleNotFoundError`, DB persistence failure rollback).
   - Reserved core prefix rejection for `publicRoutes`.
   - SSR filter hooks (`public.context.resolved`, `public.seo.meta`, `public.json_ld`, `public.head.tags`, `public.html.lang`) including HTML escaping and error fallback.
2. **Integration Tests (`packages/core/test/`):**
   - Reference test module fixture (`packages/core/test/fixtures/reference-module.ts`) injected via `extraModules` verifying:
     - Direct `@newsdify/core` internal imports.
     - `GET /api/admin/modules` and `PATCH /api/admin/modules/:id` (auth, RBAC, CSRF, `400`, `404`, `409`, `200`).
     - Live enable/disable gating without server restart across public root routes, module Admin sub-routes, events, filters, and SSR hooks.
     - `site/public/*` static file precedence over dynamic module root routes.
     - Module error isolation (`runtime.moduleErrors`).
3. **Admin UI Verification:**
   - Build Admin UI via `pnpm build` (verifying `vite.ui.config.ts` compiles `packages/core/src/ui/modules/` cleanly) and test module store / toggle rendering behavior.
4. **Repository-Wide Gates:**
   - `pnpm lint` (ESLint `packages/` allowlist, `core → sdk` restriction, naming rules), `pnpm build`, and `pnpm test` must all pass with zero regressions.

### Architecture Notes

- **Referenced Architecture & ADR Docs:**
  - `docs/architecture/index.md` — 3-package boundary (`core`, `cli`, `sdk`) and external plugin trust model.
  - `docs/architecture/data-architecture.md` — `settings` table (`namespace` + JSONB `data`) and Drizzle ORM rules.
  - `docs/project-layout.md` — `packages/core/src/` layout and dependency boundaries.
  - `docs/adr/ADR-001-in-process-plugin-architecture.md` — Website as unit of execution.
  - `docs/adr/ADR-002-plugin-packaging-and-supply-chain-security.md` — External plugin bundling/scanning boundary (unchanged).
  - `docs/adr/ADR-003-controlled-routing-and-vue-themes.md` — Controlled route precedence and Vue SSR pipeline.
  - `AGENTS.md` — Admin UI in `packages/core/src/ui`, repository/service/hook conventions.
- **New ADR Required:**
  - Create `docs/adr/ADR-004-core-module-architecture.md` as part of this spec's documentation task to record: (1) static `BUILT_IN_MODULES` registry inside `@newsdify/core`, (2) Admin UI module placement in `packages/core/src/ui/modules/<id>/`, (3) `newsdify.config.json` > Admin Settings > default `false` activation precedence with `409 Conflict` locking, (4) live in-memory gating without server restart, and (5) `site/public/*` precedence over dynamic module root routes.
- **Central Obsidian Vault Note:** `ANT_TEAM_DOCS_PROJECT_PATH` is not yet initialized per `AGENTS.md`; repository `docs/` remains the active source of truth until `project-initialization` runs.

### Acceptance Criteria

Every criterion below is directly traceable to one or more GitHub execution issues in the `SPEC-008` milestone:

- **AC-1 (Layout & Static Registry):** Core modules reside in `packages/core/src/modules/<id>/`, register via static `BUILT_IN_MODULES` in `packages/core/src/modules/index.ts`, compile cleanly into `@newsdify/core`, and pass `pnpm lint` with zero `packages/` boundary or `core → sdk` violations. *(Traced to: #82, #90, #91)*
- **AC-2 (Direct Core Imports):** A core module can directly import `@newsdify/core` internals (repositories, Drizzle schemas, services, hooks, utilities) while external plugins remain strictly limited to `@newsdify/sdk`. *(Traced to: #82, #84, #90)*
- **AC-3 (Activation Precedence & Default `false`):** `ModuleManager` resolves activation strictly as `newsdify.config.json` explicit boolean > Admin Settings (`settings` table, `namespace: "modules"`) > `false`, with no per-module `defaultEnabled` property; `undefined`/`null` in config delegates to Admin Settings. *(Traced to: #82, #90)*
- **AC-4 (Starter Config):** `site/newsdify.config.json` includes `"modules": { "seo": { "enabled": true } }`. *(Traced to: #82, #90)*
- **AC-5 (Config Lock Enforcement):** When `modules.<id>.enabled` is explicitly `true` or `false` in `newsdify.config.json`, `GET /api/admin/modules` reports `lockedByConfig: true` and `source: "config"`, `PATCH /api/admin/modules/:id` returns `409 Conflict` without mutating state, and Admin Settings renders the toggle read-only with a config-managed indicator. *(Traced to: #82, #86, #89, #90)*
- **AC-6 (Live Toggle Without Restart):** Toggling an unlocked module via `PATCH /api/admin/modules/:id` persists to `settings` (`namespace: "modules"`) and immediately enables/disables the module's public root routes, Admin API sub-routes, events, filters, SSR hooks, and Admin UI panels without restarting the server. *(Traced to: #84, #86, #89, #90)*
- **AC-7 (Route Precedence & Safety):** Module root public routes work when enabled, `site/public/*` static files take precedence over dynamic module root routes, and reserved core prefixes (`/health`, `/ready`, `/api/admin`, `/api/auth`, `/admin`, `/uploads`, `/themes`) cannot be shadowed. *(Traced to: #84, #90)*
- **AC-8 (SSR Extension Hooks):** Core SSR pipeline executes `public.context.resolved`, `public.seo.meta`, `public.json_ld`, `public.head.tags`, and `public.html.lang` filter hooks with safe HTML escaping and error isolation. *(Traced to: #83, #90)*
- **AC-9 (Admin API Security & Module Sub-Routes):** `GET /api/admin/modules` requires `admin`/`editor` auth; `PATCH /api/admin/modules/:id` requires CSRF + `admin` role; module Admin sub-routes under `/api/admin/modules/:moduleId/*` enforce auth, CSRF on mutations, and `404` when disabled. *(Traced to: #84, #86, #90)*
- **AC-10 (Admin UI Registry & Settings Management):** Admin UI provides `packages/core/src/ui/modules/<id>/` registry (nav items, routes, settings/content/term editor slots) and renders a live Modules management section in `SettingsView.vue` with clear status, lock indicators, and error feedback. *(Traced to: #89, #90)*

### Rollout and Rollback Plan

- **Rollout:**
  1. Ship `SPEC-008` behind the default-off module engine (`BUILT_IN_MODULES` empty or containing no user-facing behavior until Spec 2 SEO and Spec 3 Multi-Lang land).
  2. Starter `site/newsdify.config.json` includes `modules: { seo: { enabled: true } }`; unknown/unregistered module IDs in `newsdify.config.json` are safely ignored until the `seo` module is registered in Spec 2.
  3. Merge `spec/SPEC-008` into `master` after all issues pass verification and full `pnpm lint && pnpm build && pnpm test` succeeds.
- **Rollback:**
  - Zero destructive database migrations are introduced by `SPEC-008`.
  - Rolling back is a standard Git revert of the `spec/SPEC-008` merge commit; any `settings` row with `namespace: "modules"` is harmlessly ignored by prior core versions and can optionally be deleted with `DELETE FROM settings WHERE namespace = 'modules';`.

### Open Decisions

| Decision | Owner | Blocking Status | Resolution |
| --- | --- | --- | --- |
| Core module backend & UI folder paths | Founder / Tech-Lead | Resolved (Non-blocking) | `packages/core/src/modules/<id>/` and `packages/core/src/ui/modules/<id>/`. |
| Activation precedence & default value | Founder | Resolved (Non-blocking) | `newsdify.config.json` explicit boolean > Admin Settings (`settings`, `namespace: "modules"`) > `false` (no `defaultEnabled`). Starter config sets `seo: { enabled: true }`. |
| Config lock semantics | Founder | Resolved (Non-blocking) | Explicit boolean in `newsdify.config.json` locks Admin UI toggle read-only and returns `409 Conflict` on API toggle. |
| Static vs. dynamic root route precedence | Founder | Resolved (Non-blocking) | `site/public/*` static files take precedence over dynamic module root routes. |
| Live toggle vs. restart | Founder / Tech-Lead | Resolved (Non-blocking) | Live in-memory `isModuleEnabled(id)` gating without server restart. |

**Zero planning-blocking decisions remain open.** `SPEC-008` is ready for GitHub milestone and execution issue creation.
