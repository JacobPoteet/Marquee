import { defineConfig } from "vite";

// `npm run bundle`: the server and the desktop app, each as one file with its
// dependencies inside, so a release ships dist/ and no node_modules.
//   dist/server/main.mjs   the engine; `node dist/server/main.mjs` runs it too
//   dist/desktop/main.mjs  the Electron main process
// Both sit two folders below the root, as their sources do, so the code finds
// package.json, dist/client and config.example/ the same way from either.
export default defineConfig({
  build: {
    ssr: true,
    outDir: "dist",
    emptyOutDir: false,
    target: "node24",
    minify: false,
    sourcemap: true,
    rollupOptions: {
      input: { server: "src/server/main.ts", desktop: "src/desktop/main.ts" },
      external: ["electron"],
      output: { format: "es", entryFileNames: "[name]/main.mjs", chunkFileNames: "shared/[name]-[hash].mjs" },
    },
  },
  ssr: { noExternal: true, target: "node" },
});
