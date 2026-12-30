# Core Modules Guide

Core modules are first-party, built-in extensions that compile directly with `@newsdify/core` (for example, Built-in SEO and Built-in Multi-Lang). Unlike external plugins in `site/plugins/<id>`—which are restricted to the zero-dependency `@newsdify/sdk` boundary—core modules have direct access to `@newsdify/core` internals and privileged core extension points.

See [ADR-005: Core Module Architecture](../adr/ADR-005-core-module-architecture.md) and [SPEC-008: Core Module Architecture](../specs/SPEC-008-core-module-architecture.md) for the full design record.

---

## Folder Structure

- **Backend modules:** `packages/core/src/modules/<id>/`
  - Registered statically in `packages/core/src/modules/index.ts` (`BUILT_IN_MODULES`) so Vite single-file bundling stays deterministic.
  - May directly import `@newsdify/core` repositories, Drizzle schemas, services, hooks, DTOs, and utilities.
  - Must **never** import `@newsdify/sdk` or `@newsdify/cli`.
- **Admin UI modules:** `packages/core/src/ui/modules/<id>/`
  - Registered statically in `packages/core/src/ui/modules/index.ts` (`ADMIN_UI_MODULES`).
  - All Admin Vue 3 SPA code remains inside `packages/core/src/ui/`.

---

## Activation & Precedence

Every core module defaults to **disabled (`false`)** when unconfigured. There is no per-module `defaultEnabled` flag.

Activation is resolved by `ModuleManager` in strict precedence order:

1. **`newsdify.config.json` (`modules.<id>.enabled` set to explicit `true` or `false`)** — highest priority (`source: "config"`, `lockedByConfig: true`). The Admin Settings toggle is rendered read-only (*"Managed by newsdify.config.json"*), and `PATCH /api/admin/modules/:id` returns `409 Conflict` (`MODULE_LOCKED_BY_CONFIG`).
2. **Admin Settings (`settings` table, `namespace: "modules"`)** — used when `newsdify.config.json` omits the module or sets `enabled` to `undefined`/`null` (`source: "settings"`, `lockedByConfig: false`).
3. **Default fallback (`false`)** — used when unset in both places (`source: "default"`, `lockedByConfig: false`).

Starter `site/newsdify.config.json` enables SEO out of the box:

```json
{
  "modules": {
    "seo": { "enabled": true }
  }
}
```

### Live Toggling Without Restart

All built-in modules run `setup()` once at server boot. Their routes, Admin API sub-routes, events, filters, public middlewares, and Admin UI panels are gated dynamically via `moduleManager.isModuleEnabled(id)`. Toggling an unlocked module in Admin Settings (`PATCH /api/admin/modules/:id`) persists to PostgreSQL first and updates the in-memory cache immediately—no process restart is required.

---

## Core Extension Points

Core modules receive a `CoreModuleContext` in `setup(ctx)` with access to:

- **Root public routes (`modulePublicRouter`):** Mounted **after** `site/public/*` static files (so static files like `site/public/robots.txt` can override dynamic module routes) and **before** public SSR. Reserved core prefixes (`/api`, `/admin`, `/themes`, `/uploads`, `/ready`, `/health`) cannot be shadowed.
- **Module Admin API routes (`moduleAdminRouter`):** Mounted at `/api/admin/modules/:moduleId/*`, protected by CSRF verification (`verifyCsrfRequest`), admin authentication (`requireAdminAuth`), role checks, and live `isModuleEnabled(moduleId)` gating (returns `404` when disabled).
- **Admin Management API (`ModulesController`):**
  - `GET /api/admin/modules` — `admin`/`editor` roles; returns `{ modules: CoreModuleState[] }`.
  - `PATCH /api/admin/modules/:id` — `admin` role + CSRF; body `{ enabled: boolean }`.
- **Public SSR & Context Filter Hooks:**
  - `public.context.resolved`
  - `public.seo.meta`
  - `public.json_ld`
  - `public.head.tags`
  - `public.html.lang`
- **Admin UI Slots:** Registered in `packages/core/src/ui/modules/index.ts` and rendered conditionally when enabled across `App.vue` (nav items), `router.ts` (routes), `SettingsView.vue` (settings panels), `ContentEditorView.vue`, and `TermsView.vue`.
- **Error Isolation:** Errors thrown during module `setup()`, hooks, or middlewares are isolated and recorded in `runtime.moduleErrors` without crashing server boot.
