import { createRequire } from "node:module";
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import vue from "@vitejs/plugin-vue";
import { createServer, type Connect, type ViteDevServer } from "vite";
import {
  createVirtualThemeEntryPlugin,
  resolveThemeEntryInputs,
  VIRTUAL_THEME_ENTRY_ID
} from "./theme-build.js";

const require = createRequire(import.meta.url);

export interface ThemeDevLoader {
  server: ViteDevServer;
  middlewares: Connect.Server;
  loadTheme(): Promise<{
    layout?: unknown;
    setup?: (ctx: unknown) => void | Promise<void>;
    templates: Record<string, unknown>;
  }>;
  close(): Promise<void>;
}

/**
 * Starts a Vite dev server in middleware mode for a theme directory so
 * `.vue` templates and `theme.ts` are compiled on demand via `ssrLoadModule`
 * without running a manual build during development.
 */
export async function createThemeDevLoader(
  themeDir: string
): Promise<ThemeDevLoader> {
  const resolvedThemeDir = path.resolve(themeDir);
  const { layoutPath, setupPath, templates } = await resolveThemeEntryInputs(
    resolvedThemeDir
  );

  const server = await createServer({
    root: resolvedThemeDir,
    logLevel: "silent",
    appType: "custom",
    server: {
      middlewareMode: true
    },
    resolve: {
      alias: [
        {
          find: /^vue\/server-renderer$/,
          replacement: require.resolve("vue/server-renderer").replace(/\.js$/, ".mjs")
        },
        {
          find: /^vue$/,
          replacement: require.resolve("vue/dist/vue.esm-bundler.js")
        }
      ]
    },
    plugins: [
      createVirtualThemeEntryPlugin(layoutPath, setupPath, templates),
      tailwindcss(),
      vue()
    ]
  });

  return {
    server,
    middlewares: server.middlewares,
    async loadTheme() {
      const mod = await server.ssrLoadModule(VIRTUAL_THEME_ENTRY_ID);
      return mod.default as {
        layout?: unknown;
        setup?: (ctx: unknown) => void | Promise<void>;
        templates: Record<string, unknown>;
      };
    },
    close() {
      return server.close();
    }
  };
}
