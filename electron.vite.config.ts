import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import type { Plugin } from 'vite'
import { motionMedia } from './apps/renderer/build/motion-media'

/**
 * `import wasm from '…/onig.wasm?base64'` — the TextMate engine's WASM is inlined as a
 * base64 string inside a lazy chunk. The production renderer runs from `file://`, where
 * `fetch()` of an asset URL is refused, so an emitted `.wasm` file could never be read.
 * Inlining keeps the milestone offline-correct and adds nothing to the entry chunk
 * (only the module that dynamically imports it carries the payload).
 */
const wasmBase64 = (): Plugin => ({
  name: 'sxclaw-wasm-base64',
  enforce: 'pre',
  load(id) {
    if (!id.endsWith('.wasm?base64')) return null
    const file = id.slice(0, -'?base64'.length)
    return `export default ${JSON.stringify(readFileSync(file).toString('base64'))}`
  }
})

const jvmDebugSource = (): Plugin => ({
  name: 'sxclaw-jvm-debug-source',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'jvm-debug/SxclawJvmDebug.java', source: readFileSync(resolve('apps/desktop/src/main/jvm-debug/SxclawJvmDebug.java'), 'utf8') })
  }
})

export default defineConfig({
  main: {
    resolve: {
      alias: {
        '@openassist/computer-use': resolve('packages/computer-use/src/index.ts')
      }
    },
    plugins: [
      jvmDebugSource(),
      externalizeDepsPlugin({
        exclude: [
          '@openassist/agent-runtime',
          '@openassist/browser',
          '@openassist/computer-use',
          '@openassist/database',
          '@openassist/environment',
          '@openassist/gateway',
          '@openassist/memory',
          '@openassist/providers',
          '@openassist/secure-storage',
          '@openassist/sentinel',
          '@openassist/shared-contracts',
          '@openassist/skills',
          '@openassist/tools'
        ]
      })
    ],
    build: {
      rollupOptions: {
        external: ['better-sqlite3', 'node-pty'],
        input: {
          index: resolve('apps/desktop/src/main/index.ts'),
          'gateway-utility': resolve('apps/desktop/src/main/gateway-utility.ts'),
          'extension-host': resolve('apps/desktop/src/main/extension-host-entry.ts')
        }
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin({ exclude: ['@openassist/shared-contracts', 'zod'] })],
    build: {
      rollupOptions: {
        input: resolve('apps/desktop/src/preload/index.ts'),
        output: {
          format: 'cjs',
          entryFileNames: '[name].cjs'
        }
      }
    }
  },
  renderer: {
    root: resolve('apps/renderer'),
    css: { postcss: { plugins: [motionMedia()] } },
    server: {
      watch: {
        // Packaging replaces large binary trees while development may still be running.
        ignored: ['**/release/**', '**/.local/**', '**/test-results/**', '**/docs/implementation/session-quality/**']
      }
    },
    resolve: {
      alias: {
        '@renderer': resolve('apps/renderer/src')
      }
    },
    plugins: [react(), tailwindcss(), wasmBase64()],
    build: {
      rollupOptions: {
        input: resolve('apps/renderer/index.html')
      }
    }
  }
})
