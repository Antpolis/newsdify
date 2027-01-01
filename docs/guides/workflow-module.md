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

## Phase 2: Configurable Workflow Engine, IMAP Intake & AI Bot (`SPEC-014`)

Phase 2 extends the `workflow` core module with a node-based DAG automation engine (`input`, `ai`, `triage`, `decision`, `create_article`), single-mailbox IMAP email intake, OpenAI-powered research/drafting, a Vue Flow visual editor, a human-in-the-loop Triage Queue, and a Run Inspector.

### IMAP & OpenAI Secrets (`NEWSDIFY_SECRET_*`)

> **Security rule:** All IMAP and OpenAI credentials live **strictly** in `NEWSDIFY_SECRET_*` environment variables. They are captured once on startup, stripped from `process.env` before any plugin loads, exposed only to internal core modules via `ctx.secrets`, and are **never** stored in plaintext in the database (`settings` or `workflow_definitions.graph`), returned by API responses, or logged.

| Environment Variable | Required | Purpose |
|---|---|---|
| `NEWSDIFY_SECRET_IMAP_HOST` | Yes (for IMAP intake) | Single IMAP mailbox hostname |
| `NEWSDIFY_SECRET_IMAP_PORT` | Yes (for IMAP intake) | IMAP server port (e.g. `993`) |
| `NEWSDIFY_SECRET_IMAP_USER` | Yes (for IMAP intake) | IMAP login username |
| `NEWSDIFY_SECRET_IMAP_PASS` | Yes (for IMAP intake) | IMAP login password / app password |
| `NEWSDIFY_SECRET_IMAP_TLS` | Optional | Enable/disable TLS (`true` / `false`) |
| `NEWSDIFY_SECRET_OPENAI_API_KEY` | Yes (for `ai` nodes) | OpenAI or OpenAI-compatible API key |
| `NEWSDIFY_SECRET_OPENAI_BASE_URL` | Optional | Custom OpenAI-compatible API base URL |
| `NEWSDIFY_SECRET_OPENAI_MODEL` | Optional | Default model override for `ai` nodes |

When IMAP or OpenAI secrets are unset, the definitions API reports `imapConfigured: false` / `openaiConfigured: false`. Unconfigured IMAP polling degrades to a zero-error no-op; unconfigured `ai` nodes fail cleanly with `OPENAI_NOT_CONFIGURED`.

### Single-Mailbox IMAP Intake & Attachment Safety

- **Recipient-address routing:** Incoming emails from the single configured IMAP mailbox are matched by `To:` / `Delivered-To:` address against enabled workflow definitions' `input` nodes and routed to the configured target `contentType` (default `"article"`).
- **Sender trust policy (mandatory):** Each `input` node must match either a whitelisted sender email address/domain **or** a configured trusted IMAP folder. Untrusted emails are ignored and logged (`workflow.imap.untrusted_skipped`) before any `ai` node runs.
- **Idempotency:** Each ingested email sets `workflow_runs.dedupe_key = "imap:<message_id>"` (`UNIQUE`), preventing duplicate runs.
- **Post-processing (`\Seen` vs. `processedFolder`):** Ingested messages are marked `\Seen` (Read) by default, or moved to the node's configured `processedFolder` when set.
- **Media Library attachment restrictions:** Attachments pass through `validateMediaFile` and are limited to Newsdify's validated Media Library allowlist (**JPEG, PNG, WebP, GIF, PDF only**). Caps are **10 MB per attachment** and **25 MB total per email**. Unsupported (e.g. `.docx`, `.xlsx`, `.zip`, `.html`, `.svg`) or oversized attachments are skipped and recorded in `run.context.skippedAttachments`.

### Cloning & Customizing Templates in Vue Flow

Open **Editorial Workflow → Workflows** in the Admin UI to clone and customize the 3 built-in templates in the Vue Flow drag-and-drop visual editor (saving persists node `{ x, y }` positions in `workflow_definitions.graph`):

1. **Editorial Research & Triage (Default):** `input` → `ai` (research) → `triage` → `create_article`
2. **Fast Intake (No AI):** `input` → `triage` → `create_article`
3. **Smart Auto-Draft with Routing:** `input` → `ai` (research + draft) → `decision` (`ai.confidence >= 0.8` → `create_article` | `default` → `triage` → `create_article`)

Graph saves are validated server-side: exactly one `input` entry node, valid edges with zero cycles, and a mandatory `default` fallback edge on every `decision` node. Invalid graphs return `400 Bad Request`.

### Triage Queue (`allowedRoles`), Run Inspector & Retry

