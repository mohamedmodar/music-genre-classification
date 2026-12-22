/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";

// In http mode the dev server proxies /api to the Node backend, so the browser
// stays same-origin and the refresh-token cookie works without CORS changes.
export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: {
    port: 5173,
    proxy: {
      "/api": { target: loadEnv(mode, process.cwd(), "").VITE_DEV_API_TARGET || "http://localhost:4000", changeOrigin: true },
    },
  },
  test: { environment: "node" },
}));
