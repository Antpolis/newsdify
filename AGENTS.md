# AGENTS.md

Newsdify is a project **rethinking the CMS** — built with **TypeScript**, **Node.js**, **Express.js** (**Ts.ED v8**), **Vite**, and **PostgreSQL**.

## Essential Reading

- [docs/architecture.md](docs/architecture.md) — Architecture overview, technical direction, and folder separation.
- [docs/data-architecture.md](docs/data-architecture.md) — Base PostgreSQL schema, namespaced metadata, media relationships, auth sessions/tokens, and plugin storage.
- [docs/adr/ADR-001-in-process-plugin-architecture.md](docs/adr/ADR-001-in-process-plugin-architecture.md) — Website as the unit of execution, in-process plugins, graceful reload.
- [docs/adr/ADR-002-plugin-packaging-and-supply-chain-security.md](docs/adr/ADR-002-plugin-packaging-and-supply-chain-security.md) — Single-file ESM plugin bundles, static scanning, secret stripping.
- [docs/adr/ADR-003-controlled-routing-and-vue-themes.md](docs/adr/ADR-003-controlled-routing-and-vue-themes.md) — Controlled content routing, Vue themes, and `N`-prefixed SDK components.
- [.agents/rules/architecture.md](.agents/rules/architecture.md) — Non-negotiable architectural guardrails.

## Skills

- [.agents/skills/create-plugin/SKILL.md](.agents/skills/create-plugin/SKILL.md) — Creating, bundling, scanning, and installing a Newsdify plugin.

## Commands

```bash
pnpm install                                                          # Install workspace dependencies
pnpm build                                                            # Build sdk, core, cli
pnpm test                                                             # Run sdk, core, and cli tests
pnpm lint                                                             # Lint packages/ allowlist (core, cli, sdk) and SDK N-prefix convention
pnpm newsdify plugin build plugins/<id> --out site/default/plugins/<id>   # Bundle, scan, and install a plugin
pnpm newsdify theme build themes/<id> --out site/default/themes/<id>      # Bundle, scan, and install a theme
pnpm dev                                                              # Start local dev server using ./site/default
```

## Project Layout

- `packages/sdk` (`@newsdify/sdk`) — User-space plugin SDK (zero-dependency root entry) and Vue 3 `N`-prefixed theme UI components (`packages/sdk/src/ui`, exported as `@newsdify/sdk/ui`).
- `packages/core` (`@newsdify/core`) — All business logic and platform runtime: Ts.ED v8 HTTP server, admin SPA (`packages/core/src/ui`), plugin loader, theme loader/SSR, secret stripping, and scoped data store.
- `packages/cli` (`@newsdify/cli`) — CLI wrapper for local dev server, DB migrations, plugin/theme build/scan/install, and workspace linting.
- **No other folders or packages are allowed in `packages/`** (enforced by `pnpm lint`).
- `plugins/` — First-party plugin sources (e.g. `plugins/commerce`).
- `themes/` — First-party theme sources (e.g. `themes/default`).
- `site/` — Per-site directories (`site/<site-id>/`, e.g. `site/default/` with `newsdify.config.json`, installed plugin bundles, themes, and uploads).
- `docs/` — Architecture docs and ADRs.

## GitHub Project & Issue/Spec Config

