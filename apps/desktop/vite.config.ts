import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The Data studio inlines d3's single-file build into its sealed frame; d3's exports map hides it,
// so point at the file through this app's own node_modules (d3 is a direct dependency).
const d3Bundle = fileURLToPath(new URL("./node_modules/d3/dist/d3.min.js", import.meta.url));

export default defineConfig({
  plugins: [react()],
  base: "./",
  define: {
    "process.env.IS_PREACT": JSON.stringify("false"),
  },
  resolve: {
    alias: [{ find: /^d3-bundle(?=\?|$)/, replacement: d3Bundle }],
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
});
