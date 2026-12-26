# `<NFilter>`

Applies a named filter directly inside a Vue theme template and passes the transformed value into the default scoped slot (or renders it directly when no slot is provided).

## Props

| Prop | Type | Default | Description |
| --- | --- | --- | --- |
| `name` | `string` | *(required)* | Filter hook name to apply (e.g. `"article.title"`). |
| `value` | `unknown` | `undefined` | Initial value passed into the filter chain. |

## Usage

```vue
<!-- Direct output -->
<NFilter name="article.title" :value="article.title" />

<!-- Scoped slot -->
<NFilter name="article.title" :value="article.title">
  <template #default="{ value }">
    <h1>{{ value }}</h1>
  </template>
</NFilter>
```
