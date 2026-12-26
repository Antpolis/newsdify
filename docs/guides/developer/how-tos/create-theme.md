# How to Create a Theme

Themes are Vue 3 SFC packages rendered via SSR using `@newsdify/sdk/ui` components.

## 1. Create the Theme Folder

Create `themes/<id>/` with:
- `theme.json` — theme manifest (`id`, `name`, `version`)
- `Layout.vue` — shared site shell (header, nav, footer, `<slot />`)
- `index.vue` (required fallback), `home.vue`, `category.vue`, `article.vue`, `page.vue`, `404.vue`

Example `article.vue`:

```vue
<template>
  <article>
    <NBreadcrumb :items="[{ label: 'Home', to: '/' }, { label: article.title }]" />
    <h1>{{ article.title }}</h1>
    <NDate v-if="article.publishedAt" :date="article.publishedAt" format="long" />
    <NImage v-if="article.cover" :media="article.cover" loading="eager" />
    <NRichContent :html="article.body" />
  </article>
</template>
```

Page context (`site`, `article`, `page`, `articles`, `category`, `categories`, `pagination`, `route`) and all 8 `N`-prefixed SDK components are registered globally — no `<script>` boilerplate is needed.

## 2. Build, Scan & Install

Compile into `dist/theme.mjs` + `dist/theme.css`, run the static scanner, and install into your site:

```bash
pnpm newsdify theme build themes/my-theme --out site/themes/my-theme
```

## 3. Activate & Restart

Point your site's configuration (`newsdify.config.json`) to the installed theme ID and restart the site process.
