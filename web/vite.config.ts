import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const worker = "http://localhost:8787";

export default defineConfig({
  root: import.meta.dirname,
  plugins: [react()],
  server: { proxy: { "/provider": worker, "/channels": worker, "/quotes": worker, "/answers": worker, "/payments": worker, "/sessions": worker, "/projects": worker, "/services": worker } },
  build: { target: "es2023" },
});
