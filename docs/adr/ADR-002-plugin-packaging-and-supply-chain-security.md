# ADR-002: Plugin Packaging & Supply-Chain Security

- **Status:** Accepted
- **Date:** 2026-12-25

> **Direction clarification (2026-12-29):** A shared userspace sandbox per site is a future, non-blocking target only. The current administrator-trusted in-process model remains sufficient for MVP deployment and initial usage; this ADR remains applicable. Do not require sandbox implementation or compatibility work until demand or risk justifies it. See [trust model and future direction](../architecture/index.md#plugin-trust--risk-acceptance).

## Context

Because plugins execute in-process inside a website's Node.js runtime (ADR-001), running raw `npm install` on hosting servers introduces severe supply-chain risks: `postinstall` script execution, deep transitive dependency trees, native `node-gyp` addons, and runtime access to `process.env` secrets.

## Decision

1. **No `npm install` on hosting servers.** Plugins are distributed as **single pre-bundled ESM files** alongside a declarative `plugin.json` manifest and checksum/signature.
2. **Marketplace builds from source.** Marketplace CI builds plugins from a pinned Git commit + lockfile using `npm ci --ignore-scripts`, rejects native addons, bundles via `esbuild`, and signs the output.
3. **Automated static security scanning.** Every plugin bundle is scanned prior to publish and before local load to reject forbidden APIs (`child_process`, `eval`, `new Function`, `vm`, `process.env`, raw `fs`/`net` imports).
4. **Declarative capability manifest (`plugin.json`).** Plugins must declare the collections, routes, and permissions they require; the core runtime enforces these boundaries on `ctx`.
5. **Secret stripping at boot.** Core loads sensitive environment variables (`NEWSDIFY_SECRET_*`) into private closures and removes them from `process.env` before importing any plugin code.
6. **Tiered marketplace trust:**
   - **Tier 1 (Official):** First-party plugins maintained by Newsdify covering core CMS needs.
   - **Tier 2 (Verified):** Source-built, statically scanned, diff-reviewed on permission/dependency changes, signed by marketplace.
   - **Tier 3 (Private/Custom):** Explicit opt-in for agency/bespoke plugins, never listed publicly.

## Consequences

### Positive
- Eliminates install-time `postinstall` attacks and transitive dependency conflicts on production servers.
- Reduces review burden via automated AST scanning and diff-based update checks.
- Provides defense in depth against accidental or opportunistic secret exfiltration.

### Trade-offs & Limits
- In-process JavaScript cannot stop a determined malicious actor who bypasses static checks. If untrusted third-party execution becomes mandatory, untrusted plugins must move to a sandboxed runtime (e.g., V8 Isolates or WASM).
