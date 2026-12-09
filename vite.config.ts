import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  root: "client",
  plugins: [react(), tailwindcss()],
  server: { host: true, port: 5173, proxy: { "/api": "http://localhost:3001" } },
  build: { outDir: "../dist", emptyOutDir: true },
});
