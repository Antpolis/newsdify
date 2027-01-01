# Built-in Multi-Lang Module Guide

Newsdify ships **Multi-Language** as an always-on **built-in core feature** (no longer an optional `ModuleManager` module). It lives in `packages/core/src/multilang/` (backend) and `packages/core/src/ui/multilang/` (Admin UI), with Admin routes mounted at `/api/admin/multilang/*`.

It is built into core because the baseline database schema (`contents` and `terms`) directly references `locale` and `translation_group_id`. Optional modules such as `seo` remain in `BUILT_IN_MODULES`.

For full requirements, security rules, and API schemas, see [SPEC-010: Built-in Multi-Lang Module](../specs/SPEC-010-builtin-multilang-module.md).

---

## Enabling & Configuring the Module

The `multilang` module follows `SPEC-008` activation precedence:

1. **`newsdify.config.json`** — explicit `modules.multilang.enabled: true` or `false` locks the module state (`409 Conflict` if modified via Admin Settings).
2. **Admin Settings** — when `modules.multilang.enabled` is omitted (`undefined`/`null`) in `newsdify.config.json`, administrators can toggle the module live in Admin Settings without restarting the server.
3. **Default** — `false` when unconfigured (and disabled in starter `site/newsdify.config.json`).

```json
{
  "modules": {
    "multilang": {
      "enabled": true
    }
  }
}
```

When disabled, all `/api/admin/modules/multilang/*` routes return `404 Not Found`, locale-prefix routing disengages, Admin translation panels hide, and public SSR reverts to single-language unprefixed mode without dropping any localized rows.

Module configuration is stored in the `settings` table under `namespace: "multilang"`:

```json
{
  "defaultLocale": "en-US",
  "prefixDefaultLocale": false,
  "adminDefaultLocale": "en-US",
  "locales": [
    { "code": "en-US", "name": "English (US)", "nativeName": "English", "dir": "ltr", "enabled": true },
    { "code": "th-TH", "name": "Thai (Thailand)", "nativeName": "ไทย", "dir": "ltr", "enabled": true }
  ]
}
```

All locale codes must use strict BCP-47 format (language + country, e.g., `en-US`, `th-TH`, `ar-SA`). The active `defaultLocale` must remain present and enabled (`400 Bad Request` otherwise).

---

## Path-Prefix Public Routing

Public URLs use **path prefixes** (`/<locale>/...`) for configured non-default locales (for example `/th-TH/`, `/th-TH/article/:slug`, `/th-TH/category/:slug`, `/th-TH/tag/:slug`, `/th-TH/search`, `/th-TH/:slug`).

- **`prefixDefaultLocale: false` (default):** Unprefixed paths resolve `defaultLocale`, and requests to `/<defaultLocale>/...` return a `301` redirect to the unprefixed path.
- **`prefixDefaultLocale: true`:** Unprefixed public content/term paths return a `302` redirect to `/<defaultLocale>/...`, and `/<defaultLocale>/...` resolves directly.
- **Reserved prefixes:** `/api`, `/admin`, `/health`, `/ready`, `/themes`, `/uploads`, and `site/public/*` static files remain unaffected by locale prefix routing.
- **Locale-scoped queries:** Public database queries (`findContentByTypeAndSlug`, `listPublishedArticles`, `findTermByTaxonomyAndSlug`, term archives, and search) scope strictly to the resolved active `locale`.

---

## Content & Term Translation Model

Rather than storing inline JSON translation blobs, Newsdify stores **separate rows per language** linked by a shared UUIDv7 `translationGroupId`:

- `contents` stores a non-null BCP-47 `locale` and nullable `translation_group_id` with `UNIQUE (type, locale, slug)`.
- `terms` stores a non-null BCP-47 `locale` and nullable `translation_group_id` with `UNIQUE (taxonomy, locale, slug)`.
- Identical slugs are permitted across distinct locales while collisions within the same `(type|taxonomy, locale, slug)` are rejected (`409 Conflict`).
- At most one record per locale may exist in a given `translationGroupId`.
- Draft and private translations are never exposed in public language switchers, `hreflang` links, or localized sitemaps.

---

## Theme String Translations & `<NLink>` (`@newsdify/sdk`)

Public SSR emits escaped `<html lang="<activeLocale>" dir="<ltr|rtl>">` on rendered pages, 404s, and 500s, and populates `UiContext` with:

