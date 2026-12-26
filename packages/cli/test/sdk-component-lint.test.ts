import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  isValidSdkComponentName,
  lintSdkComponentFile,
  lintSdkComponentsInWorkspace
} from "../src/sdk-component-lint.js";

test("isValidSdkComponentName enforces N prefix followed by PascalCase", () => {
  assert.equal(isValidSdkComponentName("NLink"), true);
  assert.equal(isValidSdkComponentName("NImage"), true);
  assert.equal(isValidSdkComponentName("NRichContent"), true);
  assert.equal(isValidSdkComponentName("NNavBar2"), true);

  assert.equal(isValidSdkComponentName("Link"), false);
  assert.equal(isValidSdkComponentName("nLink"), false);
  assert.equal(isValidSdkComponentName("NavBar"), false);
  assert.equal(isValidSdkComponentName("N"), false);
  assert.equal(isValidSdkComponentName("N_Link"), false);
});

test("lintSdkComponentFile allows valid .vue component and valid name option", () => {
  const findings = lintSdkComponentFile(
    "packages/ui/src/components/NLink.vue",
    `<script setup lang="ts">
defineOptions({ name: "NLink" });
</script>
<template><a href="#"><slot /></a></template>`
  );
  assert.equal(findings.length, 0);
});

test("lintSdkComponentFile flags .vue filename and component name without N prefix", () => {
  const findings = lintSdkComponentFile(
    "packages/ui/src/components/NavBar.vue",
    `<script setup lang="ts">
defineOptions({ name: "NavBar" });
</script>
<template><nav /></template>`
  );
  const rules = findings.map((f) => f.rule);
  assert.ok(rules.includes("sdk-component-filename-prefix"));
  assert.ok(rules.includes("sdk-component-name-prefix"));
});

test("lintSdkComponentFile checks .vue re-exports and defineComponent exports in .ts files", () => {
  const validFindings = lintSdkComponentFile(
    "packages/ui/src/index.ts",
    `export { default as NLink } from "./components/NLink.vue";
export { default as NImage } from "./components/NImage.vue";
export const NPagination = defineComponent({ name: "NPagination", setup() { return () => null; } });
export function definePlugin(def: unknown) { return def; }`
  );
  assert.equal(validFindings.length, 0);

  const invalidFindings = lintSdkComponentFile(
    "packages/ui/src/index.ts",
    `export { default as Link } from "./components/NLink.vue";
export const Pagination = defineComponent({ name: "Pagination", setup() { return () => null; } });
export const NCard = defineComponent({ name: "Card", setup() { return () => null; } });`
  );
  const rules = invalidFindings.map((f) => f.rule);
  assert.equal(invalidFindings.length, 4);
  assert.ok(rules.includes("sdk-component-export-prefix"));
  assert.ok(rules.includes("sdk-component-name-prefix"));
});

test("lintSdkComponentsInWorkspace scans sdk, ui, and theme-* packages and skips dist/node_modules", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "newsdify-lint-"));
  try {
    await mkdir(path.join(tmpDir, "packages/sdk/src"), { recursive: true });
    await mkdir(path.join(tmpDir, "packages/ui/src/components"), { recursive: true });
    await mkdir(path.join(tmpDir, "packages/ui/dist"), { recursive: true });
    await mkdir(path.join(tmpDir, "packages/core/src"), { recursive: true });

    await writeFile(
      path.join(tmpDir, "packages/sdk/src/index.ts"),
      `export function definePlugin(d: unknown) { return d; }\n`
    );
    await writeFile(
      path.join(tmpDir, "packages/ui/src/components/NLink.vue"),
      `<template><a /></template>\n`
    );
    await writeFile(
      path.join(tmpDir, "packages/ui/src/components/BadCard.vue"),
      `<template><div /></template>\n`
    );
    await writeFile(
      path.join(tmpDir, "packages/ui/src/index.ts"),
      `export { default as BadCard } from "./components/BadCard.vue";\n`
    );
    // Should be ignored (dist and non-sdk package)
    await writeFile(
      path.join(tmpDir, "packages/ui/dist/Ignored.vue"),
      `<template><div /></template>\n`
    );
    await writeFile(
      path.join(tmpDir, "packages/core/src/Internal.vue"),
      `<template><div /></template>\n`
    );

    const findings = await lintSdkComponentsInWorkspace(tmpDir);
    assert.equal(findings.length, 2);
    assert.ok(findings.some((f) => f.rule === "sdk-component-filename-prefix" && f.file.endsWith("BadCard.vue")));
    assert.ok(findings.some((f) => f.rule === "sdk-component-export-prefix" && f.file.endsWith("index.ts")));
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});
