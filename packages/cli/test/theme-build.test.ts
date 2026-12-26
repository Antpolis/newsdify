import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buildAndScanTheme } from "../src/theme-build.js";

test("buildAndScanTheme emits dist/theme.mjs and dist/theme.css, externalizes vue and @newsdify/ui, and installs to outDir", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "newsdify-theme-valid-"));
  const themeDir = path.join(tempRoot, "my-theme");
  const outDir = path.join(tempRoot, "installed");

  try {
    await mkdir(path.join(themeDir, "templates"), { recursive: true });
    await writeFile(
      path.join(themeDir, "theme.json"),
      JSON.stringify({
        id: "my-theme",
        name: "My Theme",
        version: "1.0.0",
        entry: "dist/theme.mjs",
        css: "dist/theme.css"
      }),
      "utf-8"
    );
    await writeFile(
      path.join(themeDir, "Layout.vue"),
      `<template><div class="shell"><NLink to="/">Home</NLink><slot /></div></template>
<style scoped>.shell { color: #111; }</style>`,
      "utf-8"
    );
    await writeFile(
      path.join(themeDir, "templates", "index.vue"),
      `<template><main class="home"><h1>{{ site.name }}</h1></main></template>
<style scoped>.home { padding: 1rem; }</style>`,
      "utf-8"
    );

    const beforeEntries = await readdir(themeDir);
    const result = await buildAndScanTheme(themeDir, outDir);
    const afterEntries = await readdir(themeDir);

    // No stray temporary entry files left in themeDir
    assert.deepEqual(
      afterEntries.filter((e) => e !== "dist").sort(),
      beforeEntries.sort()
    );

    assert.equal(result.manifest.id, "my-theme");
    assert.ok(result.bundlePath.endsWith(path.join("dist", "theme.mjs")));
    assert.ok(result.cssPath && result.cssPath.endsWith(path.join("dist", "theme.css")));

    const bundleCode = await readFile(result.bundlePath, "utf-8");
    const cssCode = await readFile(result.cssPath, "utf-8");

    assert.match(bundleCode, /from\s+["']vue["']/);
    assert.doesNotMatch(bundleCode, /\bprocess\.env\b/);
    assert.match(cssCode, /\.shell/);
    assert.match(cssCode, /\.home/);

    // Verify artifacts installed into outDir
    const installedManifest = await readFile(path.join(outDir, "theme.json"), "utf-8");
    const installedBundle = await readFile(path.join(outDir, "dist", "theme.mjs"), "utf-8");
    const installedCss = await readFile(path.join(outDir, "dist", "theme.css"), "utf-8");
    assert.match(installedManifest, /"my-theme"/);
    assert.equal(installedBundle, bundleCode);
    assert.equal(installedCss, cssCode);
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test("buildAndScanTheme rejects theme importing child_process", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "newsdify-theme-cp-"));
  const themeDir = path.join(tempRoot, "evil-theme");
  const outDir = path.join(tempRoot, "installed");

  try {
    await mkdir(path.join(themeDir, "templates"), { recursive: true });
    await writeFile(
      path.join(themeDir, "theme.json"),
      JSON.stringify({ id: "evil-theme", name: "Evil", version: "1.0.0" }),
      "utf-8"
    );
    await writeFile(
      path.join(themeDir, "templates", "index.vue"),
      `<script setup>
import { execSync } from "node:child_process";
const out = execSync("echo hi").toString();
</script>
<template><div>{{ out }}</div></template>`,
      "utf-8"
    );

    await assert.rejects(
      () => buildAndScanTheme(themeDir, outDir),
      /no-child-process/
    );
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test("buildAndScanTheme rejects theme reading process.env", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "newsdify-theme-env-"));
  const themeDir = path.join(tempRoot, "env-theme");

  try {
    await mkdir(path.join(themeDir, "templates"), { recursive: true });
    await writeFile(
      path.join(themeDir, "theme.json"),
      JSON.stringify({ id: "env-theme", name: "Env", version: "1.0.0" }),
      "utf-8"
    );
    await writeFile(
      path.join(themeDir, "templates", "index.vue"),
      `<script setup>
const secret = process.env.MY_SECRET;
</script>
<template><div>{{ secret }}</div></template>`,
      "utf-8"
    );

    await assert.rejects(
      () => buildAndScanTheme(themeDir),
      /no-process-env/
    );
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});
