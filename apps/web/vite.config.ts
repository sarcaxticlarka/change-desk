import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // Same-origin in dev too: the browser talks to Vite, Vite forwards /api.
    proxy: { "/api": "http://localhost:4000" },
  },
});
