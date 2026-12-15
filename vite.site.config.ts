import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// The project page (site/index.html) and its demo wall (site/demo/), built to
// dist/site for GitHub Pages. The demo runs the real client against the real
// runtime and director in the browser; see site/README.md.

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// App.tsx reads the event stream and the edit API through two hooks. In the
// demo build those two imports, and only from App.tsx, resolve to the demo's
// stand-ins.
const demoHooks: Plugin = {
  name: "marquee-demo-hooks",
  enforce: "pre",
  resolveId(source, importer) {
    if (!importer?.replaceAll("\\", "/").endsWith("src/client/App.tsx")) return null;
    if (source === "./useConfigState.ts") return here("site/demo/useConfigState.ts");
    if (source === "./useEdit.ts") return here("site/demo/useEdit.ts");
    return null;
  },
};

export default defineConfig({
  plugins: [demoHooks, react(), tailwindcss()],
  root: "site",
  base: "./",
  publicDir: false,
  resolve: {
    // The server code the demo bundles imports Node modules only for the real
    // fetches, which the demo replaces.
    alias: [{ find: /^node:.*/, replacement: here("site/demo/stubs/node.ts") }],
  },
  build: {
    outDir: "../dist/site",
    emptyOutDir: true,
    rollupOptions: { input: { page: here("site/index.html"), demo: here("site/demo/index.html") } },
  },
  server: { port: 5174 },
});
