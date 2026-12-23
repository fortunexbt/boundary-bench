import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    root: ".",
    // Most of the wait is starting the server as a real child process.
    testTimeout: 60_000,
  },
});
