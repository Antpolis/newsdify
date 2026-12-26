# `<NCategoryList>`

Renders a list (`<ul>`) of links pointing to `/category/<slug>`.

## Props

| Prop | Type | Default | Description |
| --- | --- | --- | --- |
| `categories` | `PublicTermSummary[]` | *(required)* | List of categories/terms to render. |

## Usage

```vue
<NCategoryList :categories="categories" />
```
