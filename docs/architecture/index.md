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
- **Extensibility:** Event-driven microkernel with **in-process plugins** registered through `@newsdify/sdk` (`events`, `filters`, `routes`, `services`, `data`, `logger`).
- **Plugin updates:** Graceful application process replacement (readiness check at `/ready` → traffic switch → `SIGTERM` graceful shutdown), rather than hot module replacement (HMR) or IPC-based plugin hosts.
- **Hosting isolation:** Per-website OS user/container isolation, with a shared read-only core on multi-site hosts.
- **Supply-chain security:** Plugins are distributed as **single pre-bundled ESM files** (`dist/index.mjs`) with a declarative `plugin.json` manifest. No `npm install` runs on hosting servers. Secrets (`NEWSDIFY_SECRET_*`) are stripped from `process.env` before plugins load.

```text
Hosting Supervisor (provisioning, health checks, reload, rollback)
  |
  v
Website Runtime — Node.js / Express.js (1 process per site)
  |-- Core: @newsdify/core (HTTP, config, secrets, data, error isolation)
  |-- Contract: @newsdify/sdk (PluginContext, definePlugin)
  |-- Site Plugins: site/plugins/* (pre-bundled, manifest-scoped)
  v
PostgreSQL + Site File Storage (site/uploads/)
```

---

## Architecture Documents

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

See [data-architecture.md](data-architecture.md) for the base PostgreSQL schema, and [ADR-001](adr/ADR-001-in-process-plugin-architecture.md), [ADR-002](adr/ADR-002-plugin-packaging-and-supply-chain-security.md), and [ADR-003](adr/ADR-003-controlled-routing-and-vue-themes.md) for the full decision records.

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
│   │       ├── interfaces/           # Server & config interfaces (SiteConfig, DatabaseConfig, StartServerOptions)
│   │       ├── runtime.ts            # Plugin loader, events, filters, routes, error isolation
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
