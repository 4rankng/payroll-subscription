import path from "node:path";

// Root-level vitest entry: the unit run at the repo root delegates to the
// frontend project so jsdom, setup files, and the `@` alias resolve exactly as
// they do in frontend/vitest.config.ts. Playwright e2e specs (frontend/tests/
// e2e) and the payroll-ops-mcp node:test suite stay out of the vitest unit run:
// e2e runs via `pnpm test:e2e`, ops-mcp via `npm test` (node --test).
//
// Plain-object export on purpose: this file must load without resolving any
// npm package from the repo root (vitest itself is installed under frontend/).
export default {
  root: path.resolve(__dirname, "frontend"),
  test: {
    globals: true,
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.{test,spec}.{js,jsx,ts,tsx}"],
    exclude: ["tests/e2e/**", "**/node_modules/**", "**/dist/**"],
    // Mirrors frontend/vitest.config.ts: sync render tests cross the default 5s
    // wall time when workers contend for cores; assertions are unaffected.
    testTimeout: 15000,
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "frontend/src"),
    },
  },
};
