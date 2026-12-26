import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import path from "node:path";

export default defineConfig({
  plugins: [vue()],
  build: {
    lib: {
      entry: {
        index: path.resolve(import.meta.dirname, "src/index.ts"),
        "ui/index": path.resolve(import.meta.dirname, "src/ui/index.ts")
      },
      formats: ["es"],
      fileName: (_format, entryName) => `${entryName}.js`
    },
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: true,
    target: "node22",
    rollupOptions: {
      external: ["vue", /^vue\//, /^@vue\//]
    }
  }
});
