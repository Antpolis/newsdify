# `<NPagination>`

Renders accessible Previous / numbered page / Next navigation links (`?page=<n>`). Hidden automatically when `totalPages <= 1`.

## Props

| Prop | Type | Default | Description |
| --- | --- | --- | --- |
| `page` | `number` | *(required)* | Current 1-based page number. |
| `totalPages` | `number` | *(required)* | Total number of pages. |
| `basePath` | `string` | *(required)* | Base route path (e.g. `"/"` or `"/category/news"`). |

## Usage

```vue
<NPagination :page="pagination.page" :total-pages="pagination.totalPages" :base-path="route.pathname" />
```
