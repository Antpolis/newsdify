# Built-in Editorial Workflow Module Guide

Newsdify ships a first-party **Built-in Editorial Workflow Module** (`id: "workflow"`) implemented on the `SPEC-008` / [ADR-005](../adr/ADR-005-core-module-architecture.md) Core Module Architecture. It lives in `packages/core/src/modules/workflow/` (backend) and `packages/core/src/ui/modules/workflow/` (Admin UI).

For the full data model, see [Data Architecture](../architecture/data-architecture.md).

---

## Enabling & Locking the Module

The `workflow` module follows `ADR-005` activation precedence:

1. **`newsdify.config.json`** — explicit `modules.workflow.enabled: true` or `false` locks the module state (`409 Conflict` if toggled via Admin Settings).
2. **Admin Settings** — when `modules.workflow.enabled` is omitted (`undefined`/`null`) in `newsdify.config.json`, administrators can toggle the module live in Admin Settings without restarting the server.
3. **Default** — `false` when unconfigured (single-author sites retain direct `draft` → `published` publishing).

```json
{
  "modules": {
    "workflow": {
      "enabled": true
    }
  }
}
```

When disabled:
- All `/api/admin/modules/workflow/*` routes return `404 Not Found`.
- Role status transition enforcement deactivates.
- Admin UI surfaces (Editorial Workflow sidebar link, Review Queue, Content Editor workflow panel, and Workflow Settings panel) are hidden.
- Background workers (scheduled auto-publisher and SMTP outbox dispatcher) stop ticking immediately.

---

## Configuring Workflow Settings

Non-secret configuration is stored in the `settings` table under `namespace: "workflow"` and managed via **Settings → Editorial Workflow** (`admin` only, `PUT /api/admin/modules/workflow/settings`):

- **`enabledContentTypes`** (default: `["article"]`) — content types governed by the workflow module. Unlisted content types continue using standard core behavior.
- **`approverRoles`** (default: `["admin", "editor"]`) — roles permitted to approve or request changes on items in `in_review`.
- **`requiredApprovals`** (default: `1`) — number of unique approver votes required within the current review cycle before an item transitions to `approved`.
- **`roleStatusPermissions`** — per-role allowed status values mapped onto built-in roles (`admin`, `editor`, `author`):
  - Default `admin` / `editor`: `draft`, `in_review`, `changes_requested`, `approved`, `scheduled`, `published`.
  - Default `author`: `draft`, `in_review`.
- **`smtp`** — non-secret SMTP transport settings (`enabled`, `host`, `port`, `secure`, `from`, `username`). Passwords are **never** stored here.

### Post-Publish Edit Exception

Status transition rules are enforced server-side inside `ContentController` / `ContentService` (returning `403 Forbidden` with `code: "STATUS_TRANSITION_FORBIDDEN"` on violation). When a content item is **already `published`**, a role that is not permitted to set `published` (such as `author`) may still:

- Save edits while keeping `status === "published"` (unchanged), or
- Demote the item back to `draft`.

Attempting to transition a non-published item (`draft`, `in_review`, `changes_requested`, `approved`) to `published` or `scheduled` is rejected with `403 Forbidden`.

---

## PR-Style Review Lifecycle

When enabled, the module registers `in_review`, `changes_requested`, `approved`, and `scheduled` via `content.statuses`:

```text
draft / changes_requested
  ──▶ in_review         (submit; increments cycle_number after changes_requested)
  ──▶ changes_requested (approver role only; requires non-empty comment)
  ──▶ approved          (approver role only; unique votes >= requiredApprovals)
  ──▶ scheduled         (requires future ISO-8601 publishedAt)
  ──▶ published         (direct publish also allowed for permitted roles)
```

- **Comments (`workflow_comments`):** Threaded review comments (`parent_id`) with resolve/unresolve toggling. Requesting changes automatically creates a `kind: "changes_requested"` comment.
- **References (`workflow_references`):** External URLs (`http://` or `https://` only) and existing Media Library assets (`media_id`, restricted to validated images/PDFs).
- **Audit Trail (`workflow_audit_logs`):** Append-only, immutable log recording every transition, approval vote, change request, comment, reference addition/removal, and automated publication (`actor_type: "user" | "system"`). No update or delete endpoint exists.

---

## Scheduled Auto-Publishing & Advisory Locking

