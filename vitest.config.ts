import { realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { defineConfig } from 'vitest/config'

// Fixture paths must match what the OS returns from realpath. Hosted runners
// may supply an 8.3 alias on Windows or /var instead of /private/var on macOS.
// Set this before workers (and their child tools) create any test directories.
const testTemp = realpathSync.native(tmpdir())
process.env.TMPDIR = process.env.TMP = process.env.TEMP = testTemp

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
