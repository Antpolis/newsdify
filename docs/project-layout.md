# Project Layout

Newsdify enforces a strict three-package layout under `packages/`: **`core`**, **`cli`**, and **`sdk`**. No other directories or packages are allowed in `packages/` (enforced by ESLint `newsdify/packages-allowed-dirs`).

## Top-Level Structure

- `packages/sdk` (`@newsdify/sdk`) — User-space plugin SDK (zero-dependency root entry), hook helpers (`packages/sdk/src/hooks`), and Vue 3 `N`-prefixed theme UI components (`packages/sdk/src/ui`, exported as `@newsdify/sdk/ui`).
- `packages/core` (`@newsdify/core`) — All business logic and platform runtime: Ts.ED v8 HTTP server, admin SPA (`packages/core/src/ui`), plugin loader, theme loader/SSR, secret stripping, and PostgreSQL/Drizzle data layer.
- `packages/cli` (`@newsdify/cli`) — CLI wrapper for local dev server, DB migrations, and plugin/theme build/scan/install.
- `plugins/` — First-party plugin sources (e.g. `plugins/commerce`).
- `themes/` — First-party theme sources (e.g. `themes/default`).
- `site/` — Default site directory (`newsdify.config.json`, `plugins/`, `themes/`, `public/`, `uploads/`). Any directory on disk can be passed via `--site <dir>` or `SITE_DIR`.
- `docs/` — Architecture docs, ADRs, specs, and project documentation.

## `packages/core/src/` Layout

- `controllers/` — HTTP controllers (`controllers/api/` for REST API controllers such as `AuthController` at `/api/auth/*`, `ContentController`, `MediaController`, `TermController`, `MetaController`, `HealthController`; non-API / MVC controllers live outside `api/`).
- `service/` — Business/platform services (`<name>.service.ts`, exporting `class <PascalName>Service` with `@Service()` / `@Inject()` from `@tsed/di`). No direct database access.
- `repo/` — Database repositories (`<name>.repo.ts`, exporting `class <PascalName>Repository` extending `BaseRepository<TEntity, TId>` in `base.repo.ts`).
- `dto/` — Database DTO interfaces (`<name>.dto.ts`, exported interfaces ending with `Dto`).
- `db/schema/` — Individual Drizzle table schema files (`<name>.schema.ts`, PascalCase exports with `Schema` suffix) re-exported from `db/schema/index.ts`.
- `hooks/` — Base `EventHook` (`event.hook.ts`) and `FilterHook` (`filter.hook.ts`), plus domain hook classes under `hooks/event/*-event.hook.ts` and `hooks/filter/*-filter.hook.ts`.
- `ulti/` — Plain utility helpers (`<name>.ulti.ts`, e.g. `password.ulti.ts`).
- `ui/` — Admin Vue 3 SPA (`vue-router`).
- `ui/modules/` — Admin UI views, routes, and editor/settings panels for built-in core modules (`ui/modules/<id>/`).
- `modules/` — First-party built-in core modules (`modules/<id>/`), static registry (`modules/index.ts`), and `ModuleManager` (`modules/module-manager.ts`).
- `theme/` — Public theme loader, URL resolver, template hierarchy, and Vue 3 SSR renderer.
- `interfaces/` — Core server/config interfaces.

## Dependency Direction

- `packages/sdk` and `packages/cli` **may** depend on `@newsdify/core`.
- `packages/core` **must never** import `@newsdify/sdk` or `@newsdify/cli` (enforced by ESLint `no-restricted-imports`).
