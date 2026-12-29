# ADR-004: Session Minutes — Userspace Trust, Configuration, and Future Isolation

- **Status:** Accepted decision record; future sandbox implementation is deferred
- **Discussion dates:** 2026-12-28–2026-12-29 (+08:00)
- **Decision owner:** Founder
- **Scope:** Significant decisions and discussion from the session; not an implementation spec or delivery authorization

## Context

The discussion began with mixed `.ts` and `.js` imports, backend bundling, and development tooling, then examined configuration, secret exposure, plugin trust, and userspace isolation. The founder explored a stronger sandbox boundary but ultimately confirmed that the current administrator-trusted model is sufficient for MVP deployment and initial usage. This record preserves the final decisions and distinguishes them from proposals explored earlier.

## 1. Imports, Bundling, and Deployment

### Findings

- Shared TypeScript configuration uses `NodeNext`, `allowImportingTsExtensions`, and `rewriteRelativeImportExtensions`. Relative `.ts` imports can be rewritten to `.js`; `.js` imports can resolve to TypeScript source while retaining runtime-compatible output paths.
- Core already uses Vite to bundle backend code with production dependencies externalized. The CLI currently uses plain TypeScript compilation rather than bundling.
- Vite and `tsx` support extensionless imports, but changing type-checking settings alone does not make extensionless emitted imports runnable directly in Node ESM.

### Direction and limits

The founder wants bundled backend deployment and accepts a distribution plus production dependencies. Aligning bundled code with bundler-oriented TypeScript resolution and eventually bundling the CLI were recommendations, not completed changes or a finalized build migration.

Do not remove extensions globally or claim production compatibility without validating the corresponding build and runtime paths. Ts.ED decorator metadata and dependency injection also need verification when build behavior changes.

## 2. Development Launcher

The founder requested removal of the custom `scripts/dev.mjs` launcher in favor of package scripts and automatic restart using `tsx watch` or equivalent.

The session changed package scripts to perform initial builds, run Vite build watchers, and use `tsx watch` for CLI/backend/SDK changes. The custom launcher was removed. This preserves build-and-restart behavior; admin UI build watching is not browser HMR.

Validation observed parallel watcher startup and a bundle-triggered restart, but full server startup was not verified: pnpm build approvals and an existing unresolved `./db/schema.js` import blocked the initial workflow. These limitations are evidence from this session, not permanent architectural constraints. No claim of a fully working development environment follows from this record.

## 3. Configuration and Secret Handling

### Accepted

- Retain `captureAndStripSecrets`: capture `NEWSDIFY_SECRET_*` for internal core use and remove them from `process.env` before plugin execution.
- Load environment configuration once; do not reload stripped secrets into the environment afterward.
- Keep secrets out of logs and supported plugin interfaces. Do not expose raw database connections, full server configuration, or the platform DI container through the SDK.
- Secret stripping reduces accidental and opportunistic exposure. It is not a hostile-code sandbox and cannot prevent every alternative access path, including readable configuration files.

### Discussed, not selected for implementation

Ts.ED configuration may centralize startup loading, validation, and injection. It does not supply an automatic “core-only key” security boundary. An internal secrets provider is a possible implementation approach, not a completed migration.

Database-backed website settings remain a separate concern: the existing configuration service resolves database values before defaults before environment values. Any future replacement must deliberately preserve or explicitly revise that contract.

## 4. Current Plugin Trust Model — Accepted for MVP

Administrator-trusted sites and backend plugins run in-process. Installing executable site code is a trust decision that can grant access to the website runtime. Malicious code may compromise that site's runtime, data, and accessible secrets; this residual risk is accepted for current delivery.

Keep practical safeguards: SDK conventions, scoped capabilities, bundle scanning, secret stripping, safe logging, and hosting isolation. Passing a scan is not proof of safety. Risk acceptance does not authorize removal of authentication or existing safeguards.

Do not build custom per-key configuration permissions, speculative bridge layers, or sandbox infrastructure merely to imply isolation that the present execution model cannot provide.

