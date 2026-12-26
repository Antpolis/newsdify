# `<NRichContent>`

Renders sanitized HTML content inside a `<div class="n-rich-content">` wrapper.

## Props

| Prop | Type | Default | Description |
| --- | --- | --- | --- |
| `html` | `string` | *(required)* | Pre-sanitized HTML string (e.g. `article.body` or `page.body`). |

## Usage

```vue
<NRichContent :html="article.body" />
```
