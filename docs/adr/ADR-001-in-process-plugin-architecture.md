# ADR-001: In-Process Plugin Architecture with Graceful Application Replacement

- **Status:** Accepted
- **Date:** 2026-12-25

> **Direction clarification (2026-12-29):** A shared userspace sandbox per site is a future, non-blocking target only. The current administrator-trusted in-process model remains sufficient for MVP deployment and initial usage; this ADR remains applicable. Do not require sandbox implementation or compatibility work until demand or risk justifies it. See [trust model and future direction](../architecture/index.md#plugin-trust--risk-acceptance).

## Context

Newsdify is a project **rethinking the CMS** on Node.js and TypeScript. We need a plugin architecture that keeps content management simple and extensible while fitting naturally into the Node.js ecosystem and supporting multi-site shared hosting.

## Decision

1. **The website is the unit of execution, isolation, deployment, and scaling — not the plugin.**
2. **Application architecture:** Modular monolith built on Node.js LTS and Express.js.
3. **Extension architecture:** Event-driven microkernel with **in-process plugins** registered via `@newsdify/sdk` (`events`, `filters`, `routes`, `services`, `data`, `jobs`).
4. **Plugin updates:** Graceful application process replacement (readiness check + traffic switch + graceful shutdown) rather than hot module replacement (HMR) or IPC-isolated plugin hosts.
5. **Hosting isolation:** Per-website OS/container isolation.

## Consequences

### Positive
- Native Node.js developer experience without IPC serialization overhead or worker lifecycle complexity.
- Simple hosting model: 1 website = 1 supervised Node.js process.
- Clean horizontal scaling when plugins use SDK-provided state primitives (`ctx.data`, `ctx.cache`, `ctx.jobs`) instead of in-memory state.

### Trade-offs & Mitigations
- **Weak in-process runtime isolation:** A buggy plugin can throw, leak memory, or block the event loop. Mitigated via `try/catch` error boundaries with `pluginId` attribution, startup validation, health checks, crash-loop detection, and safe mode.
- **Shared-hosting memory footprint:** Idle Node.js processes consume more RAM than PHP-FPM. Mitigated by keeping cold-start time fast to enable future on-demand startup and idle shutdown.
- **Database migrations:** Graceful reload requires backward-compatible (expand-and-contract) schema changes or managed schema-less collections.
