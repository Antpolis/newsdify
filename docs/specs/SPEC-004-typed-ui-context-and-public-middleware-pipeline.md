---
id: SPEC-004
title: Typed UI Context & Public Middleware Pipeline
status: Approved (Ready for Execution)
owner: strategist (Business Sections) / tech-lead (Technical Sections)
repo: Antpolis/newsdify
milestone: https://github.com/Antpolis/newsdify/milestone/4
depends_on:
  - SPEC-001 (Milestone #1)
  - SPEC-002 (Milestone #2)
  - SPEC-003 (Milestone #3)
created: 2026-12-27
updated: 2026-12-27
sources_of_truth:
  - docs/adr/ADR-003-controlled-routing-and-vue-themes.md
  - docs/adr/ADR-002-plugin-packaging-and-supply-chain-security.md
  - docs/architecture/index.md
  - docs/architecture/data-architecture.md
  - docs/specs/SPEC-003-public-site-vue-themes-and-ui-sdk.md
  - AGENTS.md
---

# SPEC-004: Typed UI Context & Public Middleware Pipeline

## 1. Problem Statement

`SPEC-003` delivered the initial public Vue 3 SSR rendering layer, but its runtime architecture couples URL resolution, ad-hoc flat page data (`PublicPageContext` with custom `Public*` types), template name lookup, and SSR rendering into a single monolithic catch-all handler in `packages/core/src/runtime.ts`:

- **No Express middleware boundary:** Because URL resolution is not an Express middleware attaching context to `req`, downstream middlewares (such as private/draft-route guards, canonical URL redirectors, auth/paywall checks, or plugin public middlewares) cannot inspect, mutate, or short-circuit a resolved page before rendering.
- **Ad-hoc flat context instead of typed DTOs:** `PublicPageContext` duplicates content/term shapes instead of reusing core DTOs (`ContentDto`, `TermDto`, `MediaDto`), making user-space helpers and custom content types/taxonomies awkward to type and extend.
- **Pre-existing package boundary violation:** `packages/core` currently imports `@newsdify/sdk` and `@newsdify/sdk/ui` (inverting the `AGENTS.md` rule that `core` must never import `@newsdify/sdk`), causing `pnpm lint` failures and an inverted build order (`sdk → core → cli`).

## 2. Business Value

- **Composable, middleware-driven public routing:** Separating `resolveContext` from `resolveTemplate` via Express middleware enables private/draft preview guards, unified DB + canonical redirects, and plugin public middlewares without hacking core routing.
- **First-class extensibility for custom content types & taxonomies:** Modeling pages through `BaseUiContext<TData>` → `ContentContext` (`type`: `"home"`, `"page"`, `"article"`, or custom) and `TermContext` (`taxonomy`: `"category"`, `"tag"`, or custom) aligns public rendering directly with Newsdify's extensible PostgreSQL schema.
- **Cleaner theme & plugin DX in `@newsdify/sdk/ui`:** Reusable PascalCase helpers (`UseUiContext()`, `BuildSeoMeta()`/`UseSeoMeta()`, `BuildBreadcrumbs()`, `BuildPaginationLinks()`, `GetCoverMedia()`, `GetPrimaryTerm()`) eliminate boilerplate in themes and plugins, enforced by ESLint on `packages/sdk`.
- **Restored architectural hygiene:** Enforces the `core → sdk → cli` package boundary so `pnpm lint`, `pnpm build`, and `pnpm test` remain green.

## 3. Success Metrics

Delivery of `SPEC-004` is successful when all of the following are verifiably true:

1. **5-Stage Public Middleware Pipeline Works End to End:** `resolveContextMiddleware` → `redirectMiddleware` → `privateRouteGuardMiddleware` → `pluginPublicMiddlewareRunner` → `resolveTemplateMiddleware` executes in order on public `GET`/`HEAD` requests.
2. **Typed UI Context Hierarchy Replaces `PublicPageContext`:** `BaseUiContext<TData>`, `ContentContext`, `TermContext`, `NotFoundContext`, and `UiContext` (backed by `ContentDto`, `TermDto`, `MediaDto`) are defined in `@newsdify/core`, re-exported via `@newsdify/sdk/ui`, and consumed by all `N*` components and `site/themes/default`.
3. **Redirects & Private Route Guard Verified:** Both DB `redirects` and canonical URL mismatches (e.g. trailing slash) redirect safely with loop protection; unauthenticated requests to draft/private content receive `404` while authorized users can preview with `Cache-Control: private, no-store`.
4. **Custom Content Types & Taxonomies Supported:** Explicit URL pattern registry supports built-in (`/`, `/category/:slug`, `/tag/:slug`, `/article/:slug`, `/:slug`) and custom content-type/taxonomy patterns with boot-time collision validation.
5. **Clean Package Boundary & Green Checks:** Zero `core → sdk` imports remain, root build order is `core → sdk → cli`, and `pnpm lint && pnpm build && pnpm test` pass completely.

## 4. Goals

1. Define `BaseUiContext<TData>`, `ContentContext`, `TermContext`, `NotFoundContext`, `UiContext`, `Symbol.for` injection keys, and Express `Request.uiContext` augmentation in `@newsdify/core`, and fix the `core → sdk` package boundary.
2. Build an explicit URL Pattern Registry (built-in + custom content types & taxonomies) with `RedirectRepository` and `createResolveContextMiddleware`.
3. Implement `createRedirectMiddleware`, `createPrivateRouteGuardMiddleware`, and `PluginContext` public middleware registration + isolated runner.
4. Refactor `resolveTemplate(context, options)` to render the matched Vue theme template to an HTML string and wire the 5-stage pipeline in `runtime.ts` and `packages/cli/src/bin.ts`.
5. Migrate `@newsdify/sdk/ui` components to `UiContext`, add PascalCase user-space helpers (`UseUiContext`, `IsContentContext`, `IsTermContext`, `IsNotFoundContext`, `BuildSeoMeta`/`UseSeoMeta`, `BuildBreadcrumbs`, `BuildPaginationLinks`, `GetCoverMedia`, `GetPrimaryTerm`), and add an ESLint `@typescript-eslint/naming-convention` rule enforcing PascalCase on exported functions/methods in `packages/sdk`.
6. Migrate `site/themes/default/*.vue` to `UiContext` + SDK helpers and verify end-to-end with integration tests.

## 5. Non-Goals

- **Backward-compatibility bridge for `PublicPageContext`:** Clean replacement across `@newsdify/sdk/ui` and `site/themes/default`.
- **Admin UI for editing permalink patterns or custom content-type schemas:** Deferred to a future spec.
- **Client-side Vue hydration or SPA transitions:** Public themes remain pure SSR HTML + extracted scoped CSS.
- **Full-page HTML caching / CDN invalidation:** Out of scope for `SPEC-004`.

## 6. Stakeholders

| Stakeholder | Role / Interest | Primary Need from SPEC-004 |
| --- | --- | --- |
| **Founder / Platform Owner** | Architecture & extensibility | Clean middleware pipeline, custom content-type/taxonomy support, and strict `core → sdk → cli` boundary. |
| **Theme Authors** | Build Vue 3 public themes | Typed `UiContext`, `useUiContext()`, and SEO/breadcrumb/pagination helpers without boilerplate. |
| **Plugin Developers** | Extend public site behavior | Public Express middleware hook on `PluginContext` with typed `req.uiContext` access. |
| **Editors / Reviewers** | Preview draft content safely | Authorized draft preview while keeping unpublished slugs hidden (`404`) from the public. |

## 7. Constraints

- **3-Package Boundary (`AGENTS.md`):** Only `packages/core`, `packages/cli`, and `packages/sdk` may exist; `core` must never import `@newsdify/sdk` or `@newsdify/cli`.
- **Zero-Dependency Backend SDK:** `@newsdify/sdk` backend entry remains zero-dependency; UI helpers live under `@newsdify/sdk/ui`.
- **PostgreSQL & Repositories:** Database access uses Drizzle ORM via repositories in `packages/core/src/repo/` (no SQL `ENUM`s or `DEFAULT`s).
- **ADR-003 Route Ordering:** Public middleware pipeline mounts strictly last after system, API, admin, plugin API, theme asset, and static public routes.

---

## 8. Functional Requirements

1. **UI Context Types (`packages/core/src/interfaces/ui-context.ts`):**
   - `BaseUiContext<TData>` includes `kind: "content" | "term" | "not_found"`, `statusCode: number`, `requestUrl: string`, `canonicalUrl: string`, `redirect?: UiRedirectTarget`, `site: UiSiteInfo`, `seo: UiSeoMeta`, `categories: TermDto[]`, `data: TData`.
   - `ContentContext extends BaseUiContext<ContentDto | null>` with `kind: "content"`, `type: "home" | "page" | "article" | (string & {})`, `items?: ContentDto[]`, `pagination?: UiPagination | null`.
   - `TermContext extends BaseUiContext<TermDto>` with `kind: "term"`, `taxonomy: "category" | "tag" | (string & {})`, `items: ContentDto[]`, `pagination: UiPagination`.
   - `NotFoundContext extends BaseUiContext<null>` with `kind: "not_found"`, `statusCode: 404`, `data: null`.
   - `UiContext = ContentContext | TermContext | NotFoundContext`.
   - Express `Request` is augmented with `uiContext?: UiContext`.
2. **URL Pattern Registry & `resolveContextMiddleware`:**
   - Supports built-in patterns: `/` (`home`), `/category/:slug` (`taxonomy: "category"`), `/tag/:slug` (`taxonomy: "tag"`), `/article/:slug` (`type: "article"`), `/:slug` (`type: "page"`).
   - Supports registering custom content-type and taxonomy URL patterns with boot-time validation against reserved core prefixes and duplicate/conflicting prefixes.
   - Checks `RedirectRepository` first; if matched and safe, attaches context with `redirect: { to, statusCode, source: "db" }` rather than calling `res.redirect()` directly.
   - Loads single-entity `ContentContext` by `(type, slug)` regardless of `status` so `privateRouteGuardMiddleware` can enforce access; feed/archive listings strictly query `status = "published"`.
3. **Downstream Middlewares:**
   - `createRedirectMiddleware()`: executes `res.redirect(statusCode, to)` for DB redirects or `301` for canonical URL mismatches (`ctx.canonicalUrl !== ctx.requestUrl`), with `isSafeRedirectTarget` and loop guard (`to !== requestUrl`).
   - `createPrivateRouteGuardMiddleware(deps)`: when `ctx.kind === "content" && ctx.data && ctx.data.status !== "published"`, verifies auth via `authenticateRequest(db, req)`; replaces `req.uiContext` with `NotFoundContext` (`404`) if unauthorized, or sets `Cache-Control: private, no-store` if authorized.
   - `PluginContext` public middleware registration (`ctx.publicMiddlewares.use(handler, order?)`) executed by `createPluginPublicMiddlewareRunner` in `order` (default `10`) with `pluginErrors` isolation.
4. **`resolveTemplate(context, options)` & `createResolveTemplateMiddleware`:**
   - `resolveTemplate(ctx, options)` selects the template via hierarchy (`ContentContext`: `home` → `["home", "index"]`, other → `[`${type}-${slug}`, type, "index"]`; `TermContext`: `[`${taxonomy}-${slug}`, taxonomy, "archive", "index"]`; `NotFoundContext`: `["404"]`), applies `theme.template_hierarchy` filter, renders Vue 3 SSR HTML string, and returns `{ statusCode, html, templateName, error? }`.
   - `createResolveTemplateMiddleware` invokes `resolveTemplate`, emits `theme.rendered`, and sends the HTML response.
5. **`@newsdify/sdk/ui` Helpers, ESLint Rule & Theme Migration:**
   - Export PascalCase user-space helpers: `UseUiContext`, `IsContentContext`, `IsTermContext`, `IsNotFoundContext`, `BuildSeoMeta`, `UseSeoMeta`, `BuildBreadcrumbs`, `BuildPaginationLinks`, `GetCoverMedia`, `GetPrimaryTerm`.
   - Add ESLint rules in `eslint.config.mjs` targeting `packages/sdk/**/*.ts` to enforce:
     - `PascalCase` on all exported functions, classes, and class methods (`@typescript-eslint/naming-convention`).
     - Any function/method whose name starts with `Is` (`/^Is[A-Z]/`) must declare a boolean return type (`boolean`, `Promise<boolean>`, or a TypeScript type predicate `x is T`), and any variable/property starting with `is`/`Is` (`/^[Ii]s[A-Z]/`) must be typed as `boolean`.
   - Migrate all `N*` components in `packages/sdk/src/ui/` and all templates in `site/themes/default/` to `UiContext` + DTOs.

## 9. Technical Requirements

- **Zero DB overhead on published pages in `privateRouteGuardMiddleware`:** Auth/session DB lookup runs only when `ctx.data.status !== "published"`.
- **Cross-package SSR injection identity:** Use `Symbol.for("newsdify.ui_context")` and `Symbol.for("newsdify.head_collector")` so `core` and `sdk` share injection keys without `core` importing `sdk`.
- **Build & Lint Order:** Root `pnpm build` builds `core → sdk → cli`; `pnpm lint` enforces zero `core → sdk` imports.

## 10. Data Model Changes

- No new PostgreSQL tables or migrations required (`contents`, `terms`, `redirects`, `media`, `users`, `sessions` already exist from `SPEC-001`).
- **DTO alignment:** Add optional `cover?: MediaDto | null` to `TermDto` in `packages/core/src/dto/term.dto.ts` and align `createdAt`/`updatedAt` typing cleanly.
- **Repository:** Add `RedirectRepository` in `packages/core/src/repo/redirect.repo.ts` extending `BaseRepository` for redirect lookups.

## 11. API Changes

- **Internal/SDK Breaking Change (Approved):** `PublicPageContext` and custom `Public*` types in `@newsdify/sdk/ui` are replaced by `BaseUiContext`, `ContentContext`, `TermContext`, `NotFoundContext`, `UiContext`, and core DTOs (`ContentDto`, `TermDto`, `MediaDto`).
- **Plugin API Addition:** `PluginContext` gains public middleware registration (`publicMiddlewares.use(handler, order?)`).
- **Core Options Addition:** `WebsiteRuntimeOptions` / `StartServerOptions` accept `uiComponents?: Record<string, Component>` (supplied by `@newsdify/cli`).

## 12. Security Considerations

- **Open Redirect Prevention:** `redirectMiddleware` validates all redirect targets via `isSafeRedirectTarget()` and prevents self-redirect loops (`to !== requestUrl`).
- **No Draft Enumeration:** Unauthenticated or unauthorized requests to non-published content return `404` (`NotFoundContext`), not `403`.
- **No Draft Caching:** Authorized draft previews always set `Cache-Control: private, no-store`.
- **Plugin Isolation:** Errors thrown in plugin public middlewares are caught, recorded in `pluginErrors`, and cannot crash the host process.

## 13. Integration Points

- **Express.js (`packages/core/src/runtime.ts`):** Mounts the 5-stage public middleware chain last for `GET`/`HEAD` requests.
- **Auth (`packages/core/src/admin/auth.ts`):** `privateRouteGuardMiddleware` reuses `authenticateRequest(db, req)`.
- **CLI (`packages/cli/src/bin.ts`):** Passes `NEWSDIFY_UI_COMPONENTS` from `@newsdify/sdk/ui` into `startServer({ uiComponents })`.
- **Hooks:** Preserves `theme.template_hierarchy` filter and `theme.rendered` event hooks.

## 14. Observability Requirements

- Emit `theme.rendered` event with `{ templateName, statusCode, path, kind }` after `resolveTemplate`.
- Log plugin public middleware errors via the runtime logger and record them in `pluginErrors`.

## 15. Error Handling

- **Template / SSR render failure:** `resolveTemplate` catches render errors and returns a safe `500` HTML fallback without leaking stack traces in production.
- **Missing `404.vue`:** Falls back to core's built-in safe `404` HTML page.
- **Invalid URL pattern registration:** Throws fail-fast at boot time with a clear error naming the conflicting pattern/prefix.

## 16. Testing Strategy

- **Unit tests (TDD):**
  - URL Pattern Registry (built-in, custom content types, custom taxonomies, reserved prefix & duplicate collision errors).
  - `resolveContextMiddleware`, `redirectMiddleware` (DB redirect, canonical trailing slash, unsafe redirect blocked, loop guard), `privateRouteGuardMiddleware` (published bypass, unauth draft → 404, auth draft → 200 + `no-store`), `pluginPublicMiddlewareRunner` (ordering + error isolation).
  - `resolveTemplate(ctx, options)` for all context kinds, custom types/taxonomies, and error fallback.
  - `@newsdify/sdk/ui` helpers (`useUiContext`, type guards, `buildSeoMeta`, `useSeoMeta`, `buildBreadcrumbs`, `buildPaginationLinks`, `getCoverMedia`, `getPrimaryTerm`).
- **Integration / E2E tests:** Full Express pipeline with `site/themes/default` covering home, article, page, category, tag, custom content type/taxonomy, DB + canonical redirects, draft preview auth guard, and plugin middleware.
- **CI Gates:** `pnpm lint && pnpm build && pnpm test`.

## 17. Architecture Notes

- Preserves [ADR-003](../adr/ADR-003-controlled-routing-and-vue-themes.md) (Express catch-all, core-owned routing, Vue 3 SSR themes, `N`-prefixed SDK components) while refining the single handler into a 5-stage Express middleware chain.
- Resolves the pre-existing `core → sdk` dependency inversion so `AGENTS.md` package boundary rules are strictly enforced.

## 18. Acceptance Criteria

1. `BaseUiContext`, `ContentContext`, `TermContext`, `NotFoundContext`, `UiContext`, `Symbol.for` keys, and Express `Request.uiContext` augmentation exist in `@newsdify/core` with zero `core → sdk` imports and `core → sdk → cli` build order.
2. `resolveContextMiddleware` resolves built-in and custom content-type/taxonomy URLs and DB redirects onto `req.uiContext`.
3. `redirectMiddleware` handles DB redirects and canonical URL mismatches safely; `privateRouteGuardMiddleware` returns `404` for unauthorized drafts and `Cache-Control: private, no-store` for authorized previews; plugin public middlewares execute in order with error isolation.
4. `resolveTemplate(ctx, options)` renders the matched Vue theme template to an HTML string and is wired into `runtime.ts` and `packages/cli/src/bin.ts`.
5. `@newsdify/sdk/ui` replaces `PublicPageContext` with `UiContext` + DTOs, exports all PascalCase user-space helpers (`UseUiContext`, `IsContentContext`, `IsTermContext`, `IsNotFoundContext`, `BuildSeoMeta`/`UseSeoMeta`, `BuildBreadcrumbs`, `BuildPaginationLinks`, `GetCoverMedia`, `GetPrimaryTerm`), and `eslint.config.mjs` enforces PascalCase on exported functions/methods in `packages/sdk`.
6. `site/themes/default` is migrated to `UiContext` + SDK helpers, and `pnpm lint && pnpm build && pnpm test` pass.

## 19. Rollout and Rollback Plan

- **Rollout:** Implement sequentially across Issues 1–6 on `spec/SPEC-004`, merging each `issue/<id>` PR into `spec/SPEC-004`, then merge `spec/SPEC-004` into `master` after full verification.
- **Rollback:** Revert the `spec/SPEC-004` merge commit on `master` (no DB schema migrations are introduced, so rollback is code-only and zero-downtime).

## 20. Open Decisions

None — all planning decisions (clean replacement of `PublicPageContext`, `BaseUiContext` naming, redirect middleware, private route guard, custom type/taxonomy pattern registry, and SDK helpers) were confirmed by the founder on 2026-12-27.
