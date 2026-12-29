import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { CompiledThemeModule } from "./ssr.js";

const require = createRequire(import.meta.url);

export const THEME_ID_RE = /^[a-z0-9-]+$/;

export function isValidThemeId(themeId: string): boolean {
  return THEME_ID_RE.test(themeId);
}

export interface ThemeManifest {
  id: string;
  name?: string;
  version?: string;
  entry?: string;
  css?: string;
  [key: string]: unknown;
}

export interface LoadedTheme {
  id: string;
  manifest: ThemeManifest;
  themeDir: string;
  distDir: string;
  module: CompiledThemeModule;
  cssPath?: string;
}

function isInsideDir(targetPath: string, baseDir: string): boolean {
  const rel = path.relative(baseDir, targetPath);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

/**
 * Loads a pre-built theme from `<themesDir>/<themeId>`.
 * Validates `themeId`, parses `theme.json`, dynamically imports `dist/theme.mjs`,
 * and verifies that `templates.index` is exported.
 */
export async function loadThemeFromDir(
  themesDir: string,
  themeId: string
): Promise<LoadedTheme> {
  if (!isValidThemeId(themeId)) {
    throw new Error(`Invalid theme id "${themeId}": must match ${THEME_ID_RE}`);
  }

  const resolvedThemesDir = path.resolve(themesDir);
  const themeDir = path.resolve(resolvedThemesDir, themeId);
  if (!isInsideDir(themeDir, resolvedThemesDir)) {
    throw new Error(`Theme path for "${themeId}" escapes themesDir`);
  }

  const manifestPath = path.join(themeDir, "theme.json");
  const rawManifest = await readFile(manifestPath, "utf-8");
  const manifest = JSON.parse(rawManifest) as ThemeManifest;

  if (!manifest.id || !isValidThemeId(manifest.id)) {
    throw new Error(`Invalid theme.json at ${manifestPath}: missing or invalid id`);
  }

  const entryRelative = manifest.entry ?? "dist/theme.mjs";
  const entryPath = path.resolve(themeDir, entryRelative);
  if (!isInsideDir(entryPath, themeDir)) {
    throw new Error(`Theme entry "${entryRelative}" escapes theme directory`);
  }

  let imported: {
    default?: CompiledThemeModule;
    templates?: CompiledThemeModule["templates"];
    layout?: CompiledThemeModule["layout"];
  };
  try {
    imported = (await import(pathToFileURL(entryPath).href)) as typeof imported;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code !== "ERR_MODULE_NOT_FOUND") {
      throw err;
    }
    // Under strict node_modules layouts (e.g. pnpm), site/ themes cannot resolve
    // bare "vue", "vue/server-renderer", or SDK imports directly. Rewrite them to file URLs.
    const rawCode = await readFile(entryPath, "utf-8");
    const vueUrl = pathToFileURL(require.resolve("vue")).href;
    const vueSsrUrl = pathToFileURL(require.resolve("vue/server-renderer")).href;
    let rewritten = rawCode
      .replace(/from\s+["']vue["']/g, `from "${vueUrl}"`)
      .replace(/from\s+["']vue\/server-renderer["']/g, `from "${vueSsrUrl}"`);
    const sdkUiPath = path.resolve(process.cwd(), "packages/sdk/dist/ui/index.js");
    if (existsSync(sdkUiPath)) {
      rewritten = rewritten.replace(
        /from\s+["']@newsdify\/sdk\/ui["']/g,
        `from "${pathToFileURL(sdkUiPath).href}"`
      );
    }
    const sdkRootPath = path.resolve(process.cwd(), "packages/sdk/dist/index.js");
    if (existsSync(sdkRootPath)) {
      rewritten = rewritten.replace(
        /from\s+["']@newsdify\/sdk["']/g,
        `from "${pathToFileURL(sdkRootPath).href}"`
      );
    }
    const dataUrl = `data:text/javascript;base64,${Buffer.from(rewritten, "utf-8").toString("base64")}`;
    imported = (await import(dataUrl)) as typeof imported;
  }

  const compiled: CompiledThemeModule | undefined =
    imported.default && typeof imported.default === "object" && imported.default.templates
      ? imported.default
      : imported.templates
        ? { layout: imported.layout, templates: imported.templates }
        : undefined;

  if (!compiled || typeof compiled.templates !== "object" || !compiled.templates.index) {
    throw new Error(
      `Theme "${manifest.id}" must export templates including "index" from ${entryRelative}`
    );
  }

  const distDir = path.resolve(themeDir, "dist");
  const cssCandidate = manifest.css
    ? path.resolve(themeDir, manifest.css)
    : path.join(distDir, "theme.css");
  const cssPath =
    isInsideDir(cssCandidate, themeDir) && existsSync(cssCandidate) ? cssCandidate : undefined;

  return {
    id: manifest.id,
    manifest,
    themeDir,
    distDir,
    module: compiled,
    cssPath
  };
}
