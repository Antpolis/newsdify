# Newsdify Architecture Rules

Follow these non-negotiable architectural rules when writing or reviewing code in this repository:

1. **Website is the unit of execution:** Plugins run in-process inside the website's Express.js/Node.js runtime. Do not introduce IPC plugin hosts, custom HMR engines, or worker pools for normal plugin execution.
2. **Strict SDK boundary:** Plugins must only interact with core through `@newsdify/sdk` (`ctx.events`, `ctx.filters`, `ctx.routes`, `ctx.services`, `ctx.data`, `ctx.logger`). Never import `@newsdify/core` internals from a plugin.
3. **No `npm install` on host servers:** Plugins must be pre-bundled into a single ESM artifact (`dist/index.mjs`) with a `plugin.json` manifest and pass the static security scanner before loading.
4. **Enforce manifest capabilities:** Any new capability added to `ctx` (data collections, outbound HTTP, storage, jobs) must be declared in `plugin.json` and enforced by the core runtime.
5. **Strip secrets before plugin load:** Core must capture `NEWSDIFY_SECRET_*` environment variables into private closures and delete them from `process.env` before importing any plugin module.
6. **Isolate plugin errors:** Wrap every plugin event listener, filter callback, and route handler in `try/catch` with `pluginId` attribution so a single buggy plugin cannot crash the host process.
7. **Horizontal-scaling safe:** Do not store durable or cross-instance state in plugin module globals. Use `ctx.data` (and future `ctx.cache` / `ctx.jobs`) so websites can replicate horizontally.
8. **Vue themes & `N`-prefixed SDK components:** Public themes use Vue 3 Single-File Components (`.vue`) so designers and developers can write plain HTML and scoped CSS with drop-in SDK components, pre-bundled and statically scanned like plugins. Core owns 100% of content routing. All SDK-provided UI components must use the `N` prefix (e.g. `<NLink>`, `<NImage>`, `<NRichContent>`, `<NPagination>`). Keep `@newsdify/sdk` zero-dependency for backend plugins.
9. **PostgreSQL & Drizzle data architecture:** One database/schema per site using **Drizzle ORM** (`drizzle-orm` + `pg` + `drizzle-kit`). Do not use PostgreSQL `ENUM` types or SQL `DEFAULT` values — keep extensible types/roles as `text` and manage defaults in TypeScript. Keep entity metadata in separate tables (`content_metadata`, `term_metadata`) with 1 `jsonb` row per `(entity_id, namespace)`. Store plugin collections in `plugin_records` via `ctx.data` (never let plugins run raw SQL/DDL). Never store plaintext passwords, session tokens, or API tokens.
