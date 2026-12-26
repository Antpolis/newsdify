import { builtinModules } from "node:module";
import { defineConfig } from "vite";
import pkg from "./package.json" with { type: "json" };

const dependencyNames = Object.keys(pkg.dependencies ?? {});
const external = [
  ...builtinModules,
  ...builtinModules.map((m) => `node:${m}`),
  ...dependencyNames,
  ...dependencyNames.map((dep) => new RegExp(`^${dep.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:/|$)`)),
  "vue",
  /^vue\//,
  /^@vue\//,
  "path-to-regexp",
  "@newsdify/ui",
  /^@newsdify\/ui\//
];

export default defineConfig({
  build: {
    lib: {
      entry: "src/index.ts",
      formats: ["es"],
      fileName: () => "index.js"
    },
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: true,
    target: "node22",
    rolldownOptions: {
      external
    }
  }
});