- **Human-in-the-loop Triage Queue:** Runs reaching a `triage` node pause cleanly (`status = "waiting_triage"`). Each `triage` node configures `allowedRoles` (default `["admin", "editor"]`; add `"author"` to allow writer self-claim). Permitted users can **Claim / Assign**, **Approve** (optionally overriding `contentType`, `title`, or `notes`), or **Discard** runs.
- **Safety boundary:** The `create_article` node can only create `status = "draft"` content via `ContentService`, attaching uploaded media and URL references to `workflow_references` and writing a `system` entry to `workflow_audit_logs`. It never publishes or schedules content directly.
- **Run Inspector & "Retry from Failed Node":** Open **Editorial Workflow → Runs** to inspect run status, `graph_snapshot`, `context`, and chronological step logs (`workflow_run_steps`). For `failed` runs, click **Retry from Failed Node** (`POST /api/admin/modules/workflow/runs/:id/retry`) to resume from `current_node_id` without re-ingesting the IMAP email.

---

## Troubleshooting

| Symptom | Cause / Fix |
|---|---|
| `409 Conflict` when toggling module in Admin Settings | `modules.workflow.enabled` is explicitly set in `newsdify.config.json`. Update or remove that key and reload. |
| `403 STATUS_TRANSITION_FORBIDDEN` on content save | The user's role is not allowed to set the target status in `roleStatusPermissions`. Verify policy settings or use the PR submit flow (`in_review`). |
| `404 Not Found` on `/api/admin/modules/workflow/*` | The `workflow` module is disabled. Enable it in Admin Settings or `newsdify.config.json`. |
| Scheduled article did not publish on time | Confirm the `workflow` module is enabled, `status = 'scheduled'`, `published_at <= NOW()`, and inspect logs for `workflow.scheduler.error`. |
| Notifications remain `pending` or become `failed` | Check `smtpConfigured` in Settings, verify `NEWSDIFY_SECRET_SMTP_*` env vars are set before startup, inspect `workflow_notifications.last_error`, and run **Send Test Email**. |
| `imapConfigured: false` or IMAP emails not ingested | Verify `NEWSDIFY_SECRET_IMAP_HOST`, `_PORT`, `_USER`, and `_PASS` are set before startup, the definition is `enabled: true`, recipient matches `To:`/`Delivered-To:`, and sender passes the whitelist or trusted folder check. |
| `ai` step fails with `OPENAI_NOT_CONFIGURED` or timeout | Set `NEWSDIFY_SECRET_OPENAI_API_KEY` (and optional `_BASE_URL` / `_MODEL`) before startup. Custom endpoints without `web_search` automatically fall back to SSRF-safe email-URL fetching (`workflow.ai.web_search_fallback`). Use **Retry from Failed Node** after fixing. |
| Attachment missing from draft references | Check `run.context.skippedAttachments` in the Run Inspector; only JPEG/PNG/WebP/GIF/PDF within 10 MB/file and 25 MB/email are ingested. |
| `400 Bad Request` saving workflow graph in Vue Flow | Ensure exactly one `input` entry node exists, no cycles remain, all edges connect valid nodes, and every `decision` node has a `default` branch. |

---

## Zero-Downtime Rollback

1. **Immediate feature rollback (zero downtime, zero data loss):**
   - To stop only Phase 2 automation while keeping `SPEC-012` editorial review/scheduling/SMTP active: disable the relevant workflow definitions in **Editorial Workflow → Workflows**.
   - To roll back the entire module: disable `workflow` in Admin Settings (or set `"modules": { "workflow": { "enabled": false } }` in `newsdify.config.json` and reload). Background workers stop immediately, status policy enforcement deactivates, and Admin UI panels hide while all content and `workflow_*` rows remain intact.
2. **Content status cleanup (optional):** Items left in `in_review`, `changes_requested`, `approved`, or `scheduled` remain hidden from public queries and can be moved back to `draft` via the Admin UI or SQL if needed.
3. **Schema rollback (optional, only if permanently removing module data):** Because all `workflow_*` tables are additive and isolated, they can safely stay in place or be dropped:
   ```sql
   -- Optional Phase 2 rollback only (keeps SPEC-012 tables)
   DROP TABLE IF EXISTS
     workflow_run_steps,
     workflow_runs,
     workflow_definitions;

   -- Optional Phase 1 rollback
   DROP TABLE IF EXISTS
     workflow_notifications,
     workflow_references,
     workflow_approvals,
     workflow_comments,
     workflow_audit_logs;
   ```
