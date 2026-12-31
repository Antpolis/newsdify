import { copyFile, mkdir, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import vue from "@vitejs/plugin-vue";
import { build as viteBuild, type Plugin } from "vite";
import { scanPluginSource } from "./scanner.js";

export const VIRTUAL_THEME_ENTRY_ID = "virtual:newsdify-theme-entry";
const RESOLVED_VIRTUAL_ENTRY_ID = "\0" + VIRTUAL_THEME_ENTRY_ID;

export interface ThemeManifest {
  id: string;
  name: string;
  version: string;
  entry?: string;
  css?: string;
}

export interface BuildThemeResult {
  bundlePath: string;
  cssPath?: string;
  manifest: ThemeManifest;
}

function validateManifest(raw: unknown, manifestPath: string): ThemeManifest {
  if (!raw || typeof raw !== "object") {
    throw new Error(`Invalid theme.json at ${manifestPath}: expected a JSON object`);
  }
  const obj = raw as Record<string, unknown>;
  for (const field of ["id", "name", "version"] as const) {
    if (typeof obj[field] !== "string" || obj[field].trim() === "") {
      throw new Error(`Invalid theme.json at ${manifestPath}: missing or empty "${field}"`);
    }
  }
  return {
    id: (obj.id as string).trim(),
    name: (obj.name as string).trim(),
    version: (obj.version as string).trim(),
    ...(typeof obj.entry === "string" ? { entry: obj.entry } : {}),
    ...(typeof obj.css === "string" ? { css: obj.css } : {})
  };
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await readFile(filePath);
    return true;
  } catch {
    return false;
  }
}

function toSafeIdentifier(index: number): string {
  return `Template_${index}`;
}

function toPosixPath(filePath: string): string {
  return filePath.split(path.sep).join("/");
}

export function createVirtualThemeEntryPlugin(
  layoutPath: string | null,
  setupPath: string | null,
  templates: Array<{ name: string; filePath: string }>
): Plugin {
  const lines: string[] = [];
  if (layoutPath) {
    lines.push(`import Layout from ${JSON.stringify(toPosixPath(layoutPath))};`);
  }
  if (setupPath) {
    lines.push(`import themeEntry from ${JSON.stringify(toPosixPath(setupPath))};`);
  }
  templates.forEach((tpl, i) => {
    lines.push(`import ${toSafeIdentifier(i)} from ${JSON.stringify(toPosixPath(tpl.filePath))};`);
  });
  lines.push("");
  lines.push("export default {");
  if (layoutPath) {
    lines.push("  layout: Layout,");
  }
  if (setupPath) {
    lines.push(
      '  setup: typeof themeEntry === "function" ? themeEntry : themeEntry?.setup,'
    );
  }
  lines.push("  templates: {");
  templates.forEach((tpl, i) => {
    lines.push(`    ${JSON.stringify(tpl.name)}: ${toSafeIdentifier(i)},`);
  });
  lines.push("  }");
  lines.push("};");

  const code = lines.join("\n") + "\n";

  return {
    name: "newsdify-virtual-theme-entry",
    enforce: "pre",
    resolveId(id) {
      if (id === VIRTUAL_THEME_ENTRY_ID || id.endsWith("/" + VIRTUAL_THEME_ENTRY_ID)) {
        return RESOLVED_VIRTUAL_ENTRY_ID;
      }
      return null;
    },
    load(id) {
      if (id === RESOLVED_VIRTUAL_ENTRY_ID) {
        return code;
      }
      return null;
    }
  };
}

export interface ThemeEntryInputs {
  layoutPath: string | null;
  setupPath: string | null;
  templates: Array<{ name: string; filePath: string }>;
}