- Items set to `status = "scheduled"` with a future `publishedAt` remain hidden from unauthenticated public routes and listing queries (`404` on direct URL). Authenticated previews remain allowed.
- A defense-in-depth `publishedAt <= NOW()` guard is enforced in public queries and `private-route-guard.middleware.ts`.
- The background auto-publisher runs every **30 seconds** (`WORKFLOW_SCHEDULER_POLL_INTERVAL_MS = 30_000`) and acquires a PostgreSQL advisory lock (`pg_try_advisory_lock`) before claiming and atomically updating due rows (`status = 'scheduled' AND published_at <= NOW()` → `published`).
- If another process or graceful reload ([ADR-001](../adr/ADR-001-in-process-plugin-architecture.md)) already holds the lock, the tick skips cleanly without error or duplicate publication.
- Each automated publication records a `system` entry in `workflow_audit_logs`.

---

## Outbound SMTP Notifications (`NEWSDIFY_SECRET_SMTP_*`)

> **Security rule:** SMTP credentials must be provided exclusively via `NEWSDIFY_SECRET_*` environment variables. They are captured once on startup, stripped from `process.env` before any plugin loads, exposed only to internal core modules via `ctx.secrets`, and **never** stored in the database `settings` table, returned by API responses, or logged.

| Environment Variable | Required | Purpose |
|---|---|---|
| `NEWSDIFY_SECRET_SMTP_HOST` | Optional (overrides `settings.smtp.host`) | SMTP server hostname |
| `NEWSDIFY_SECRET_SMTP_PORT` | Optional (overrides `settings.smtp.port`) | SMTP server port |
| `NEWSDIFY_SECRET_SMTP_USER` | Optional (overrides `settings.smtp.username`) | SMTP authentication username |
| `NEWSDIFY_SECRET_SMTP_PASS` | Yes (for authenticated SMTP) | SMTP authentication password |

### Outbox Delivery & Testing

- Workflow actions enqueue rows into `workflow_notifications` asynchronously—HTTP mutations never block or fail when SMTP is slow, unreachable, or unconfigured.
- The SMTP outbox worker polls every **15 seconds** (`WORKFLOW_SMTP_POLL_INTERVAL_MS = 15_000`) under a PostgreSQL advisory lock (`pg_try_advisory_lock`).
- Transient failures retry with exponential backoff up to **`max_attempts = 3`**, after which the row is marked `failed` with `last_error` populated (excluding credentials and email body text).
- **Test email:** In **Settings → Editorial Workflow**, administrators can click **Send Test Email** (`POST /api/admin/modules/workflow/settings/test-email`) to send a synchronous diagnostic message to the requesting admin's email address.

---

## Troubleshooting

| Symptom | Cause / Fix |
|---|---|
| `409 Conflict` when toggling module in Admin Settings | `modules.workflow.enabled` is explicitly set in `newsdify.config.json`. Update or remove that key and reload. |
| `403 STATUS_TRANSITION_FORBIDDEN` on content save | The user's role is not allowed to set the target status in `roleStatusPermissions`. Verify policy settings or use the PR submit flow (`in_review`). |
| `404 Not Found` on `/api/admin/modules/workflow/*` | The `workflow` module is disabled. Enable it in Admin Settings or `newsdify.config.json`. |
| Scheduled article did not publish on time | Confirm the `workflow` module is enabled, `status = 'scheduled'`, `published_at <= NOW()`, and inspect logs for `workflow.scheduler.error`. |
| Notifications remain `pending` or become `failed` | Check `smtpConfigured` in Settings, verify `NEWSDIFY_SECRET_SMTP_*` env vars are set before startup, inspect `workflow_notifications.last_error`, and run **Send Test Email**. |

---

## Zero-Downtime Rollback

1. **Immediate feature rollback (zero downtime, zero data loss):** Disable `workflow` in Admin Settings (or set `"modules": { "workflow": { "enabled": false } }` in `newsdify.config.json` and reload). Background workers stop immediately, status policy enforcement deactivates, and Admin UI panels hide while all content and `workflow_*` rows remain intact.
2. **Content status cleanup (optional):** Items left in `in_review`, `changes_requested`, `approved`, or `scheduled` remain hidden from public queries and can be moved back to `draft` via the Admin UI or SQL if needed.
3. **Schema rollback (optional, only if permanently removing module data):** Because the 5 `workflow_*` tables are additive and isolated, they can safely stay in place or be dropped:
   ```sql
   DROP TABLE IF EXISTS
     workflow_notifications,
     workflow_references,
     workflow_approvals,
     workflow_comments,
     workflow_audit_logs;
   ```
