import { copyFile, mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { scanPluginSource } from "./scanner.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export async function buildAndScanPlugin(
  pluginDir: string,
  outDir?: string
): Promise<{ bundlePath: string }> {
  const resolvedPluginDir = path.resolve(pluginDir);
  const entryFile = path.join(resolvedPluginDir, "src/index.ts");
  const outFile = path.join(resolvedPluginDir, "dist/index.mjs");
  const sdkEntry = path.resolve(__dirname, "../../sdk/dist/index.js");

  await build({
    entryPoints: [entryFile],
    outfile: outFile,
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node22",
    alias: {
      "@newsdify/sdk": sdkEntry
    }
  });

  const bundledCode = await readFile(outFile, "utf-8");
  const findings = scanPluginSource(bundledCode);

  if (findings.length > 0) {
    const details = findings.map((f) => `  - [${f.rule}] ${f.message}`).join("\n");
    throw new Error(`Security scan failed for ${pluginDir}:\n${details}`);
  }

  if (outDir) {
    const resolvedOut = path.resolve(outDir);
    await mkdir(path.join(resolvedOut, "dist"), { recursive: true });
    await copyFile(path.join(resolvedPluginDir, "plugin.json"), path.join(resolvedOut, "plugin.json"));
    await copyFile(outFile, path.join(resolvedOut, "dist/index.mjs"));
  }

  return { bundlePath: outFile };
}
