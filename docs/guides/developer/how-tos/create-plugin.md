# How to Create a Plugin

Plugins extend a Newsdify site in **user space** using `@newsdify/sdk` (never import from `@newsdify/core`).

## 1. Create the Plugin Folder

Create `plugins/<id>/` with a `plugin.json` manifest and `src/index.ts`:

```json
{
  "id": "my-plugin",
  "name": "My Plugin",
  "version": "0.1.0",
  "entry": "dist/index.mjs",
  "permissions": {
    "collections": ["items"],
    "routesPrefix": "/my-plugin"
  }
}
```

```ts
import { definePlugin } from "@newsdify/sdk";

export default definePlugin({
  id: "my-plugin",
  async setup(ctx) {
    ctx.logger.info("Plugin initialized");

    ctx.routes.get("/hello", () => ({ message: "Hello from my-plugin" }));

    ctx.events.on("content.created", (payload) => {
      ctx.logger.info("Content created", { payload });
    });

    ctx.filters.register("content.bodyHtml", (payload) => payload);
  }
});
```

## 2. Build, Scan & Install

Bundle the plugin into a single ESM file (`dist/index.mjs`), run the static security scanner, and install it into your site:

```bash
pnpm newsdify plugin build plugins/my-plugin --out site/plugins/my-plugin
```

## 3. Reload the Site

Restart the site process (or trigger graceful reload in hosting). Core strips `NEWSDIFY_SECRET_*` env vars before loading your plugin.