export async function resolveThemeEntryInputs(
  themeDir: string
): Promise<ThemeEntryInputs> {
  const resolvedThemeDir = path.resolve(themeDir);
  const indexTemplatePath = path.join(resolvedThemeDir, "index.vue");
  if (!(await fileExists(indexTemplatePath))) {
    throw new Error(`Missing required index.vue in ${resolvedThemeDir}`);
  }

  const themeEntries = await readdir(resolvedThemeDir, { withFileTypes: true });
  const templates = themeEntries
    .filter(
      (entry) =>
        entry.isFile() &&
        entry.name.endsWith(".vue") &&
        entry.name !== "Layout.vue"
    )
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((entry) => ({
      name: entry.name.slice(0, -4),
      filePath: path.join(resolvedThemeDir, entry.name)
    }));

  const layoutCandidate = path.join(resolvedThemeDir, "Layout.vue");
  const layoutPath = (await fileExists(layoutCandidate)) ? layoutCandidate : null;

  const setupCandidate = path.join(resolvedThemeDir, "theme.ts");
  const setupPath = (await fileExists(setupCandidate)) ? setupCandidate : null;

  return { layoutPath, setupPath, templates };
}

export async function buildAndScanTheme(
  themeDir: string,
  outDir?: string
): Promise<BuildThemeResult> {
  const resolvedThemeDir = path.resolve(themeDir);
  const manifestPath = path.join(resolvedThemeDir, "theme.json");

  let rawManifestText: string;
  try {
    rawManifestText = await readFile(manifestPath, "utf-8");
  } catch {
    throw new Error(`Missing theme.json in ${resolvedThemeDir}`);
  }

  let parsedManifest: unknown;
  try {
    parsedManifest = JSON.parse(rawManifestText);
  } catch (err) {
    throw new Error(
      `Invalid JSON in ${manifestPath}: ${err instanceof Error ? err.message : String(err)}`
    );
  }
  const manifest = validateManifest(parsedManifest, manifestPath);

  const { layoutPath, setupPath, templates } = await resolveThemeEntryInputs(resolvedThemeDir);

  const distDir = path.join(resolvedThemeDir, "dist");

  await viteBuild({
    root: resolvedThemeDir,
    logLevel: "silent",
    plugins: [
      createVirtualThemeEntryPlugin(layoutPath, setupPath, templates),
      tailwindcss(),
      vue()
    ],
    define: {
      "process.env.NODE_ENV": JSON.stringify("production")
    },
    build: {
      outDir: distDir,
      emptyOutDir: true,
      ssr: VIRTUAL_THEME_ENTRY_ID,
      ssrEmitAssets: true,
      cssCodeSplit: false,
      rollupOptions: {
        external: ["vue", /^vue\//, /^@vue\//, "@newsdify/sdk", /^@newsdify\/sdk\//],
        output: {
          format: "esm",
          entryFileNames: "theme.mjs",
          assetFileNames: (assetInfo) => {
            if (assetInfo.names?.some((n) => n.endsWith(".css"))) {
              return "theme.css";
            }
            return "[name][extname]";
          }
        }
      }
    }
  });

  const bundlePath = path.join(distDir, "theme.mjs");
  const cssCandidate = path.join(distDir, "theme.css");
  const cssPath = (await fileExists(cssCandidate)) ? cssCandidate : undefined;

  const bundledCode = await readFile(bundlePath, "utf-8");
  const findings = scanPluginSource(bundledCode);
  if (findings.length > 0) {
    const details = findings.map((f) => `  - [${f.rule}] ${f.message}`).join("\n");
    throw new Error(`Security scan failed for ${themeDir}:\n${details}`);
  }

  if (outDir) {
    const resolvedOut = path.resolve(outDir);
    const outDist = path.join(resolvedOut, "dist");
    await mkdir(outDist, { recursive: true });
    await copyFile(manifestPath, path.join(resolvedOut, "theme.json"));
    await copyFile(bundlePath, path.join(outDist, "theme.mjs"));
    if (cssPath) {
      await copyFile(cssPath, path.join(outDist, "theme.css"));
    }
  }

  return { bundlePath, cssPath, manifest };
}
