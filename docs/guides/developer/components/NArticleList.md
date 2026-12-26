# `<NArticleList>`

Renders a list of article cards with optional cover image, title link, excerpt, and publish date. Supports a scoped `item` slot for custom card markup.

## Props

| Prop | Type | Default | Description |
| --- | --- | --- | --- |
| `articles` | `PublicArticleSummary[]` | *(required)* | List of articles to render. |

## Usage

```vue
<NArticleList :articles="articles" />

<!-- Custom item layout -->
<NArticleList :articles="articles">
  <template #item="{ article }">
    <NLink :to="`/article/${article.slug}`">{{ article.title }}</NLink>
  </template>
</NArticleList>
```
