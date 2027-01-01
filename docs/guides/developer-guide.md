# Developer Guide — Extending User Space

Guide to extending Newsdify in **user space** (`<site-dir>`, default `./site`) using `@newsdify/sdk` and `@newsdify/sdk/ui`.

> **Boundary rule:** User-space code (plugins and themes) must only import from `@newsdify/sdk` or `@newsdify/sdk/ui` — never from `@newsdify/core` directly.

## Introduction: Libraries & Why We Use Them

| Library | Role | Why |
| --- | --- | --- |
| **TypeScript** | Language | Type safety across core, CLI, SDK, and plugins (`allowImportingTsExtensions` + `rewriteRelativeImportExtensions`). |
| **Express.js 5 + Ts.ED v8** | HTTP & DI | Standard Express middleware ecosystem paired with decorator-based `@Controller()`, `@Service()`, and `@Inject()` DI. |
| **Vue 3** | Themes & Admin UI | HTML/CSS-first `.vue` SFCs for designers on public SSR themes (zero client JS in v1) and a reactive SPA for `/admin/*`. |
| **Vite + esbuild** | Build & Bundling | Fast builds for the server, Admin SPA, SDK, and single-file pre-bundled plugin/theme outputs (no `npm install` on servers). |
| **PostgreSQL + Drizzle ORM** | Database | Reliable relational storage with type-safe schemas and migrations (`drizzle-kit`). |
| **uuid (v11)** | IDs & Validation | Standard RFC 9562 UUIDv7 generation and validation (`validate()`), avoiding custom regex wrappers. |

## How Routing Works

Core owns **100% of route precedence** so plugins and themes cannot shadow platform endpoints:

1. **Static uploads:** `/uploads/*`
2. **Core APIs:** `/health`, `/ready`, `/api/auth/*`, `/api/admin/*` (unknown `/api/admin/*` always returns JSON `404`)
3. **Admin SPA:** `/admin/assets/*` and `/admin/*` fallback → `dist/ui/index.html` (`vue-router` handles client-side navigation)
4. **Plugin routes:** Mounted under each plugin's declared `routesPrefix` in `plugin.json`
5. **Theme assets:** `/themes/:themeId/*`
6. **Public static files:** `<site-dir>/public/*` (e.g. `/robots.txt`, `/favicon.ico`; `index: false`, dotfiles ignored)
7. **Public SSR catch-all:** Dynamic DB-driven routing for `/`, `/category/:slug`, `/article/:slug`, `/:slug`, and `redirects` lookup, rendered via Vue 3 SSR.

## How to Start Development

```bash
# 1. Install workspace dependencies
pnpm install

# 2. Build sdk, core, and cli
pnpm build

# 3. Verify linting and tests
pnpm lint
pnpm test

# 4. Run database migrations
pnpm newsdify db migrate --db-host localhost --db-port 5432 --db-user newsdify --db-password <pass> --db-name <db>

# 5. Start the local dev server (uses ./site)
pnpm dev
```

Once running:
- **Public site:** `http://localhost:3000/`
- **Admin UI:** `http://localhost:3000/admin`
- **Health checks:** `http://localhost:3000/health` and `http://localhost:3000/ready`

## 1. Building a Plugin

Plugins live under `plugins/<id>/` with a `plugin.json` manifest and an entry file exporting `definePlugin(...)`.

```ts
import { definePlugin } from "@newsdify/sdk";

export default definePlugin({
  id: "my-plugin",
  async setup(ctx) {
    ctx.logger.info("Plugin loaded");

    // Register a custom route
    ctx.routes.get("/hello", () => ({ ok: true }));

    // Register a hook (userspace sourceId defaults to "user" and cannot be "core")
    ctx.events.on("content.created", (payload) => {
      ctx.logger.info("Content created", { payload });
    });

    ctx.filters.register("content.bodyHtml", (payload) => payload);
  }
});
```

Build, statically scan, and install into a site:

```bash
pnpm newsdify plugin build plugins/<id> --out site/plugins/<id>
```

## 2. Building a Vue 3 Theme

Themes live under `themes/<id>/` with `theme.json`, `Layout.vue`, and root template files (`index.vue`, `home.vue`, `category.vue`, `article.vue`, `page.vue`, `404.vue`).

- Use plain `<template>` HTML and `<style scoped>` CSS — page context (`site`, `article`, `page`, `articles`, `category`, `categories`, `pagination`, `route`) is provided automatically without `<script>` boilerplate.
- Use `N`-prefixed SDK components from `@newsdify/sdk/ui`: `<NLink>`, `<NImage>`, `<NRichContent>`, `<NArticleList>`, `<NCategoryList>`, `<NPagination>`, `<NDate>`, `<NBreadcrumb>`, `<NMenu>`.

Build, statically scan, and install into a site:

```bash
pnpm newsdify theme build themes/<id> --out site/themes/<id>
```

## 3. Running Locally

```bash
pnpm dev   # Starts local server using ./site
```

After updating a plugin or theme bundle, restart the site process (or trigger graceful reload in hosting) so the new bundle is loaded cleanly.

## 4. SDK UI Components (`@newsdify/sdk/ui`)

All 9 public-theme components use the `N` prefix and are registered globally in every SSR theme request:

- [`<NLink>`](developer/components/NLink.md) — Sanitized anchor link with automatic external attributes.
- [`<NImage>`](developer/components/NImage.md) — Image renderer from `PublicMedia` or `src`.
- [`<NRichContent>`](developer/components/NRichContent.md) — Pre-sanitized HTML content wrapper.
- [`<NArticleList>`](developer/components/NArticleList.md) — Article card list with custom `item` slot.
- [`<NCategoryList>`](developer/components/NCategoryList.md) — Category/term link list.
- [`<NPagination>`](developer/components/NPagination.md) — Accessible page navigation links.
- [`<NDate>`](developer/components/NDate.md) — UTC-formatted `<time>` element.
- [`<NBreadcrumb>`](developer/components/NBreadcrumb.md) — Accessible breadcrumb trail.
- [`<NMenu>`](developer/components/NMenu.md) — Managed navigation menu rendered by slug with nested items and active states.

## 5. How-To Guides

- [How to Create a Plugin](developer/how-tos/create-plugin.md)
- [How to Create a Theme](developer/how-tos/create-theme.md)
- [How to Create a New Site](developer/how-tos/create-site.md)
