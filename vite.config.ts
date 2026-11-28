import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { execSync } from "node:child_process";

const COMMIT = (() => { try { return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { return "unknown"; } })();

// PORT is the API server port (default 8787); APP_PORT the Vite port (default 5173).
// Override both to run several checkouts side by side.
export default defineConfig({
  plugins: [react()],
  define: { __APP_COMMIT__: JSON.stringify(COMMIT) },
  server: {
    port: Number(process.env.APP_PORT ?? 5173),
    strictPort: true,
    proxy: { "/api": { target: `http://localhost:${process.env.PORT ?? 8787}`, ws: true } },
  },
});