- **GitHub Repository:** `Antpolis/newsdify` (https://github.com/Antpolis/newsdify)
- **GitHub Owner:** `Antpolis`
- **GitHub Project:** Project `#14` (https://github.com/orgs/Antpolis/projects/14/views/1)
- **Environment Variables:**
  - `GITHUB_OWNER=Antpolis`
  - `GITHUB_REPO=newsdify`
  - `GITHUB_PROJECT_NUMBER=14`
  - `GITHUB_PROJECT_ID=PVT_kwDOAGcCyM4BxEAq`
  - `WORKFLOW_STATE_FIELD_ID=PVTSSF_lADOAGcCyM4BxEAqzhu9xIc` *(field: `Status`)*
  - Workflow State option IDs:
    - `To triage`: `f971fb55`
    - `Backlog`: `f75ad846`
    - `Ready`: `856cdede`
    - `In progress`: `47fc9ee4`
    - `In review`: `5ef0dc97`
    - `Done`: `98236657`
  - Worktree root: `/home/chrissim/Projects/Antpolis/newsdify`
  - Obsidian vault root: `/home/chrissim/Projects/documentation`
  - `ANT_TEAM_DOCS_PROJECT_PATH` *(not yet created in vault — confirm target path with founder)*
- **Vault Documentation:** Pending `project-initialization` in the central Obsidian vault after `AGENTS.md` is confirmed.

## Development Workflow

- **Spec-Driven Development:** Define or update the spec/contract (goals, acceptance criteria, interfaces, and non-goals) before implementing features or breaking changes.
- **Test-Driven Development (TDD):** Write failing tests for each acceptance criterion first, implement the minimal code to pass, then refactor while keeping `pnpm test` green.
- **GitHub Project & Milestones:** Track task status in the [GitHub Project board](https://github.com/orgs/Antpolis/projects/14/views/1) (`Antpolis/newsdify` — https://github.com/Antpolis/newsdify). Use GitHub Milestones to represent specs and GitHub Issues (linked to their milestone) for tasks.

## Branching & Git Conventions

- **`spec/<id>`** (e.g. `spec/SPEC-001`): Main worktree branch for a spec/milestone.
- **`issue/<id>`** (e.g. `issue/1`): Task branch for an individual GitHub issue; opens PR and merges into its parent `spec/<id>` worktree branch.
- **`spec/<id>` → `master`:** Once the spec is verified, the `spec/<id>` worktree branch merges into `master`.
- **`dev`:** Shared integration branch used for development and UAT.

## Model Selection by Workload

Use the following model mapping when delegating work to specialist subagents or workers:

| Role / Workload | Model | Subagent Model ID |
| --- | --- | --- |
| **Strategist** | Neon Med | `Gemini Neon (Medium)` |
| **Tech Lead** | Neon Med | `Gemini Neon (Medium)` |
| **Builder / Worker** | Helium Fast | `Gemini Helium (Low)` |
| **Reviewer / QA** | Hydrogen Fast | `Gemini Hydrogen (Low)` |
| **Architect** | Carbon Fast | `Gemini Carbon (Low)` |

## Key Conventions

- **Package Boundary (`core`, `cli`, `sdk` only):** Never add new directories or packages under `packages/`. All business logic lives in `core`; anything exposed to user space (site development, plugin APIs, public theme UI components) lives in `sdk`. `sdk` and `cli` may depend on `core`; `core` must never import `@newsdify/sdk` or `@newsdify/cli` (enforced by ESLint).
- **Admin UI:** All admin UI code must live in `packages/core/src/ui` (Vue 3 SPA with `vue-router`).
- **Controllers:** Place API controllers under `packages/core/src/controllers/api/`. Auth routes are `/api/auth/*` (not `/api/admin/auth`).
- **Services:** Place services under `packages/core/src/service/<name>.service.ts` exporting `class <PascalName>Service` with `@Service()` / `@Inject()` from `@tsed/di`.
- **Repositories:** Place repositories under `packages/core/src/repo/<name>.repo.ts` exporting `class <PascalName>Repository`. Any service that deals directly with the database must be a repository in `packages/core/src/repo/`. Use `NEWSDIFY_DB` from `packages/core/src/db/client.ts` for DI.
- **Utilities:** Place plain utility helpers under `packages/core/src/ulti/<name>.ulti.ts`.
- **Hooks (Events & Filters):** Base classes live in `packages/core/src/hooks/event.hook.ts` (`EventHook`) and `packages/core/src/hooks/filter.hook.ts` (`FilterHook`), both supporting `order` (default `10`). Export hook names as `as const`, use `register*` prefixes, and prefer `before`/`after` lifecycle naming.
- **SDK vs. Core:** Plugins only import `@newsdify/sdk` (zero dependencies). Never import `@newsdify/core` internals from plugins.
- **Core Interfaces:** Place server/config interfaces in `packages/core/src/interfaces/` and re-export from `packages/core/src/interfaces/index.ts`.
- **Database:** PostgreSQL only (`host`, `port`, `username`, `password`, `database`) via **Drizzle ORM** (`drizzle-orm` + `pg` + `drizzle-kit`). No SQL `ENUM`s or `DEFAULT` values; see [docs/data-architecture.md](docs/data-architecture.md). Never log passwords or raw secrets/tokens.
- **Database Schemas:** Place each Drizzle table in its own file under `packages/core/src/db/schema/<name>.schema.ts` and re-export from `packages/core/src/db/schema/index.ts`. Exported table constants must be **PascalCase** with a `Schema` suffix (e.g. `UsersSchema`, `ContentMetadataSchema`), and all exports in schema files must be **PascalCase**.
- **DTOs:** Place database DTO interfaces under `packages/core/src/dto/<name>.dto.ts` and re-export from `packages/core/src/dto/index.ts`. Every exported interface in a `*.dto.ts` file must end with `Dto` (e.g. `TermDto`, `ContentDto`, `MediaDto`, `UserDto`). Reuse/extend base DTOs instead of duplicating fields.
- **Secrets:** Core strips `NEWSDIFY_SECRET_*` from `process.env` before importing any plugin code.
- **Site content:** Keep site config, installed plugin bundles, themes, and uploads under `site/`, separate from platform code in `packages/*`.
- **No `npm install` on host servers:** Plugins must be bundled into `dist/index.mjs` and pass the static scanner before loading.
- **Themes & SDK Components:** Public themes use Vue 3 SFCs (HTML/CSS-first, pre-bundled & statically scanned). All SDK-provided UI components must use the `N` prefix (e.g. `<NLink>`, `<NImage>`, `<NRichContent>`, `<NPagination>`).
