import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// The client builds to dist/client, which the server serves in production.
// In dev, Vite serves the client on 5173 and forwards /api to the server on
// MARQUEE_API_PORT, which tools/dev.ts sets (3000 unless another checkout
// holds it). A taken 5173 stops Vite rather than moving it, so a preview of
// :5173 never shows another checkout's wall.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  root: "src/client",
  publicDir: "public",
  build: { outDir: "../../dist/client", emptyOutDir: true },
  server: {
    port: 5173,
    strictPort: true,
    host: true,
    proxy: { "/api": `http://localhost:${process.env.MARQUEE_API_PORT ?? 3000}` },
  },
});
