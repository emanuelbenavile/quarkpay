import { defineConfig } from "vite";

/** One JavaScript file for the npm package: Node does not run TypeScript inside node_modules. */
export default defineConfig({
  build: {
    ssr: "index.ts",
    target: "node22",
    rolldownOptions: { output: { entryFileNames: "quarkpay.js" } },
  },
});
