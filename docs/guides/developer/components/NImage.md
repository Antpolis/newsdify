# `<NImage>`

Renders an `<img>` tag from either a `PublicMedia` object or a raw `src` URL. Renders nothing if no URL resolves.

## Props

| Prop | Type | Default | Description |
| --- | --- | --- | --- |
| `src` | `string` | `undefined` | Fallback image URL when `media` is not provided. |
| `media` | `PublicMedia \| null` | `null` | Media object (`url`, `alt`, `width`, `height`). Takes precedence over `src`. |
| `alt` | `string` | `media.alt ?? ""` | Alternative text for the image. |
| `width` | `number` | `media.width` | Image width attribute. |
| `height` | `number` | `media.height` | Image height attribute. |
| `loading` | `"lazy" \| "eager"` | `"lazy"` | Browser image loading strategy. |

## Usage

```vue
<NImage :media="article.cover" loading="eager" />
<NImage src="/uploads/banner.jpg" alt="Banner" :width="1200" :height="600" />
```
