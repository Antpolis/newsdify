# Newsdify Architecture & Technical Direction

Newsdify is a project **rethinking the CMS** — built with **TypeScript** and **Node.js**. It aims for simple, extensible content management designed natively for the Node.js ecosystem and multi-site shared hosting.

---

## Internal Terms

- **User space:** Everything inside `site/` — the designer and developer code space (themes, plugins, and site configuration). User space is only exposed through `@newsdify/sdk` (including `@newsdify/sdk/ui`) and must never reference or import any code directly from `@newsdify/core`.
- **Core / Platform space:** Everything inside `packages/` (`core`, `cli`, and `sdk`). All business logic lives in `core`; `sdk` and `cli` are thin wrappers exposing platform capabilities to user space and operators.

---

## 1. Architecture Overview

- **Unit of execution:** The **website** is the unit of execution, isolation, deployment, and scaling — not the plugin.
- **Application architecture:** Modular monolith running on **Express.js** (1 Node.js process per website).
- **Extensibility:** Event-driven microkernel exposed through `@newsdify/sdk` (`events`, `filters`, `routes`, `services`, `data`, `logger`). **Current implementation:** plugins and themes execute in-process. **Future, non-blocking target:** one restricted userspace sandbox per website, shared by plugins, executable themes, and custom site code; core remains outside it. The runner and bridge are not yet implemented.
- **Plugin updates:** Graceful application process replacement (readiness check at `/ready` → traffic switch → `SIGTERM` graceful shutdown), rather than hot module replacement (HMR) or IPC-based plugin hosts.
- **Hosting isolation:** Per-website OS user/container isolation, with a shared read-only core on multi-site hosts.
- **Supply-chain security:** Plugins are distributed as **single pre-bundled ESM files** (`dist/index.mjs`) with a declarative `plugin.json` manifest. No `npm install` runs on hosting servers. Secrets (`NEWSDIFY_SECRET_*`) are stripped from `process.env` before plugins load.

