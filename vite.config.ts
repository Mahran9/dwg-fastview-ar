import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { cloudflare } from "@cloudflare/vite-plugin";
export default defineConfig({
  plugins: [{
    name: "web-llm-stub",
    resolveId(id) { return id === "@mlc-ai/web-llm" ? id : null; },
    load(id) { return id === "@mlc-ai/web-llm" ? fs.readFileSync(path.resolve("src/claude_merged/utils/webLlmStub.ts"), "utf8") : null; },
  }, tailwindcss(), react(), cloudflare()],
  build: { chunkSizeWarningLimit: 2000 },
});