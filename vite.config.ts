import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const appVersion = (JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string }).version;

const bffPort = Number(process.env.PORT || 9135);

export default defineConfig({
  plugins: [react()],
  // the app's own version, shown in the account menu before the update check has answered
  define: { __APP_VERSION__: JSON.stringify(appVersion) },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/react/") || id.includes("node_modules/react-dom/") || id.includes("node_modules/scheduler/")) {
            return "react-vendor";
          }
          if (id.includes("node_modules/lucide-react/")) {
            return "icons";
          }
          return undefined;
        },
      },
    },
  },
  server: {
    host: "127.0.0.1",
    port: 5178,
    proxy: {
      "/api/ws": {
        target: `ws://127.0.0.1:${bffPort}`,
        ws: true,
        changeOrigin: false,
      },
      "/api": {
        target: `http://127.0.0.1:${bffPort}`,
        changeOrigin: false,
      },
      "/auth": {
        target: `http://127.0.0.1:${bffPort}`,
        changeOrigin: false,
      },
    },
  },
  test: {
    environment: "jsdom",
    // The server code needs no browser; without one its tests start much faster.
    environmentMatchGlobs: [["server/**", "node"]],
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}", "server/**/*.test.ts", "shared/**/*.test.ts"],
  },
});
