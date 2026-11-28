import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// PORT is the API server port (default 8787); APP_PORT the Vite port (default 5173).
// Override both to run several checkouts side by side.
export default defineConfig({
  plugins: [react()],
  server: {
    port: Number(process.env.APP_PORT ?? 5173),
    strictPort: true,
    proxy: { "/api": `http://localhost:${process.env.PORT ?? 8787}` },
  },
});
