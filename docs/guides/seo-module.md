# Built-in SEO Module Guide

Newsdify ships a first-party **Built-in SEO Module** (`id: "seo"`) implemented on the `SPEC-008` Core Module Architecture. It lives in `packages/core/src/modules/seo/` (backend) and `packages/core/src/ui/modules/seo/` (Admin UI) and reuses existing PostgreSQL tables with zero breaking schema migrations.

For full requirements and API schemas, see [SPEC-009: Built-in SEO Module](../specs/SPEC-009-builtin-seo-module.md).

---

## Enabling & Configuring the Module

The `seo` module follows `SPEC-008` activation precedence:

1. **`newsdify.config.json`** — explicit `modules.seo.enabled: true` or `false` locks the module state.
2. **Admin Settings** — when `modules.seo.enabled` is omitted (`undefined`/`null`) in `newsdify.config.json`, administrators can toggle the module live in Admin Settings without restarting the server.
3. **Default** — `false` when unconfigured (starter `site/newsdify.config.json` sets `modules.seo.enabled: true`).

```json
{
  "modules": {
    "seo": {
      "enabled": true
    }
  }
}
```

When disabled, all `/api/admin/modules/seo/*` routes return `404 Not Found`, `/sitemap.xml` and `/robots.txt` fall through (`next()`), Admin UI panels/navigation items are hidden, and public SSR reverts to core baseline metadata.

---

## Storage Namespaces

No new database tables are required:

| Data | Table | Key / Namespace |
| --- | --- | --- |
| Global SEO settings | `settings` | `namespace: "seo"` |
| Per-content SEO metadata | `content_metadata` | `(content_id, namespace: "seo")` |
| Per-term SEO metadata | `term_metadata` | `(term_id, namespace: "seo")` |
| URL redirects | `redirects` | Existing `from_path`, `to_path`, `status_code` |

---

## Global SEO Settings

Available in Admin at `/admin/modules/seo/settings` (API: `GET`/`PUT /api/admin/modules/seo/settings`; write access is `admin` only, `editor` is read-only):

- **Title separator** (default `|`).
- **Title templates** for `home`, `article`, `page`, and `term` contexts supporting tokens: `%%title%%`, `%%sep%%`, `%%sitename%%`, `%%tagline%%`, and `%%page%%` (empty on page 1, `"Page N"` on page > 1).
- **Default OpenGraph image URL** (`defaultOgImage`).
- **Default robots directives** (`defaultRobots.noindex`, `defaultRobots.nofollow`, both defaulting to `false`).
- **Custom `robots.txt` directives** (`robotsTxt`, defaulting to disallowing `/admin/` and `/api/`).
- **Site structured data identity** (`identity.type`: `"Organization" | "Person"`, `name`, optional `logoUrl` and `url`).

---

## Per-Content & Per-Term SEO Panel

When `seo` is enabled, the Content and Term editors render the reusable SEO panel (`SeoEntityPanel.vue`) via `SPEC-008` `contentEditorPanels` and `termEditorPanels` slots (API: `/api/admin/modules/seo/content/:contentId` and `/api/admin/modules/seo/term/:termId`):

- Custom SEO `title`, `description`, and `canonicalUrl`
- `robots` overrides (`noindex`, `nofollow`)
- OpenGraph (`ogTitle`, `ogDescription`, `ogImage`) and Twitter Card (`twitterCard`, `twitterTitle`, `twitterDescription`, `twitterImage`) overrides
- `focusKeyword`
- Live **SERP snippet preview**
- Deterministic on-page checks: title length (30–60 chars), meta description length (120–160 chars), and focus keyword presence in effective title, meta description, and slug

On public pages, SSR emits `<title>`, `<meta name="description">`, `<link rel="canonical">`, `<meta name="robots">`, OpenGraph/Twitter tags, and a JSON-LD `@graph` containing `WebSite`, `Organization`/`Person`, `Article`, `CollectionPage`, and `BreadcrumbList`.

---

## `/sitemap.xml` & `/robots.txt` (Static File Precedence)

- **`GET /sitemap.xml`** — Dynamically generates Sitemaps 0.9 XML (`application/xml; charset=utf-8`, `Cache-Control: public, max-age=300`, capped at 50,000 URLs) covering the homepage, published public content, and indexable taxonomy terms. Drafts, private items, and `noindex` entities are excluded.
- **`GET /robots.txt`** — Serves configured directives (or defaults) plus `Sitemap: <origin>/sitemap.xml` (`text/plain; charset=utf-8`, `Cache-Control: public, max-age=300`).
- **Static override precedence:** Placing a static file at `site/public/sitemap.xml` or `site/public/robots.txt` always overrides the dynamic SEO module route.

---

## Redirects Management

Available in Admin at `/admin/modules/seo/redirects` (API: `/api/admin/modules/seo/redirects`, accessible to `admin` and `editor`):

- List, search, create, update, and delete redirects (`fromPath`, `toPath`, `statusCode` in `[301, 302, 307, 308]`).
- Enforces normalized relative `fromPath`, rejects reserved prefixes (`/api`, `/admin`, `/health`, `/ready`, `/themes`, `/uploads`), blocks unsafe/open-redirect targets, rejects self-redirects and multi-hop cycles (`400 Bad Request`, `code: "REDIRECT_LOOP"`), and returns `409 Conflict` (`code: "REDIRECT_EXISTS"`) on duplicate `fromPath`.
- Redirects are stored in the `redirects` table and executed immediately on public requests via `redirect.middleware.ts`.

---

## Extension Hooks (`SPEC-010` Multi-Lang & Future Modules)

When active, the SEO module exposes two internal filter hooks (no-ops when no listener is registered):

| Hook | Payload | Purpose |
| --- | --- | --- |
| `seo.alternate_links` | `{ links: SeoAlternateLink[], ctx }` | Allows modules (e.g. `SPEC-010` Multi-Lang) to append `<link rel="alternate" hreflang="...">` tags into `public.head.tags`. |
| `seo.sitemap.entries` | `{ entries: SeoSitemapEntry[], origin }` | Allows modules to augment or localize `/sitemap.xml` entries and `xhtml:link` alternates. |
