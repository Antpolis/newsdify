# Technical Architecture

Detailed breakdown of the runtime, libraries, build pipelines, request lifecycle, security model, and automated guardrails across Newsdify's four layers.

## Userspace Enforcement Target

**Future direction only—not an MVP or deployment requirement.** Current administrator-trusted plugins and site code execute in-process and are sufficient for first-phase usage. SDK conventions, secret stripping, scanning, and existing capability checks remain the practical safeguards. They do not provide sandbox isolation.

If demand warrants it, evaluate one restricted runtime per site shared by plugins, executable themes, and custom code, with trusted core outside and site-bound SDK capabilities mediating host access. Configuration, static assets, and uploads remain data. A shared sandbox would not isolate plugins from one another or necessarily imply a dedicated PID.

Future design would need to address controlled imports/globals, serializable bridge contracts, host-bound site identity, theme/Vue SSR compatibility, development reloads, and verified access restrictions. Resource containment is a separate consideration, not a current guarantee. No runner, platform matrix, hot-loading implementation, network policy, or migration schedule is committed by this document.

Do not create speculative bridge infrastructure, require runner experiments, or block current SDK/features on future compatibility. Prefer simple, clear contracts where practical. Revisit when actual usage, customer demand, hosting requirements, or demonstrated risk justifies the work. See [application ownership](application-architecture.md#platform-vs-userspace-current-model-and-future-direction) and [risk acceptance](index.md#plugin-trust--risk-acceptance).

## Core (`packages/core`)

### Runtime & TypeScript Configuration
- **Runtime:** Node.js 22+ with native ESM (`"type": "module"`).
- **TypeScript:** `^5.7.2` extending `tsconfig.base.json`:
  - `target: "ES2022"`, `module: "NodeNext"`, `moduleResolution: "NodeNext"`, `strict: true`.
  - `allowImportingTsExtensions: true` and `rewriteRelativeImportExtensions: true` (relative `.ts` imports are rewritten to `.js` on emit; package imports are untouched).
  - `experimentalDecorators: true` and `emitDecoratorMetadata: true` for Ts.ED v8 DI.

### HTTP Server, Middleware & Dependency Injection
- **Framework:** Express.js `^5.1.0` with **Ts.ED v8** (`@tsed/core`, `@tsed/di`, `@tsed/platform-express`, `@tsed/platform-http`, `@tsed/schema`).
- **DI Tokens & Decorators:**
  - `@Service()` on services, repositories, and domain hook classes.
  - `@Inject(NEWSDIFY_DB)` for the PostgreSQL Drizzle client (`NEWSDIFY_DB = Symbol("NEWSDIFY_DB")` in `src/db/client.ts`).
  - `@Controller(...)` on API controllers (`src/controllers/api/`) and non-API controllers (`src/controllers/`).
- **Standard Middleware:** `express.json()` and `cookie-parser` (`req.cookies`).
- **Route Order:**
  1. Static uploads (`/uploads/*`)
  2. Module Admin API sub-routes (`moduleAdminRouter` at `/api/admin/modules/:moduleId/*`, CSRF + auth + `isModuleEnabled` gated)
  3. API controllers (`/health`, `/ready`, `/api/auth/*`, `/api/admin/*` including `ModulesController` at `GET /api/admin/modules` and `PATCH /api/admin/modules/:id`)
  4. Unknown `/api/admin/*` → JSON `404`
  5. Admin SPA static assets (`/admin/assets/*`) and SPA fallback (`/admin`, `/admin/*` → `dist/ui/index.html`)
  6. Plugin routes
  7. Theme assets (`/themes/:themeId/*`)
  8. Site root static files (`<site-dir>/public/*`, `index: false`, `fallthrough: true`, dotfiles ignored)
  9. Core module root public routes (`modulePublicRouter`, live-gated by `isModuleEnabled`, rejecting reserved core prefixes)
  10. Dynamic public-site Vue 3 SSR catch-all (with `public.context.resolved`, `public.seo.meta`, `public.json_ld`, `public.head.tags`, `public.html.lang` filter hooks)

### Core Modules (`src/modules/` & `src/ui/modules/`)
- **Static Registry:** Built-in modules are registered in `src/modules/index.ts` (`BUILT_IN_MODULES`) and bundled into `dist/index.js` by Vite. Module Admin UI slots are registered in `src/ui/modules/index.ts` (`ADMIN_UI_MODULES`) and bundled into `dist/ui/`.
- **Activation Precedence (`ModuleManager`):** `newsdify.config.json` explicit boolean (`source: "config"`, `lockedByConfig: true`, `409 Conflict` on toggle) > `settings` table (`namespace: "modules"`, `source: "settings"`) > `false` (`source: "default"`). No per-module `defaultEnabled`.
- **Live Gating & Error Isolation:** Modules initialize once at boot (`runtime.bootModules()`); routes, events, filters, and public middlewares are gated in-memory via `moduleManager.isModuleEnabled(id)` and isolated into `runtime.moduleErrors` on failure.

### Configuration & Secrets
- **`ConfigService` (`src/service/config.service.ts`):** Loads `.env` via `dotenv` (`^16.4.7`) and resolves keys by namespace with strict precedence:
  1. **`db`** (`SettingsRepository` reading the `settings` table)
  2. **`const`** (`defaults` map)
  3. **`env`** (`options.envKey` or auto-derived `<NAMESPACE>_<KEY>`)
- **Password Hashing:** `scrypt` via `node:crypto` in `src/ulti/password.ulti.ts`, reading `NEWSDIFY_SECRET_PASSWORD_SALT` from the `NEWSDIFY` namespace (falling back to random bytes only when unset).
- **Secret Stripping:** All `NEWSDIFY_SECRET_*` variables are removed from `process.env` before importing any plugin module.

### Database & ORM
- **Database:** PostgreSQL only (`pg` `^8.23.1`).
- **ORM & Migrations:** Drizzle ORM (`^0.45.4`) + `drizzle-kit` (`^0.31.11`).
- **Schema Layout:** One table per file under `src/db/schema/<name>.schema.ts` with `PascalCase` `*Schema` exports, re-exported from `src/db/schema/index.ts`.
- **UUIDs:** `uuid` v11 (`^11.0.0`) — use `validate()` and `v7()` directly with no custom wrapper functions.

### Admin UI & Theme SSR
- **Admin SPA (`src/ui/`):** Vue 3 (`^3.5.13`), `vue-router` (`^4.5.0`), and Tiptap v3 (`@tiptap/starter-kit`, `@tiptap/vue-3`, `@tiptap/extension-*`). Built with `vite.ui.config.ts` (`base: "/admin/"`) into `dist/ui`. Includes initial `#app` boot loader and reactive `isNavigating` progress bar.
- **Public Theme SSR (`src/theme/`):** Uses `createSSRApp` + `vue/server-renderer` to render pre-bundled Vue 3 themes with zero client JS in v1, registering `@newsdify/sdk/ui` components globally per request.

### Core Build Pipeline
```text
vite build (server library -> dist/index.js)
  && vite build --config vite.ui.config.ts (Admin SPA -> dist/ui/)
  && tsc -p tsconfig.json --emitDeclarationOnly (types -> dist/*.d.ts)
```

---

## CLI (`packages/cli`)

- **Build:** Compiled directly with `tsc -p tsconfig.json` to `dist/bin.js` (`newsdify`).
- **Tooling:** Vite (`^8.4.6`), `@vitejs/plugin-vue`, and `esbuild` (`^0.25.0`).
- **Commands:**
  - `newsdify start` / `newsdify dev` — starts the `@newsdify/core` website runtime.
  - `newsdify db migrate` — resolves DB config and runs Drizzle migrations.
  - `newsdify plugin build <dir> [--out <dir>]` — bundles single-file ESM (`dist/index.mjs`), runs static security scanner, and installs.
  - `newsdify theme build <dir> [--out <dir>]` — compiles Vue SFC theme (`dist/theme.mjs` + `dist/theme.css`), externalizing `vue` and `@newsdify/sdk/*`, scans, and installs.

---

## SDK (`packages/sdk`)

- **Dual Entry Build (`vite.config.ts` + `tsc --emitDeclarationOnly`):**
  - `@newsdify/sdk` (`src/index.ts` → `dist/index.js` + `dist/index.d.ts`) — zero-dependency plugin API and hook helpers (`src/hooks/index.ts`).
  - `@newsdify/sdk/ui` (`src/ui/index.ts` → `dist/ui/index.js` + `dist/ui/index.d.ts`) — `N`-prefixed Vue 3 SSR components built with `@vitejs/plugin-vue` (`vue` as `peerDependency`, externalized).

---

## User Space (`<site-dir>`, default `./site`)

- **Plugins (`<site-dir>/plugins/<id>/`):** Pre-bundled `dist/index.mjs` + `plugin.json` manifest. No `npm install` on hosting servers.
- **Themes (`<site-dir>/themes/<id>/`):** Pre-bundled `dist/theme.mjs` + `dist/theme.css` + `theme.json` manifest. Only imports `@newsdify/sdk/ui` and `vue`.
- **Public Static Files (`<site-dir>/public/`):** Root-level static files (e.g. `robots.txt`, `favicon.ico`) served before SSR catch-all.
- **Uploads (`<site-dir>/uploads/`):** User-uploaded media files served at `/uploads/*`.

---

## Multi-Tenant / Multi-Site Isolation

Newsdify supports **multi-tenant** hosting by treating each **website** as the isolated unit of execution:
- One dedicated Node.js process per site.
- One dedicated PostgreSQL database per site.
- One isolated `<site-dir>` directory per site (any path passed via `--site`, e.g. `/home/alice/site`, containing config, plugins, themes, public files, and uploads).
- Shared read-only platform code (`packages/core`, `packages/cli`, `packages/sdk`).

These hosting boundaries do not sandbox userspace within the site process. The target adds the [userspace enforcement boundary](#userspace-enforcement-target); it does not replace per-site hosting safeguards. See [application-architecture.md](application-architecture.md#multi-tenant-implementation) for current site scoping.

---

## Quality & Guardrails

### ESLint 9 Flat Config (`eslint.config.mjs`)

| Scope | Rule | Purpose |
| --- | --- | --- |
| `packages/**/*.{js,mjs,ts,vue}` | `newsdify/packages-allowed-dirs` | Allow only `core`, `cli`, and `sdk` under `packages/` |
| `packages/core/**/*.{js,mjs,ts,vue}` | `no-restricted-imports` | Ban importing `@newsdify/sdk` or `@newsdify/cli` in `core` |
| `packages/core/src/service/*.ts` | `check-file/filename-naming-convention` | Enforce `<name>.service.ts` |
| `packages/core/src/service/*.ts` | `@typescript-eslint/naming-convention` | Enforce exported classes end with `Service` |
| `packages/core/src/service/*.ts` | `no-restricted-imports` | Ban `drizzle-orm` and `db/schema/*` in services |
| `packages/core/src/repo/*.ts` | `check-file/filename-naming-convention` | Enforce `<name>.repo.ts` |
| `packages/core/src/repo/*.ts` | `@typescript-eslint/naming-convention` | Enforce exported classes end with `Repository` |
| `packages/core/src/ulti/*.ts` | `check-file/filename-naming-convention` | Enforce `<name>.ulti.ts` |
| `packages/core/src/dto/*.ts` | `check-file/filename-naming-convention` | Enforce `<name>.dto.ts` |
| `packages/core/src/dto/*.ts` | `@typescript-eslint/naming-convention` | Enforce exported interfaces end with `Dto` |
| `packages/core/src/db/schema/*.ts` | `check-file/filename-naming-convention` | Enforce `<name>.schema.ts` |
| `packages/core/src/db/schema/*.ts` | `@typescript-eslint/naming-convention` | Enforce `PascalCase` exports and `Schema` suffix on `const`s |
| `packages/sdk/src/ui/**/*.vue` | `check-file/filename-naming-convention` | Enforce `N` + `PascalCase` component filenames |

### Testing
- Uses Node.js built-in test runner (`node:test`) with `tsx --test` across `packages/sdk`, `packages/core`, and `packages/cli`.