```text
Hosting Supervisor (provisioning, health checks, reload, rollback)
  |
  v
Website Runtime — Node.js / Express.js (1 process per site)
  |-- Core: @newsdify/core (HTTP, config, secrets, data, error isolation)
  |   `-- Core Modules: packages/core/src/modules/* (compiled with core, gated by ModuleManager)
  |-- Contract: @newsdify/sdk (PluginContext, definePlugin)
  |-- Site Plugins: site/plugins/* (pre-bundled, manifest-scoped)
  v
PostgreSQL + Site File Storage (site/uploads/)
```

---

## Plugin Trust & Risk Acceptance

### Current model: trusted sites and plugins

The current administrator-trusted, in-process model is sufficient for MVP deployment and first-phase usage. Installing site code or plugins grants execution within that website's Node.js runtime. Administrators must trust what they install; malicious code may compromise its site's runtime, data, and accessible secrets. This is accepted risk, not an implemented sandbox.

Keep SDK-only platform access conventions, scoped operations, static scanning, safe logging, and hosting safeguards. Load environment configuration once, retain secrets internally, strip `NEWSDIFY_SECRET_*` before plugins load, and do not reload them afterward. These are practical defense-in-depth, not proof that arbitrary code is safe.

### Future target: one userspace sandbox per site

If usage justifies stronger isolation, the intended direction is one restricted runtime per site, shared by plugins, executable themes, and custom site code. Trusted provider CLI/core would remain outside it, exposing site-bound SDK capabilities as the only privileged gateway. Site configuration, uploads, and static files remain user-controlled data, not automatically executable code. No per-plugin isolation is intended within the shared sandbox.

This direction is **not an MVP/deployment blocker, an active implementation commitment, or a compatibility gate for current features**. Prefer clear contracts and avoid unnecessary platform coupling where practical, but do not build speculative bridge layers, select runners, or require feasibility work now. Platform coverage, reload behavior, network capabilities, and resource limits are future design inputs—not current acceptance criteria.

Reassess when real users, customer requests, hosting requirements, or demonstrated risks justify the cost. A future implementation would need to evaluate runtime compatibility, SDK contracts, theme SSR, development behavior, and isolation verification before making security promises. Existing direct host imports and rendering remain acceptable under the current trusted model.

The current execution decisions in [ADR-001](../adr/ADR-001-in-process-plugin-architecture.md) and packaging safeguards in [ADR-002](../adr/ADR-002-plugin-packaging-and-supply-chain-security.md) remain applicable. The sandbox direction does not supersede them for current delivery.

## Architecture Documents

- [ADR-004: Session decisions and future userspace isolation](../adr/ADR-004-session-decisions-userspace-trust-and-future-isolation.md) — Discussion minutes, current trust acceptance, configuration/build context, and deferred sandbox direction.
- [ADR-005: Core Module Architecture](../adr/ADR-005-core-module-architecture.md) — First-party built-in core modules (`packages/core/src/modules/`), Admin UI module slots (`packages/core/src/ui/modules/`), activation precedence, and live gating.

- **Built-in core modules vs. core features vs. external plugins:** First-party optional core modules live inside `packages/core/src/modules/<id>/` (with Admin UI under `packages/core/src/ui/modules/<id>/`), register statically via `BUILT_IN_MODULES`, compile with `@newsdify/core`, and remain gated by `ModuleManager` (`newsdify.config.json` > `settings` > `false`). **Module database rule:** core modules must not alter baseline core database tables (`contents`, `terms`, `users`, `media`, `settings`, `redirects`, etc.); adding new module-owned tables or reusing namespaced metadata/settings is allowed. Features requiring baseline core table changes must be built as core features. Built-in modules currently include `seo` ([docs/guides/seo-module.md](../guides/seo-module.md)). Multi-Language (`packages/core/src/multilang/`, Admin UI under `packages/core/src/ui/multilang/`) is an always-on **core feature** ([docs/guides/multilang-module.md](../guides/multilang-module.md)) because `contents` and `terms` directly reference `locale` and `translation_group_id`. External plugins remain under `site/plugins/<id>`, pre-bundled and restricted to `@newsdify/sdk`.

- [application-architecture.md](application-architecture.md) — Controllers, services, repositories, DTOs, hooks, Admin SPA, and public themes.
- [technical-architecture.md](technical-architecture.md) — Runtime, HTTP/DI framework, database ORM, frontend stack, and ESLint guardrails.
- [data-architecture.md](data-architecture.md) — Base PostgreSQL schema, namespaced metadata, media relationships, auth sessions/tokens, and plugin storage.
- [infrastructure-architecture.md](infrastructure-architecture.md) — Hosting runtime, PostgreSQL, file storage, health checks, graceful reload, and multi-site isolation.

---

## 2. Technical Direction

| Area | Choice | Notes |
| --- | --- | --- |
| **Language** | TypeScript | Strict mode, shared `tsconfig.base.json` |
| **Runtime** | Node.js LTS | 1 supervised process per website |
| **HTTP Framework** | Express.js | Plugin routes mounted under manifest `routesPrefix` |
| **Public Themes** | Vue 3 SFCs | HTML/CSS-first themes with `N`-prefixed SDK components; pre-bundled & scanned |
| **Database** | PostgreSQL + Drizzle ORM | Only supported database (`host`, `port`, `username`, `password`, `database`); `drizzle-orm` + `pg` + `drizzle-kit` |
| **Package Manager** | pnpm workspaces | Strict `node_modules` prevents phantom dependencies; stricter script controls |
| **Plugin Packaging** | Single ESM bundle (`esbuild`) | No `node_modules` or `postinstall` scripts on production hosts |
| **Static Scanning** | `@newsdify/cli` scanner | Blocks `child_process`, raw `fs`/`net`/`vm`, `process.env`, `eval`, `new Function` |
| **CLI** | `newsdify` (`@newsdify/cli`) | `start`, `dev`, `plugin build` |
| **Deployment** | Read-only core + `SITE_DIR` | Same contract for shared hosting, Docker, and self-hosting |

See [data-architecture.md](data-architecture.md) for the base PostgreSQL schema, and [ADR-001](../adr/ADR-001-in-process-plugin-architecture.md), [ADR-002](../adr/ADR-002-plugin-packaging-and-supply-chain-security.md), [ADR-003](../adr/ADR-003-controlled-routing-and-vue-themes.md), [ADR-004](../adr/ADR-004-session-decisions-userspace-trust-and-future-isolation.md), and [ADR-005](../adr/ADR-005-core-module-architecture.md) for the full decision records.

---

## 3. Folder Separation

```text
newsdify/
├── .agents/                          # Agent rules and workflows
│   ├── rules/architecture.md         # Non-negotiable architectural guardrails
│   └── skills/create-plugin/         # Procedure for creating, bundling & scanning plugins
├── docs/                             # Architecture docs & ADRs
│   ├── architecture.md               # This document
│   ├── data-architecture.md          # Base PostgreSQL schema & data model
│   └── adr/                          # Architecture Decision Records
├── packages/                         # Platform code (owned by Newsdify)
│   ├── sdk/                          # @newsdify/sdk — zero-dependency plugin contract
│   │   └── src/index.ts              # Types, PluginContext, definePlugin()
│   ├── core/                         # @newsdify/core — Express.js website runtime
│   │   └── src/
│   │       ├── interfaces/           # Server & config interfaces (SiteConfig, DatabaseConfig, CoreModuleDefinition)
│   │       ├── modules/              # Built-in core modules (static BUILT_IN_MODULES registry & ModuleManager)
│   │       ├── ui/                   # Admin Vue 3 SPA (includes ui/modules/<id>/ for module Admin UI)
│   │       ├── runtime.ts            # Plugin & module loader, events, filters, routes, error isolation
│   │       ├── data.ts               # Scoped data store enforcing plugin.json permissions
│   │       ├── secrets.ts            # Strips NEWSDIFY_SECRET_* from process.env at boot
│   │       ├── server.ts             # startWebsiteServer() entrypoint & graceful shutdown
│   │       └── index.ts              # Public exports
│   └── cli/                          # @newsdify/cli — unified `newsdify` CLI
│       └── src/
│           ├── bin.ts                # `start`, `dev`, `plugin build` commands
│           ├── plugin-build.ts       # esbuild single-file ESM bundler & installer
│           └── scanner.ts            # Static security scanner for forbidden APIs
├── plugins/                          # Plugin source workspaces (e.g. commerce)
│   └── commerce/
│       ├── plugin.json               # Declarative manifest & permissions
│       ├── src/index.ts              # Plugin source code
│       └── dist/index.mjs            # Generated single-file ESM bundle
└── site/                             # Website content (default --site dir; any path allowed)
    ├── newsdify.config.json          # Site metadata & config
    ├── plugins/                      # Installed, pre-bundled plugin artifacts
    ├── themes/                       # Site themes & templates
    ├── public/                       # Root-level static files (robots.txt, favicon.ico, etc.)
    └── uploads/                      # User-uploaded media
```

### Key Boundaries

- **`packages/sdk` vs. `packages/core`:** `sdk` is the **contract** plugins import (zero dependencies); `core` is the **engine** that implements `PluginContext` and enforces security boundaries.
- **`packages/*` vs. `site/`:** `packages/*` is the upgradable **platform**; `site/` is **site-owned data**. On shared hosting, a single read-only core release serves many isolated `SITE_DIR` directories:
  ```bash
  newsdify start --site /var/www/sites/site-1 --port 3001
  ```
- **`plugins/` vs. `site/plugins/`:** `plugins/` holds source code during development; `site/plugins/` holds only the scanned, pre-bundled artifacts (`plugin.json` + `dist/index.mjs`).
