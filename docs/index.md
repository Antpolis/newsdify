# Newsdify Documentation

Welcome to the Newsdify documentation — a CMS built with **TypeScript**, **Node.js**, **Express.js** (**Ts.ED v8**), **Vite**, **Vue 3**, and **PostgreSQL**.

## Getting Started & Guides

- [AGENTS.md](../AGENTS.md) — Commands, branching workflow, and coding/lint conventions.
- [project-layout.md](project-layout.md) — Workspace packages, `packages/core/src/` folders, and dependency direction rules.
- [guides/user-guide.md](guides/user-guide.md) — How to use the Admin page (`/admin`).
- [guides/developer-guide.md](guides/developer-guide.md) — How to extend user space with plugins, hooks, and Vue themes.
- [guides/core-modules.md](guides/core-modules.md) — How built-in internal core modules work, activation precedence, and extension points.
- [guides/seo-module.md](guides/seo-module.md) — Built-in SEO module activation, settings, per-entity panel, sitemap/robots, redirects, and extension hooks.
- [guides/multilang-module.md](guides/multilang-module.md) — Built-in Multi-Lang module activation, path-prefix routing, theme localization, Admin UI i18n, SEO coordination, and migration runbook.
- [guides/wordpress-rest-migration-runbook.md](guides/wordpress-rest-migration-runbook.md) — Step-by-step WordPress REST API migration, GitHub sub-issue sync, and rollback runbook.

## Architecture

- [architecture/index.md](architecture/index.md) — Architecture overview, internal terms, technical direction, and folder separation.
- [architecture/application-architecture.md](architecture/application-architecture.md) — Controllers, services, repositories, DTOs, hooks, Admin SPA, and public themes.
- [architecture/technical-architecture.md](architecture/technical-architecture.md) — Runtime, HTTP/DI framework, database ORM, frontend stack, and ESLint guardrails.
- [architecture/data-architecture.md](architecture/data-architecture.md) — Base PostgreSQL schema, namespaced metadata, media relationships, auth sessions/tokens, and plugin storage.
- [architecture/infrastructure-architecture.md](architecture/infrastructure-architecture.md) — Hosting runtime, PostgreSQL, file storage, health checks, graceful reload, and multi-site isolation.

## Architecture Decision Records (ADRs)

- [ADR-001: In-Process Plugin Architecture](adr/ADR-001-in-process-plugin-architecture.md) — Website as the unit of execution, in-process plugins, graceful reload.
- [ADR-002: Plugin Packaging and Supply-Chain Security](adr/ADR-002-plugin-packaging-and-supply-chain-security.md) — Single-file ESM plugin bundles, static scanning, secret stripping.
- [ADR-003: Controlled Routing and Vue Themes](adr/ADR-003-controlled-routing-and-vue-themes.md) — Controlled content routing, Vue themes, and `N`-prefixed SDK components.
- [ADR-004: Session Decisions, Userspace Trust, and Future Isolation](adr/ADR-004-session-decisions-userspace-trust-and-future-isolation.md) — Trusted userspace model and future sandbox direction.
- [ADR-005: Core Module Architecture](adr/ADR-005-core-module-architecture.md) — Built-in internal core modules, static registration, activation precedence, and extension points.

## Specifications

- [SPEC-001: PostgreSQL Data Structure and Migrations](specs/SPEC-001-postgresql-data-structure-and-migrations.md)
- [SPEC-002: Administrative Page MVP](specs/SPEC-002-administrative-page-mvp.md)
- [SPEC-003: Public Site Vue Themes and UI SDK](specs/SPEC-003-public-site-vue-themes-and-ui-sdk.md)
- [SPEC-004: Typed UI Context and Public Middleware Pipeline](specs/SPEC-004-typed-ui-context-and-public-middleware-pipeline.md)
- [SPEC-006: Phase 1 Public Publication and Admin Readiness](specs/SPEC-006-phase-1-public-publication-and-admin-readiness.md)
- [SPEC-008: Core Module Architecture](specs/SPEC-008-core-module-architecture.md)
- [SPEC-009: Built-in SEO Module](specs/SPEC-009-builtin-seo-module.md)
- [SPEC-010: Built-in Multi-Lang Module](specs/SPEC-010-builtin-multilang-module.md)
