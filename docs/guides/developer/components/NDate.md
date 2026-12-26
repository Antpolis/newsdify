# `<NDate>`

Formats a date in UTC and renders a semantic `<time datetime="...">` element.

## Props

| Prop | Type | Default | Description |
| --- | --- | --- | --- |
| `date` | `string \| Date` | *(required)* | Date value to format. |
| `format` | `"short" \| "long"` | `"short"` | Month format (`"short"` → `Dec 26, 2026`, `"long"` → `December 26, 2026`). |

## Usage

```vue
<NDate :date="article.publishedAt" format="long" />
```
