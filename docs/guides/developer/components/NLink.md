# `<NLink>`

Renders a sanitized anchor link (`sanitizeUrl`), automatically adding `target="_blank"` and `rel="noopener noreferrer"` for external URLs.

## Props

| Prop | Type | Default | Description |
| --- | --- | --- | --- |
| `to` | `string` | *(required)* | Target URL or internal path. |
| `external` | `boolean` | `false` | Forces external link attributes (`_blank`, `noopener noreferrer`). Also auto-enabled for `http://`/`https://` URLs. |

## Usage

```vue
<NLink to="/article/hello-world">Read more</NLink>
<NLink to="https://example.com" external>External site</NLink>
```
