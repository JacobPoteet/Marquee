import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// The client builds to dist/client, which the server serves in production.
// In dev, Vite serves the client on 5173 and forwards /api to the server on 3000.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  root: "src/client",
  publicDir: "public",
  build: { outDir: "../../dist/client", emptyOutDir: true },
  server: {
    port: 5173,
    host: true,
    proxy: { "/api": "http://localhost:3000" },
  },
});
