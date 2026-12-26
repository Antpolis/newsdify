# `<NBreadcrumb>`

Renders an accessible breadcrumb trail (`<nav aria-label="Breadcrumb">`). Links all items with `to` except the last (current) item.

## Props

| Prop | Type | Default | Description |
| --- | --- | --- | --- |
| `items` | `PublicBreadcrumbItem[]` | *(required)* | Ordered breadcrumb items (`{ label: string; to?: string }`). |

## Usage

```vue
<NBreadcrumb :items="[{ label: 'Home', to: '/' }, { label: article.title }]" />
```
