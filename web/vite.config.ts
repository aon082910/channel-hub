import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: "../server/public",
    emptyOutDir: true,
  },
  server: {
    proxy: {
      "/api": "http://localhost:8085",
      "/stream": "http://localhost:8085",
      "/epg.xml": "http://localhost:8085",
      "/playlist.m3u": "http://localhost:8085",
    },
  },
});
