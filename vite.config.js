import { defineConfig } from "vite";

export default defineConfig({
  // NYX serializes selected runtime functions with Function.prototype.toString()
  // into standalone HTML games. Keep their identifiers stable so generated
  // source does not reference Rollup/esbuild-only minified aliases.
  esbuild: {
    minifyIdentifiers: false
  }
});