- `locale` — active BCP-47 locale code
- `dir` — `"ltr"` or `"rtl"`
- `locales` — language switcher entries (`code`, `name`, `nativeName`, `dir`, `url`, `isCurrent`, `isDefault`, `hasTranslation`), linking to the translated sibling URL when published or the target locale home otherwise
- `localePrefix` — active path prefix used by `<NLink>`
- `translations` — catalog loaded from `site/themes/<id>/locales/<locale>.json` (falls back to `defaultLocale`, then the raw key)

`@newsdify/sdk` exports:

- `<NLink>` — automatically prefixes eligible internal relative paths with `ctx.localePrefix` (skipping external URLs, `#` anchors, already-prefixed paths, and reserved core prefixes), with optional `:locale="false | string"` override.
- `UseLocale()`, `UseLocaleSwitcher()`, and `UseT(key, params?)` — Vue composables for reading locale context, switcher items, and translated strings.

---

## Admin UI i18n & Editorial Workflow

- **i18n layer (`packages/core/src/ui/i18n/`):** Dependency-free reactive catalog shipping `en-US` and `th-TH` with key parity, fallback to `en-US` then key, and `localStorage` persistence (`newsdify_admin_locale`).
- **Admin locale switcher:** Switches UI strings and `document.documentElement.lang` live without reloading.
- **Editorial panels (`packages/core/src/ui/modules/multilang/`):** Multi-Lang Settings panel, locale filter dropdowns in Contents/Terms lists, and translation panels in Content/Term editors to create draft siblings, link existing records, switch locales, or unlink. All panels hide cleanly when `multilang` is disabled.

---

## SEO Module Coordination (`hreflang` & Localized Sitemaps)

`multilang` coordinates loosely with `SPEC-009` ([Built-in SEO Module](seo-module.md)) via core hooks and services (zero cross-module imports):

- **`public.head.tags`:** Emits `<link rel="alternate" hreflang="<locale>" href="<absoluteUrl>">` for every **published** sibling in `translationGroupId` (plus self and `hreflang="x-default"` pointing to the default locale URL).
- **`seo.sitemap.entries`:** When both `multilang` and `seo` are enabled, `/sitemap.xml` includes localized entries with `xhtml:link rel="alternate" hreflang="..."` elements.
- Both modules remain independent and operate cleanly when the other is disabled.

---

## Database Migration Runbook & Rollback

Schema changes are delivered in Drizzle migration `packages/core/drizzle/0001_multilang_locale.sql` (PostgreSQL, no SQL `ENUM`s or SQL `DEFAULT` values).

### 3-Step Forward Backfill Migration

1. **Add nullable columns:** Add nullable `locale text` and `translation_group_id uuid` to both `contents` and `terms`.
2. **Backfill existing rows:** Populate `locale` on all existing rows using the site's configured default locale from `settings` (`namespace = 'site'`, JSON key `defaultLocale` if present, otherwise `'en-US'`).
3. **Enforce `NOT NULL` & swap constraints:** Set `locale SET NOT NULL`, drop `contents_type_slug_unique` and `terms_taxonomy_slug_unique`, add `contents_type_locale_slug_unique` and `terms_taxonomy_locale_slug_unique`, and create the `translation_group_id` and locale composite indexes.

### Rollback Notes

- **Runtime rollback (instant, zero data loss):** Disable `multilang` in `newsdify.config.json` (`modules.multilang.enabled: false`) or Admin Settings. Routing reverts to unprefixed single-language mode and translation panels hide while preserving all localized rows.
- **Schema rollback (only before multi-locale duplicate slugs exist):**
  1. Pre-check for cross-locale slug collisions:
     ```sql
     SELECT type, slug, count(*) FROM contents GROUP BY type, slug HAVING count(*) > 1;
     SELECT taxonomy, slug, count(*) FROM terms GROUP BY taxonomy, slug HAVING count(*) > 1;
     ```
     Resolve or archive non-default-locale duplicates before restoring single-language unique constraints.
  2. Drop `contents_type_locale_slug_unique`, `terms_taxonomy_locale_slug_unique`, and the new locale/translation indexes.
  3. Restore `UNIQUE (type, slug)` (`contents_type_slug_unique`) and `UNIQUE (taxonomy, slug)` (`terms_taxonomy_slug_unique`).
  4. Drop `locale` and `translation_group_id` from `contents` and `terms`, and optionally run `DELETE FROM settings WHERE namespace = 'multilang';`.
  5. Revert the `spec/SPEC-010` merge commit.
