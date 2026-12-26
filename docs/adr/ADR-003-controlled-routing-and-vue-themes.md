# ADR-003: Controlled Content Routing, Express.js Host, and Vue Themes

- **Status:** Accepted
- **Date:** 2026-12-26

## Context

Newsdify needs a public theme and content-routing model that lets designers and developers author themes using **plain HTML and CSS as much as possible**, while dropping in reusable **SDK components** and preserving the strict architectural guarantees of a CMS:

- Site owners need WordPress-style, structured, SEO-friendly permalinks (e.g. `/:slug`, `/:category/:slug`, `/:year/:month/:slug`) that can be configured per site without code changes.
- Themes and developers must not be able to override or break core content URLs when switching themes.
- Designers should be able to build pages with standard HTML and scoped CSS without needing JavaScript boilerplate, while developers retain a clean path to add interactivity when needed.
- The platform already runs on **Express.js** inside `@newsdify/core` for plugin APIs (`ctx.routes`), `/ready`, secret stripping, and graceful shutdown (see [ADR-001](ADR-001-in-process-plugin-architecture.md)).

## Decision

1. **Keep Express.js as the HTTP host in `@newsdify/core`:** Request matching follows a strict, predictable order:
   1. System routes (`/ready`, `/health`)
   2. Core & plugin API routes (`/api/...` and manifest-scoped plugin `routesPrefix` via `ctx.routes`)
   3. Static assets (theme CSS/JS, `site/uploads/`)
   4. Catch-all content route (`*`) for public pages
2. **Core owns 100% of content routing:** Themes never define, register, or override routes.
3. **Framework-agnostic URL Resolver with `path-to-regexp`:** Public page requests pass through a core `resolveUrl()` function that:
   - Checks redirects first (issuing `301`/`302` when a slug or permalink structure changes, backed by `redirects` in [data-architecture.md](../data-architecture.md)).
   - Matches the incoming path against the site's configured permalink pattern using `path-to-regexp` (`match()`).
   - Resolves the content record from PostgreSQL (`contents` / `terms` in [data-architecture.md](../data-architecture.md)) and returns a typed page result (`home`, `article`, `category`, `page`, `not_found`).
4. **Swappable matcher, no route deregistration:** Because Express.js has no official API to deregister routes at runtime, permalink pattern changes swap a reference to the compiled `match()` function inside the catch-all handler rather than mutating Express internals (`app._router.stack`). Plugin and theme code changes continue to use graceful process replacement per [ADR-001](ADR-001-in-process-plugin-architecture.md).
5. **Vue Single-File Components (`.vue`) for public themes:** Themes use Vue 3 SFCs so designers and developers can write standard HTML (`<template>`) and scoped CSS (`<style scoped>`), with `<script setup>` optional for interactive behavior. Themes export components matching a fixed core-owned page contract (`NewsdifyTheme`), pre-bundled and statically scanned under the same supply-chain rules as [ADR-002](ADR-002-plugin-packaging-and-supply-chain-security.md), and rendered server-side via `vue/server-renderer`.
6. **`N`-prefixed SDK UI components:** All UI components provided by the SDK use the `N` prefix (e.g. `<NLink>`, `<NImage>`, `<NRichContent>`, `<NPagination>`, `<NArticleList>`). Backend `@newsdify/sdk` remains zero-dependency for plugins; Vue theme components live in a dedicated theme UI package.

## Consequences

### Positive
- Zero rewrite of `@newsdify/core`'s Express.js runtime, plugin `ctx.routes`, middleware, or graceful shutdown lifecycle.
- HTML/CSS-first authoring experience with built-in `<style scoped>` and zero-JS static pages, plus `<script setup>` when interactivity is needed.
- Clear visual distinction between standard HTML elements, custom theme elements, and official SDK components (`N` prefix).
- Safe theme switching: URLs, SEO metadata, and 301 redirects remain consistent regardless of the active theme.
- Fast template-compiled SSR via `vue/server-renderer` suited to 1-process-per-site hosting.
- Clean separation makes `resolveUrl()` straightforward to unit-test independently of HTTP.

### Trade-offs & Mitigations
- **Vue SFC build step:** Unlike runtime template engines (e.g. Liquid), Vue themes require a local build step (`Vite` + `@vue/compiler-sfc`) before installation. Mitigated by reusing the single-bundle + static-scanner pipeline from ADR-002 so no `npm install` or build runs on hosting servers.
- **Dynamic URLs vs. static router trees:** Configurable permalinks cannot rely on hardcoded route paths like `/articles/$slug`. Mitigated by the single catch-all route delegating to `resolveUrl()`.
- **Full-stack framework alternative deferred:** Moving to a full-stack meta-framework as the primary HTTP server is deferred until/unless Express.js becomes a measurable bottleneck or limitation.
