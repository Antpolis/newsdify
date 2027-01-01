# `<NMenu>`

Renders a managed navigation menu by `slug` from the server-resolved `UiContext.menus`.

## Usage

```vue
<NMenu slug="main" aria-label="Primary navigation" />
```

## Props

| Prop | Type | Default | Description |
| --- | --- | --- | --- |
| `slug` | `string` | required | Unique menu slug configured in Admin **Menus**. |
| `ariaLabel` | `string` | `menu.name` | Accessible label for the `<nav>` element. |

## Behavior

- Renders semantic `<nav class="n-menu">` → `<ul class="n-menu__list n-menu__list--depth-1">` → `<li class="n-menu__item">` → `<NLink class="n-menu__link">` recursively up to 5 levels.
- Adds `is-active` and `aria-current="page"` on the item matching the current `requestUrl`, and `is-active-ancestor` on ancestor items.
- Renders nothing silently when the slug does not exist or has zero visible items.
- When `multilang` is enabled, `<NMenu slug="main" />` automatically resolves `main-<active-locale>` (lowercase) if present, falling back to `main`.

## Scoped Slots

- `#default="{ menu, items }"` — Replace the default nested `<ul>` rendering.
- `#item="{ item, depth, isActive, isActiveAncestor, hasChildren }"` — Customize individual item markup.

## Composable: `UseMenu(slug)`

```ts
import { UseMenu } from "@newsdify/sdk/ui";

const mainMenu = UseMenu("main");
```

Returns `ResolvedMenuDto | null` from `UiContext.menus` for conditional rendering or custom layouts (for example, falling back to `<NCategoryList>` when `mainMenu` is absent).