## 5. Future Target — One Shared Userspace Sandbox per Site

### Intended boundary

- Everything under the site directory is user-controlled: plugins, themes, custom code, configuration, uploads, and static assets.
- Executable plugins, theme logic, and custom site code would share one restricted runtime per site. Data and assets are not automatically executable.
- The provider-installed CLI would start trusted core, which manages the restricted runtime and exposes host-enforced, site-bound SDK capabilities.
- Core would retain privileged HTTP/authentication handling, database connections, secrets, and host operations outside userspace.
- Userspace would receive no direct host environment, filesystem, unrestricted network, core internals, database connection, or DI container access.
- Compatible bundled utility libraries could run without acquiring additional host authority. SDK-only host access is not necessarily a ban on all third-party libraries.

### Explicit tradeoffs

Plugins and other code inside the same site sandbox share trust. No strong per-plugin isolation is promised. A shared capability can be abused, and one plugin may disrupt its site's userspace.

A sandbox is not necessarily one OS process or PID. Separate processes alone do not establish restricted authority. Node `vm` and worker threads must not be treated as security sandboxes. Server-side isolation also does not make browser-delivered scripts safe.

This is a future target, **not implemented protection, an MVP deployment blocker, or a current feature/SDK compatibility gate**. Existing host-side imports and rendering remain acceptable under the administrator-trusted model.

## 6. Future Feasibility Discussion — Not Current Commitments

Potential work includes selecting an established restricted runtime, defining serializable capability contracts, replacing direct Express object sharing, keeping userspace service objects local, moving Vue SSR/theme execution, and preserving isolation in development paths. These are future evaluation topics, not approved implementation tasks.

Preferences explored during shaping included macOS/Linux on arm64/x64, preserving hot-loading, allowing breaking changes with migration guidance, buffered responses before streaming, and initially omitting outbound network access. CPU/memory and crash containment were separated from access isolation. Following the founder's scope correction, **none of these constitutes a current delivery commitment or acceptance gate**; reassess them if work is activated.

Ghost's external API/webhook integrations and EmDash's sandboxed/native split were compared as examples, not selected dependencies. EmDash documentation describes capability-enforced sandboxed plugins and trusted in-process native plugins; exact process allocation depends on the runner.

## 7. Delivery Scope Correction — Final Decision

Earlier discussion treated sandboxing as an immediate migration with feasibility gates and implementation slices. The founder explicitly corrected this: avoid spending time on infrastructure before usage or demand warrants it.

Therefore:

- Current trusted sites/plugins are sufficient for MVP and first-phase usage.
- Preserve future direction in architecture and agent guidance, but do not block features or deployment on it.
- Prefer clear contracts and avoid unnecessary coupling where practical; do not add abstractions solely for hypothetical future isolation.
- Revisit sandbox implementation when actual users, customer demand, hosting requirements, or demonstrated risk justify the cost.
- No final sandbox SPEC, GitHub milestone, execution issues, runner selection, or sandbox implementation was created in this session. The earlier new-spec planning request did not become an implementation queue.

## Consequences

Newsdify can deliver and learn from real use without claiming nonexistent isolation. Future contributors retain a documented direction, while the current in-process trust decision remains valid. Any future activation must define concrete requirements and verify enforcement before advertising sandbox guarantees.

## Related Records

- [Architecture overview and risk acceptance](../architecture/index.md#plugin-trust--risk-acceptance)
- [Application architecture](../architecture/application-architecture.md)
- [Technical architecture](../architecture/technical-architecture.md)
- [ADR-001: In-process architecture](ADR-001-in-process-plugin-architecture.md)
- [ADR-002: Packaging and supply-chain security](ADR-002-plugin-packaging-and-supply-chain-security.md)
- [ADR-003: Controlled routing and Vue themes](ADR-003-controlled-routing-and-vue-themes.md)
- [Ghost integrations](https://ghost.org/help/integrations/)
- [EmDash plugin formats](https://docs.emdashcms.com/plugins/creating-plugins/choosing-a-format/)
