import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createThemeDevLoader } from "../src/theme-dev.js";

test("createThemeDevLoader compiles theme SFCs and theme.ts on demand without building", async () => {
  const themeDir = await mkdtemp(path.join(os.tmpdir(), "newsdify-theme-dev-"));

  try {
    await writeFile(
      path.join(themeDir, "Layout.vue"),
      `<template><div class="shell"><slot /></div></template>`,
      "utf-8"
    );
    await writeFile(
      path.join(themeDir, "index.vue"),
      `<template><h1>Hello Dev</h1></template>`,
      "utf-8"
    );
    await writeFile(
      path.join(themeDir, "theme.ts"),
      `export default { id: "dev", setup() {} };`,
      "utf-8"
    );

    const loader = await createThemeDevLoader(themeDir);
    try {
      const theme = await loader.loadTheme();
      assert.ok(theme.layout, "expected Layout.vue to be loaded");
      assert.ok(theme.templates.index, "expected index.vue to be loaded");
      assert.equal(typeof theme.setup, "function", "expected theme.ts setup()");
    } finally {
      await loader.close();
    }
  } finally {
    await rm(themeDir, { recursive: true, force: true });
  }
});
