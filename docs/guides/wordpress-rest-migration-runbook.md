# WordPress REST Migration & Rollback Runbook

This runbook covers migrating content from a WordPress site (default: `https://relak.la`) into Newsdify using the CLI under `scripts/migration/index.ts`, syncing GitHub sub-issues for tracking, and rolling back created entities safely.

## Prerequisites

- **Node.js** with native TypeScript execution (matching the repository runtime).
- **Running Newsdify instance** reachable at `NEWSDIFY_BASE_URL` with an admin account capable of creating users, terms, media, and content.
- **WordPress Application Password** for a user with read access to `users`, `categories`, `tags`, `posts`, and `pages` (including non-public statuses when `context=edit` is used).
- **Authenticated `gh` CLI** (only required for `--sync-subissues` and `--close-migrated`).

## Environment Configuration (`.migration.env`)

Create a `.migration.env` file in the repository root (or export the same variables in your shell). Shell environment variables override `.migration.env`.

```dotenv
# WordPress source
WP_BASE_URL=https://relak.la
USERNAME=wp-migration-user
PASSWORD=xxxx xxxx xxxx xxxx

# Newsdify target
NEWSDIFY_BASE_URL=http://localhost:3000
NEWSDIFY_EMAIL=admin@example.com
NEWSDIFY_PASSWORD=replace-with-admin-password
```

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `WP_BASE_URL` | No | `https://relak.la` | Source WordPress base URL (trailing slashes stripped). |
| `USERNAME` | Yes (for WP calls) | `""` | WordPress username for REST API Basic Auth. |
| `PASSWORD` | Yes (for WP calls) | `""` | WordPress Application Password. |
| `NEWSDIFY_BASE_URL` | No | `http://localhost:3000` | Target Newsdify base URL (trailing slashes stripped). |
| `NEWSDIFY_EMAIL` | Yes (for migration/rollback) | `""` | Newsdify admin email used to log in. |
| `NEWSDIFY_PASSWORD` | Yes (for migration/rollback) | `""` | Newsdify admin password. |

> [!CAUTION]
> **Secret Hygiene:**
> - **Never commit `.migration.env`**, `migration-state/`, or raw manifest/inventory files containing credentials or internal data.
> - **Never log or paste** `PASSWORD`, `NEWSDIFY_PASSWORD`, `Authorization` headers, cookies, or tokens into issues, PRs, or chat logs.
> - The CLI automatically redacts known secrets, `Authorization`, `Cookie`, `Set-Cookie`, and password/token query pairs via `redactSecrets()` on error output.

## Step-by-Step Migration Procedure

All commands are run from the repository root:

```bash
node scripts/migration/index.ts <flags>
```

### 1. Export WordPress Inventory

Pulls all `users`, `categories`, `tags`, `posts`, and `pages` (statuses: `publish,draft,private,pending,future` with `context=edit`) into `migration-state/inventory.json` (override with `--out <path>`).

```bash
node scripts/migration/index.ts --inventory
```

Optional custom output path:

```bash
node scripts/migration/index.ts --inventory --out migration-state/inventory.json
```

Verify the printed JSON `counts` match expectations before proceeding.

### 2. Seed Prerequisites (Authors & Taxonomies)

Seed authors and taxonomies ahead of content migration:

```bash
node scripts/migration/index.ts --seed-prereqs
```

Or run them individually:

```bash
node scripts/migration/index.ts --migrate-authors
node scripts/migration/index.ts --migrate-taxonomies
```

Each run writes a JSONL manifest under `migration-state/` recording every `created` and `reused` entity (`entityType`, `action`, `wpId`, `newsdifyId`, `slug`, `url`). Pass `--manifest <path>` to append to a specific manifest file.

### 3. Single-URL Smoke Test & Clean Restore

Test the full pipeline (authors, taxonomies, media import, content creation) on a single WordPress URL before running the full migration:

```bash
node scripts/migration/index.ts --migrate-url https://relak.la/your-sample-post/
```

Verify the migrated item in Newsdify Admin (`/admin`) and on the public site:

- Title, slug, status, author, categories, and tags match WordPress.
- Body HTML renders cleanly and images are imported (or logged as graceful warnings if unreachable).
- Save the `manifestPath` printed in the JSON summary.

Roll back only that URL to verify clean restore:

