# ADR-005: Core Module Architecture

- **Status:** Accepted
- **Date:** 2026-12-30
- **Spec:** [SPEC-008: Core Module Architecture](../specs/SPEC-008-core-module-architecture.md)
- **Numbering Note:** `ADR-004` was already assigned to [ADR-004: Session decisions and future userspace isolation](ADR-004-session-decisions-userspace-trust-and-future-isolation.md), so the Core Module Architecture decision is recorded as `ADR-005`.

## Context

In Newsdify, external plugins (`site/plugins/<id>`) are intentionally restricted to the zero-dependency `@newsdify/sdk` boundary, pre-bundled ESM distribution, and scoped `plugin_records` storage. They cannot directly access core repositories, Drizzle schemas, Admin SPA views, root-level public routes (such as `/sitemap.xml` or `/robots.txt`), or SSR `<head>`/`<html>` rendering pipelines.

First-party publishing capabilities such as Built-in SEO and Built-in Multi-Lang need clean internal access without either hardcoding every feature into monolithic core files or weakening external plugin boundaries.

## Decision

1. **First-party core modules live inside `@newsdify/core` with static registration:**
   - Backend modules reside in `packages/core/src/modules/<id>/` and compile directly with `@newsdify/core`.
   - Built-in modules are registered explicitly via a static registry (`packages/core/src/modules/index.ts` exporting `BUILT_IN_MODULES`) rather than runtime filesystem scanning, keeping Vite single-file bundling safe.
   - Core modules may directly import `@newsdify/core` internals (repositories, Drizzle schemas, services, hooks, utilities, DTOs) and must never import `@newsdify/sdk` or `@newsdify/cli`.

2. **Module Admin UI lives in `packages/core/src/ui/modules/<id>/`:**
   - Admin UI views, routes, navigation items, and editor/settings panels reside in `packages/core/src/ui/modules/<id>/` and register via a static UI registry (`packages/core/src/ui/modules/index.ts`).
   - All Admin UI code remains inside `packages/core/src/ui/`.

3. **Deterministic per-site activation precedence and config locking:**
   - Every core module defaults to disabled (`false`) when unconfigured. There is no per-module `defaultEnabled` flag.
   - Activation precedence is strictly:
     1. `newsdify.config.json` (`modules.<id>.enabled` explicit boolean `true`/`false`) — overrides Admin Settings, sets `source: "config"` and `lockedByConfig: true`, renders the Admin UI toggle read-only, and causes `PATCH /api/admin/modules/:id` to return `409 Conflict`.
     2. Admin Settings (`settings` table, `namespace: "modules"`) when `newsdify.config.json` omits the key or sets it to `undefined`/`null` — sets `source: "settings"` and `lockedByConfig: false`.
     3. Default fallback `false` — sets `source: "default"` and `lockedByConfig: false`.
   - Starter `site/newsdify.config.json` ships with `"modules": { "seo": { "enabled": true } }`.

4. **Live in-memory gating without server restart:**
   - All built-in modules initialize once at server boot; module-contributed routes, Admin API sub-routes, events, filters, public middlewares, and Admin UI panels are gated dynamically via `moduleManager.isModuleEnabled(id)`.
   - Toggling an unlocked module via `PATCH /api/admin/modules/:id` persists to PostgreSQL and updates the in-memory cache immediately without restarting the Node.js process.

5. **Route precedence and core extension points:**
   - Reserved core prefixes (`/health`, `/ready`, `/api/admin`, `/api/auth`, `/admin`, `/uploads`, `/themes`) cannot be shadowed by modules.
   - `site/public/*` static files take precedence over dynamic module root routes on `modulePublicRouter`.
   - Core exposes SSR filter hooks (`public.context.resolved`, `public.seo.meta`, `public.json_ld`, `public.head.tags`, `public.html.lang`) with HTML escaping and error isolation.

6. **Database schema boundary (no baseline core table changes):**
   - Core modules **must not** alter, add columns to, or change constraints/indexes on baseline core database tables (`contents`, `terms`, `users`, `media`, `settings`, `redirects`, etc.).
   - Core modules may reuse existing namespaced metadata/settings tables (`settings`, `content_metadata`, `term_metadata`) or **add new module-owned tables**.
   - Any capability that requires modifying baseline core tables (such as Multi-Language adding `locale` and `translation_group_id` to `contents` and `terms`) must be implemented as a **core feature**, not an optional module.

## Consequences

- **Positive:** Unblocks Built-in SEO and Built-in Multi-Lang with a clean, reusable, zero-install foundation while preserving the 3-package boundary (`core`, `cli`, `sdk`) and external plugin sandboxing.
- **Positive:** Operators can lock module state declaratively in Git-managed `newsdify.config.json`, while administrators can toggle unlocked modules live in Admin Settings.
- **Trade-off:** Core modules are compiled with `@newsdify/core` and cannot be installed dynamically at runtime; third-party extensions continue to use the external plugin model (`site/plugins/<id>`).
