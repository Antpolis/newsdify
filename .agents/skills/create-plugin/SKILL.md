---
name: create-plugin
description: Create, build, and security-scan a Newsdify plugin using @newsdify/sdk and plugin.json. Use when adding a new plugin to the Newsdify prototype.
---

# Create a Newsdify Plugin

Follow this procedure when creating a new plugin under `plugins/<plugin-id>/`:

1. **Create `plugin.json` manifest** declaring:
   - `id` (lowercase slug, e.g. `seo`)
   - `name` and `version`
   - `entry` (`./dist/index.mjs`)
   - `permissions`:
     - `collections`: array of collection names the plugin may read/write via `ctx.data`
     - `routesPrefix`: URL prefix for plugin routes (e.g. `/plugins/seo`)

2. **Author `src/index.ts`** using `definePlugin` from `@newsdify/sdk`:
   - Register `events`, `filters`, `routes`, and `services` inside `setup(ctx)`.
   - Never import `child_process`, `fs`, `net`, `vm`, or read `process.env`.
   - Never use `eval` or `new Function`.

3. **Bundle, scan, and install into `site/plugins/`**:
   ```bash
   pnpm newsdify plugin build plugins/<plugin-id> --out site/plugins/<plugin-id>
   ```
   This bundles `src/index.ts` into `dist/index.mjs` (single ESM file), runs the static security scanner, and copies `plugin.json` + `dist/index.mjs` into `site/plugins/<plugin-id>/`.

4. **Verify**:
   - Run `pnpm test` to confirm the plugin loads cleanly in `@newsdify/core` and respects manifest permissions.
