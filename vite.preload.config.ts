import { defineConfig } from "vite";

// The wall window's preload (src/desktop/preload.ts). A sandboxed preload
// cannot be an ES module, so it builds apart from vite.desktop.config.ts, as
// one CommonJS file beside the main process.
export default defineConfig({
  build: {
    ssr: true,
    outDir: "dist/desktop",
    emptyOutDir: false,
    target: "node24",
    minify: false,
    sourcemap: true,
    rollupOptions: {
      input: "src/desktop/preload.ts",
      external: ["electron"],
      output: { format: "cjs", entryFileNames: "preload.cjs" },
    },
  },
  ssr: { noExternal: true, target: "node" },
});
