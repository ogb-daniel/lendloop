import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
      "@convex": path.resolve(import.meta.dirname, "./convex"),
    },
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "convex",
          include: ["tests/convex-backend.test.ts"],
          environment: "edge-runtime",
        },
      },
      {
        extends: true,
        test: {
          name: "unit",
          include: ["tests/hmac-and-workflows.test.ts"],
          environment: "node",
        },
      },
    ],
    server: {
      deps: {
        inline: ["convex-test"],
      },
    },
  },
});
