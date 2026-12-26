import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

export interface LintFinding {
  rule: "sdk-component-filename-prefix" | "sdk-component-export-prefix" | "sdk-component-name-prefix";
  file: string;
  message: string;
}

const SDK_COMPONENT_NAME_PATTERN = /^N[A-Z][A-Za-z0-9]*$/;
const SKIPPED_DIRS = new Set(["node_modules", "dist", ".git"]);
const LINTABLE_EXTENSIONS = new Set([".vue", ".ts", ".tsx", ".js", ".mjs"]);

export function isValidSdkComponentName(name: string): boolean {
  return SDK_COMPONENT_NAME_PATTERN.test(name);
}

export function isSdkUiPackageDir(packageDirName: string): boolean {
  return (
    packageDirName === "sdk" ||
    packageDirName === "ui" ||
    packageDirName.startsWith("theme-")
  );
}

export function lintSdkComponentFile(filePath: string, source: string): LintFinding[] {
  const findings: LintFinding[] = [];
  const ext = path.extname(filePath);

  if (ext === ".vue") {
    const baseName = path.basename(filePath, ".vue");
    if (!isValidSdkComponentName(baseName)) {
      findings.push({
        rule: "sdk-component-filename-prefix",
        file: filePath,
        message: `SDK Vue component file "${path.basename(filePath)}" must use the N prefix (e.g. "N${baseName.replace(/^n/i, "")}.vue").`
      });
    }

    const vueNamePatterns = [
      /defineOptions\s*\(\s*\{[^}]*\bname\s*:\s*["']([^"']+)["']/g,
      /export\s+default\s+(?:defineComponent\s*\(\s*)?\{[^}]*\bname\s*:\s*["']([^"']+)["']/g
    ];
    for (const pattern of vueNamePatterns) {
      for (const match of source.matchAll(pattern)) {
        const componentName = match[1];
        if (componentName && !isValidSdkComponentName(componentName)) {
          findings.push({
            rule: "sdk-component-name-prefix",
            file: filePath,
            message: `SDK component name "${componentName}" must start with the N prefix followed by PascalCase.`
          });
        }
      }
    }
    return findings;
  }

  // Check .ts/.js re-exports of .vue components
  const vueReExportPattern = /export\s*\{([^}]+)\}\s*from\s*["'][^"']+\.vue["']/g;
  for (const match of source.matchAll(vueReExportPattern)) {
    const specifiers = match[1]
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    for (const spec of specifiers) {
      const asMatch = spec.match(/\bas\s+([A-Za-z_$][A-Za-z0-9_$]*)$/);
      const exportedName = asMatch ? asMatch[1] : spec;
      if (exportedName && !isValidSdkComponentName(exportedName)) {
        findings.push({
          rule: "sdk-component-export-prefix",
          file: filePath,
          message: `Exported SDK component "${exportedName}" must start with the N prefix followed by PascalCase.`
        });
      }
    }
  }

  // Check exported defineComponent(...) declarations
  const defineComponentExportPattern =
    /export\s+const\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*defineComponent\s*\(/g;
  for (const match of source.matchAll(defineComponentExportPattern)) {
    const exportedName = match[1];
    if (exportedName && !isValidSdkComponentName(exportedName)) {
      findings.push({
        rule: "sdk-component-export-prefix",
        file: filePath,
        message: `Exported SDK component "${exportedName}" must start with the N prefix followed by PascalCase.`
      });
    }
  }

  // Check explicit name inside defineComponent({ name: "..." })
  const defineComponentNamePattern =
    /defineComponent\s*\(\s*\{[^}]*\bname\s*:\s*["']([^"']+)["']/g;
  for (const match of source.matchAll(defineComponentNamePattern)) {
    const componentName = match[1];
    if (componentName && !isValidSdkComponentName(componentName)) {
      findings.push({
        rule: "sdk-component-name-prefix",
        file: filePath,
        message: `SDK component name "${componentName}" must start with the N prefix followed by PascalCase.`
      });
    }
  }

  return findings;
}

async function collectFiles(dir: string): Promise<string[]> {
  const results: string[] = [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return results;
  }

  for (const entry of entries) {
    if (SKIPPED_DIRS.has(entry.name)) {
      continue;
    }
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await collectFiles(fullPath)));
    } else if (LINTABLE_EXTENSIONS.has(path.extname(entry.name))) {
      results.push(fullPath);
    }
  }
  return results;
}

export async function lintSdkComponentsInWorkspace(workspaceRoot: string): Promise<LintFinding[]> {
  const packagesDir = path.join(path.resolve(workspaceRoot), "packages");
  let packageEntries;
  try {
    packageEntries = await readdir(packagesDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const findings: LintFinding[] = [];
  for (const entry of packageEntries) {
    if (!entry.isDirectory() || !isSdkUiPackageDir(entry.name)) {
      continue;
    }
    const pkgDir = path.join(packagesDir, entry.name);
    const files = await collectFiles(pkgDir);
    for (const file of files) {
      const source = await readFile(file, "utf-8");
      const relPath = path.relative(workspaceRoot, file);
      findings.push(...lintSdkComponentFile(relPath, source));
    }
  }

  return findings;
}
