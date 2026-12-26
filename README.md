# Newsdify

A fresh approach to **rethinking the CMS** — built with **TypeScript**, **Node.js**, **Express.js**, and **PostgreSQL**.

Newsdify treats the **website** as the unit of execution, isolation, deployment, and scaling — using in-process, pre-bundled ESM plugins with graceful process replacement and strict supply-chain security guardrails.

---

## Prerequisites

- **Node.js** 22+ (LTS)
- **pnpm** 9+
- **PostgreSQL** (required for production databases; the prototype runtime currently includes an in-memory store for local testing)

---

## Quick Start

```bash
# 1. Install dependencies
pnpm install

# 2. Build all packages (sdk, ui, core, cli, admin)
pnpm build

# 3. Bundle, security-scan, and install the sample plugin into site/default/plugins/
pnpm newsdify plugin build plugins/commerce --out site/default/plugins/commerce

# 4. Bundle, security-scan, and install the default theme into site/default/themes/
pnpm newsdify theme build themes/default --out site/default/themes/default

# 5. Start the local development server
pnpm dev
```

Once running, check the health, readiness, and admin endpoints:

- `GET http://localhost:3000/health`
- `GET http://localhost:3000/ready`
- `GET http://localhost:3000/admin` (Admin SPA — redirects to `/admin/login` when unauthenticated)
- `GET http://localhost:3000/admin/login`
- `GET http://localhost:3000/admin/setup` (Setup Wizard placeholder)
- `GET http://localhost:3000/plugins/commerce/products`

### Admin MVP & Bootstrap Account

When starting against a PostgreSQL database with an empty `users` table, `@newsdify/core` idempotently creates a single temporary `admin` user (`scrypt`-hashed password, logged as a `WARN` without ever printing the password).

Override the bootstrap credentials with environment variables before starting:

- `NEWSDIFY_SECRET_ADMIN_EMAIL` (default: `admin@newsdify.local`)
- `NEWSDIFY_SECRET_ADMIN_PASSWORD` (default: generated temporary password when unset — set explicitly for repeatable local access)

Like all `NEWSDIFY_SECRET_*` variables, these are stripped from `process.env` before any plugin code is loaded. Once signed in at `/admin/login`, you can use:

- **Dashboard (`/admin`)** — Quick Article Posting widget
- **Contents (`/admin/contents`)** — Create/edit/filter/search `article` and `page` records, link Terms & Media
- **Terms (`/admin/terms`)** — Manage `category` and `tag` hierarchies and cover media
- **Media (`/admin/media`)** — Upload files to `site/uploads/`, edit `alt` text, link Terms, and safely delete unreferenced items

### Running with the CLI

```bash
pnpm newsdify start \
  --site ./site \
  --plugins-dir ./site/plugins \
  --uploads-dir ./site/uploads \
  --db-host localhost \
  --db-port 5432 \
  --db-user newsdify \
  --db-password secret \
  --db-name newsdify \
  --port 3000
```

You can also pass database credentials via `NEWSDIFY_SECRET_DB_*` environment variables (`_HOST`, `_PORT`, `_USERNAME`, `_PASSWORD`, `_DATABASE`). Core strips all `NEWSDIFY_SECRET_*` variables from `process.env` before loading any plugin code.

### Running Database Migrations

Migrations are explicit and idempotent — `newsdify start` and `newsdify dev` never run migrations automatically:

```bash
pnpm newsdify db migrate \
  --db-host localhost \
  --db-port 5432 \
  --db-user newsdify \
  --db-password secret \
  --db-name newsdify
```

Missing flags fall back to `NEWSDIFY_SECRET_DB_*` (`_HOST`, `_PORT`, `_USERNAME`, `_PASSWORD`, `_DATABASE`). The command exits `0` on success (including idempotent re-runs) and `1` on invalid config or migration failure without printing passwords.

---

## How to Develop

### Repository Layout

```text
packages/
  sdk/      # @newsdify/sdk  — zero-dependency plugin contract
  ui/       # @newsdify/ui   — Vue 3 N-prefixed theme components & page context types
  core/     # @newsdify/core — Express.js website runtime
  cli/      # @newsdify/cli  — unified `newsdify` CLI (start, dev, plugin build, theme build, lint)
plugins/    # Plugin source workspaces (e.g. plugins/commerce)
themes/     # Theme source workspaces (e.g. themes/default)
site/       # Per-site owned content: site/<site-id>/ (e.g. site/default/{plugins,themes,uploads})
docs/       # Architecture docs and ADRs
```

### Creating a Plugin

1. Create `plugins/<id>/plugin.json` declaring the plugin's `id`, `name`, `version`, `entry` (`./dist/index.mjs`), and required `permissions` (`collections`, `routesPrefix`).
2. Create `plugins/<id>/src/index.ts` using `definePlugin` from `@newsdify/sdk`.
3. Bundle, security-scan, and install it into `site/plugins/`:

```bash
pnpm newsdify plugin build plugins/<id> --out site/plugins/<id>
```

The static scanner blocks forbidden APIs (`child_process`, raw `fs`/`net`/`vm`, `process.env`, `eval`, `new Function`).

---

## How to Test

Run the automated test suite for `@newsdify/core` and `@newsdify/cli`:

```bash
pnpm test
```

Run a full build, test, and lint check:

```bash
pnpm build && pnpm test && pnpm lint
```

Run the live PostgreSQL integration tests (skipped automatically when unset):

```bash
NEWSDIFY_TEST_DB_HOST=127.0.0.1 \
NEWSDIFY_TEST_DB_PORT=5432 \
NEWSDIFY_TEST_DB_USERNAME=newsdify \
NEWSDIFY_TEST_DB_PASSWORD=newsdify \
NEWSDIFY_TEST_DB_DATABASE=newsdify \
pnpm test
```

---

## Documentation

- [Architecture & Technical Direction](docs/architecture.md)
- [Data Architecture (PostgreSQL Schema)](docs/data-architecture.md)
- [ADR-001: In-Process Plugin Architecture](docs/adr/ADR-001-in-process-plugin-architecture.md)
- [ADR-002: Plugin Packaging & Supply-Chain Security](docs/adr/ADR-002-plugin-packaging-and-supply-chain-security.md)
- [ADR-003: Controlled Content Routing & Vue Themes](docs/adr/ADR-003-controlled-routing-and-vue-themes.md)
- [AGENTS.md](AGENTS.md) — Guide for AI coding agents working in this repo.
