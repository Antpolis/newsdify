# Application Architecture

Newsdify separates platform runtime from site-level customization across four layers: **Core**, **CLI**, **SDK**, and **User Space**.

## Platform vs. Userspace: Current Model and Future Direction

Everything under `<site-dir>` is user-controlled: plugins, themes, custom site code, configuration, uploads, and static assets. Core and the provider CLI own platform services; the SDK is the supported customization contract.

**Current delivery model:** Administrators trust installed site code and plugins, which execute in the host Node.js process. This is sufficient for MVP deployment and initial usage. Keep SDK conventions, secret stripping, scanning, and scoped capabilities; they are guardrails, not hostile-code isolation. Assets, uploads, and configuration are data rather than automatically executable code.

**Future direction:** One restricted userspace sandbox per site could contain plugins, executable themes, and custom site code together. Trusted core would retain HTTP handling, authentication, database connections, secrets, and privileged operations, with host access mediated through site-bound SDK capabilities. Code within the site would share trust; no per-plugin isolation is intended.

The sandbox is not implemented, not required for current features, and not a deployment gate. Keep contracts clear where practical, without speculative abstractions or mandatory sandbox compatibility. Revisit based on actual demand or risk. See [technical direction](technical-architecture.md#userspace-enforcement-target) and [risk acceptance](index.md#plugin-trust--risk-acceptance).

## Core (`packages/core`)

All business logic and platform runtime live in `@newsdify/core`. It must never import `@newsdify/sdk` or `@newsdify/cli` (enforced by ESLint `no-restricted-imports`).

### API Controllers (`src/controllers/api/`)
- **What to build:** REST API controllers that return **JSON or XML** output, decorated with `@Controller(...)` from `@tsed/di` / `@tsed/platform-http` (e.g. `AuthController` at `/api/auth/*`, `ContentController`, `MediaController`, `TermController`, `MetaController`, `ModulesController`, `HealthController`).
- **How to develop:** Keep controllers thin — parse/validate HTTP input, check auth/RBAC, delegate work to services or repositories, and return JSON/XML responses.
- **Constraints:** Auth routes live under `/api/auth/*` (not `/api/admin/auth`). Never put raw SQL or business logic in controllers.

### Controllers (`src/controllers/`)
- **What to build:** Non-API HTTP controllers that usually return **text or HTML** output (e.g. SSR views, rendered pages, plain text), decorated with `@Controller(...)`. Exception: `sitemap` and `rss` feeds are also returned from `src/controllers/`.
- **How to develop:** Delegate rendering and data loading to services, repositories, or the theme runtime.
- **Constraints:** Keep business logic and database queries out of controllers.

### Services (`src/service/`)
- **What to build:** Business logic and orchestration classes named `<name>.service.ts` exporting `class <PascalName>Service` decorated with `@Service()` from `@tsed/di`.
- **How to develop:** Inject repositories and other services via `@Inject()`. Example: `ConfigService` loads `.env` via `dotenv` and resolves keys with precedence **`db` (`SettingsRepository`) > `const` (`defaults`) > `env`**.
- **Constraints:** Services must **never** import `drizzle-orm` or `db/schema/*` directly (enforced by ESLint `no-restricted-imports`). Any class dealing directly with the database belongs in `src/repo/`.

### Repositories (`src/repo/`)
- **What to build:** Data access classes named `<name>.repo.ts` exporting `class <PascalName>Repository` decorated with `@Service()`.
- **What to extend:** Extend `BaseRepository<TEntity, TId>` (`src/repo/base.repo.ts`), overriding `create`, `getById`, `updateById`, and `deleteById` as needed.
- **How to develop:** Inject PostgreSQL via `@Inject(NEWSDIFY_DB)` (defined in `src/db/client.ts`) and inject domain hooks (`*-event.hook.ts`, `*-filter.hook.ts`) directly via `@Inject()`. Use `validate` and `v7` from `uuid` directly (no `isValidUuid` wrapper).
- **Constraints:** Repositories must be **classes**, not standalone CRUD functions. Never pass `emitEvent` / `applyFilters` callback plumbing around.

### DTOs (`src/dto/`)
- **What to build:** Database DTO interfaces under `src/dto/<name>.dto.ts`, re-exported from `src/dto/index.ts`.
- **How to develop:** Reuse and extend base DTOs (e.g. `ContentTermDto extends TermDto`, `ContentMediaDto extends MediaDto`) instead of duplicating fields. Mark generated fields like `id` optional where appropriate for pre-insert payloads.
- **Constraints:** Every exported interface in `*.dto.ts` must be `PascalCase` and end with `Dto` (enforced by `@typescript-eslint/naming-convention`). Never expose secrets such as `passwordHash` on DTOs.

### Database Schemas (`src/db/schema/`)
- **What to build:** One Drizzle table per file under `src/db/schema/<name>.schema.ts`, re-exported from `src/db/schema/index.ts`.
- **Constraints:** Exported table constants must be `PascalCase` with a `Schema` suffix (e.g. `UsersSchema`, `ContentMetadataSchema`), and all exports in schema files must be `PascalCase`. No SQL `ENUM`s or `DEFAULT` values (see [data-architecture.md](data-architecture.md)).

### Hooks (`src/hooks/`)
- **What to extend:** Extend `EventHook` (`src/hooks/event.hook.ts`) for events and `FilterHook` (`src/hooks/filter.hook.ts`) for filters. Both support execution `order` (default `10`, lower runs first) and per-source error isolation.
- **How to develop:** Create domain hook classes under `src/hooks/event/*-event.hook.ts` and `src/hooks/filter/*-filter.hook.ts` decorated with `@Service()`. Export hook names as `as const`, use `register*` prefixes for registration methods, and prefer `before`/`after` lifecycle naming. `FilterCallback<TInput, TOutput = TInput>` supports separate input/output types.
- **Constraints:** Do not introduce global maps like `ADMIN_HOOKS`. Domain hooks use `EventCallback` / `FilterCallback` directly and must not import from `@newsdify/sdk`.

### Utilities (`src/ulti/`)
- **What to build:** Plain, stateless helper functions named `<name>.ulti.ts` (e.g. `password.ulti.ts`).
- **Constraints:** Prefer standard libraries (`cookie-parser`, `uuid`, `dotenv`) over writing custom helpers.

### Core Modules (`src/modules/` & `src/ui/modules/`)
- **What to build:** First-party built-in publishing modules (such as SEO and Multi-Lang) that compile directly with `@newsdify/core` and register statically in `src/modules/index.ts` (`BUILT_IN_MODULES`). Module Admin UI components, routes, nav links, and editor/settings panels live in `src/ui/modules/<id>/` and register in `src/ui/modules/index.ts` (`ADMIN_UI_MODULES`).
- **How to develop:** Implement `CoreModuleDefinition` (`id`, `name`, `version`, `description`, `setup(ctx)`). Core modules may directly import `@newsdify/core` repositories, Drizzle schemas, services, hooks, and utilities.
- **Activation & Gating:** All core modules default to disabled (`false`, no `defaultEnabled` flag). `ModuleManager` (`src/modules/module-manager.ts`) enforces strict precedence: `newsdify.config.json` (`modules.<id>.enabled` explicit boolean → `lockedByConfig: true`, read-only UI toggle, `409 Conflict` on API toggle) > Admin Settings (`settings` table, `namespace: "modules"`, used when config omits or sets `undefined`/`null`) > `false`. Modules boot once and are live-gated via `isModuleEnabled(id)` without restarting the server.
- **Constraints:** Core modules must never import `@newsdify/sdk` or `@newsdify/cli`. All Admin UI code remains under `packages/core/src/ui/`. Reserved core prefixes cannot be shadowed by module public routes.

### Admin UI (`src/ui/`)
- **What to build:** Client-side Vue 3 SPA (`vue-router`) served by Express at `/admin/*` with boot loading (`index.html` fallback) and route-navigation loading bar (`isNavigating` in `router.ts`).
- **Constraints:** All admin UI code must live in `packages/core/src/ui/`. Admin UI is SPA-only (not SSR).

### Theme Runtime (`src/theme/`)
- **What to build:** Core owns DB-driven URL resolution and template selection. If the future sandbox is pursued, executable theme loading and Vue SSR run inside the site sandbox using compatible `@newsdify/sdk/ui` components; core exchanges validated rendering data and results across the bridge. Current rendering is still in-process.

## CLI (`packages/cli`)

`@newsdify/cli` is a thin wrapper around `@newsdify/core` for operators and local development:

- Starting the local dev / production website server (`newsdify dev`, `newsdify start`).
- Running database migrations (`newsdify db migrate`).
- Building, statically scanning, and installing plugin bundles (`newsdify plugin build`).
- Building, statically scanning, and installing theme bundles (`newsdify theme build`).

## SDK (`packages/sdk`)

`@newsdify/sdk` is the sole public contract exposed to user space. It may depend on `@newsdify/core` types where needed, while keeping its plugin root entry zero-dependency.

- **Plugin API (`src/index.ts`):** `definePlugin`, `PluginContext`, `PluginManifest`, scoped data store, logger, routes, and services.
- **Hook Helpers (`src/hooks/`):** Event and filter registration helpers for user space. `sourceId` defaults to `"user"` and rejects reserved `"core"`.
- **Theme UI Components (`src/ui/`, exported as `@newsdify/sdk/ui`):** SSR-ready Vue 3 components using the `N` prefix (`<NLink>`, `<NImage>`, `<NRichContent>`, `<NArticleList>`, `<NCategoryList>`, `<NPagination>`, `<NDate>`, `<NBreadcrumb>`, `<NMenu>`).

## User Space (`<site-dir>`, default `./site`)

Everything inside the site directory (any folder passed via `--site` / `SITE_DIR`, defaulting to `./site`) is the designer and developer code space:

- **Themes (`<site-dir>/themes/`):** Pre-bundled Vue 3 SFC themes rendered via SSR using `@newsdify/sdk/ui` components.
- **Plugins (`<site-dir>/plugins/`):** Pre-bundled single-file ESM plugins (`dist/index.mjs`) with a `plugin.json` manifest, with `NEWSDIFY_SECRET_*` stripped before loading; this alone does not provide sandbox isolation.
- **Public Static Files (`<site-dir>/public/`):** Root-level static files (e.g. `robots.txt`, `favicon.ico`) served after core/admin/plugin/theme routes and before the public SSR catch-all (with `index: false` and dotfiles ignored).
- **Site Config & Uploads:** `newsdify.config.json` and uploaded media under `<site-dir>/uploads/`.

User space must only interact with the platform through `@newsdify/sdk` (and `@newsdify/sdk/ui`) and must never import anything directly from `@newsdify/core`.

## Multi-Tenant Implementation

- **Site Scoping:** Each server instance starts with `--site <site-dir>` (default `./site`), loading `newsdify.config.json`, `plugins/`, `themes/`, `public/`, and `uploads/` strictly from that directory. On multi-site hosts, each account simply points `--site` to its own directory (e.g. `/home/alice/my-site`).
- **Database Isolation:** Each runtime creates its own PostgreSQL connection bound via `NEWSDIFY_DB` to that site's database.
- **Current Plugin Guardrails (not sandbox isolation):** Before loading any plugin bundle from `<site-dir>/plugins/`, core strips `NEWSDIFY_SECRET_*` from `process.env` and scopes plugin data access by `pluginId` and collection.
- **Error & Reload Isolation:** Hook errors are isolated per `sourceId`, and plugin/theme updates roll out by replacing the site process gracefully after `/ready` passes.
