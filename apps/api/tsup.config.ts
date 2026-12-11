import { defineConfig } from "tsup";

// Bundle the API (and the TypeScript-only @app/shared package) into plain JS.
// npm dependencies stay external and are installed normally.
export default defineConfig({
  entry: { server: "src/server.ts", vercel: "src/vercel.ts", migrate: "src/db/migrate.ts" },
  format: ["esm"],
  target: "node20",
  platform: "node",
  outDir: "dist",
  clean: true,
  sourcemap: true,
  noExternal: ["@app/shared"],
});
