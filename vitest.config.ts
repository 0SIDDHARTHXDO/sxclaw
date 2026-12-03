import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['packages/**/*.test.ts', 'apps/**/*.test.ts', 'services/**/*.test.ts', 'auth-site/**/*.test.mjs'],
    // Bounded timeouts so a hung test fails loudly instead of blocking the
    // whole suite forever (this actually happened — see memory.txt §19).
    testTimeout: 30_000,
    hookTimeout: 30_000,
    teardownTimeout: 10_000
  }
})