```bash
node scripts/migration/index.ts --rollback-url https://relak.la/your-sample-post/
```

To target a specific manifest file instead of the latest `migration-state/*.jsonl`:

```bash
node scripts/migration/index.ts --rollback migration-state/<run-id>.jsonl --rollback-url https://relak.la/your-sample-post/
```

> [!NOTE]
> The CLI exits with status code `1` if any rollback DELETE fails (`summary.failed > 0`).

### 4. GitHub Sub-Issue Sync

Preview sub-issue creation/updates against the tracking issue (default repo `Antpolis/newsdify`, override with `--repo <owner/repo>`):

```bash
node scripts/migration/index.ts --sync-subissues --main-issue 75 --dry-run
```

Optional flags:

- `--inventory <path>` (default: `migration-state/inventory.json`)
- `--state <path>` (default state file from `github-sync.ts`)
- `--delay-ms <ms>` (delay between GitHub API calls to avoid secondary rate limits)

Run live once the dry-run output looks right:

```bash
node scripts/migration/index.ts --sync-subissues --main-issue 75
```

### 5. Full Content Migration & Close Migrated Sub-Issues

Run the full content migration (automatically runs authors and taxonomies first, reusing existing records):

```bash
node scripts/migration/index.ts --migrate-contents
```

For staged batches, use `--limit <n>` and `--offset <n>`:

```bash
node scripts/migration/index.ts --migrate-contents --limit 50 --offset 0
node scripts/migration/index.ts --migrate-contents --limit 50 --offset 50
```

Record the `manifestPath` from the output, then preview closing the migrated sub-issues:

```bash
node scripts/migration/index.ts --close-migrated --manifest migration-state/<run-id>.jsonl --dry-run
```

Run live:

```bash
node scripts/migration/index.ts --close-migrated --manifest migration-state/<run-id>.jsonl
```

### 6. Full Rollback

To roll back an entire migration run from its manifest file:

```bash
node scripts/migration/index.ts --rollback migration-state/<run-id>.jsonl
```

Rollback deletes only entries with `action === "created"` (entries with `reused` are skipped and counted in `skippedReused`). Deletion runs strictly in reverse foreign-key order:

1. `content` → `DELETE /api/admin/contents/:id`
2. `term` → `DELETE /api/admin/terms/:id`
3. `media` → `DELETE /api/admin/media/:id`
4. `user` → `DELETE /api/admin/users/:id` (skips the currently authenticated `activeUserId` to prevent self-lockout, counted in `skippedActiveUser`)

## Troubleshooting & Known Behaviors

### Image Import Warnings (SSRF / Third-Party 403 or 404)
- **Symptom:** JSON warning logs with `"event": "media_import_failed"` during content migration.
- **Cause:** Third-party hosts may return `403`/`404`, or Newsdify's SSRF protection may reject private/unreachable image URLs.
- **Behavior:** Non-fatal. `MediaImporter` increments `failed`, logs a structured warning, and lets the content migration continue. Review warnings post-run and manually upload any critical missing assets.

### Embedded `<iframe>` Fallback to `<a>`
- **Symptom:** Embedded `<iframe>` elements in WordPress HTML appear as anchor links (`<a>`) in migrated Newsdify content.
- **Behavior:** Intentional sanitization/conversion fallback so untrusted embeds do not break rendering or violate content safety policies.

### `409 MEDIA_IN_USE` During Media Delete
- **Symptom:** Rollback reports `DELETE /api/admin/media/<id> failed with status 409`.
- **Cause:** The media asset is still referenced by a content record that was not part of the rollback scope (for example, a partial `--rollback-url` run or a manually created post).
- **Resolution:** Ensure referencing content is deleted or updated first, then re-run rollback.

### Idempotent `404` on Rollback Retry
- **Symptom:** Re-running `--rollback` on the same manifest prints a higher `alreadyGone` count.
- **Behavior:** Safe and expected. A `404` response is treated as `alreadyGone` rather than an error, so rollback retries are idempotent.

### GitHub Secondary Rate-Limit Backoff
- **Symptom:** `--sync-subissues` or `--close-migrated` runs slowly or pauses between requests.
- **Cause:** GitHub enforces secondary rate limits on rapid issue mutations.
- **Resolution:** Keep the default delay or increase `--delay-ms <ms>` (and resume from the persisted state file if interrupted).
