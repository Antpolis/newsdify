# User Guide — Admin Page

Guide to using the Newsdify Admin SPA at `/admin`.

## Signing In & Setup

- Open `/admin` in your browser. Unauthenticated users are redirected to `/admin/login`.
- Authentication uses HTTP-only session cookies via `/api/auth/login`, `/api/auth/me`, and `/api/auth/logout`.
- The `/admin/setup` route holds the setup wizard placeholder for initial site configuration.

## Dashboard (`/admin`)

- Focused landing page featuring the **Quick Article Posting** widget so editors and authors can draft or publish articles immediately.

## Managing Contents (`/admin/contents`)

- View, filter, create (`/admin/contents/new`), and edit (`/admin/contents/:id`) articles and pages.
- Author rich content using the built-in Tiptap editor.
- Link **Terms** (categories/tags, including marking a primary term) and **Media** (cover image, gallery, or attachments with sort position).

## Managing Terms (`/admin/terms`)

- Create, edit, and delete taxonomy terms (such as categories and tags).
- Assign optional parent terms for hierarchy and link a cover media item.

## Media Library (`/admin/media`)

- Upload images and assets, edit alt text, preview files, and link terms to media items.
- Media currently referenced by content cannot be deleted until unlinked (returns a `409` warning listing the referencing content IDs).
