import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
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
    if(process.platform==='win32' && process.arch==='x64'){
      const folder=resolve('apps/desktop/src/main/mixed-debug/StackReader')
      execFileSync('dotnet',['publish','StackReader.csproj','-c','Release','-p:RestoreLockedMode=true','--nologo'],
        {cwd:folder,windowsHide:true,timeout:180000})
      const output=resolve(folder,'bin/Release/net10.0/publish')
      const assets:Record<string,string>={}
      for(const entry of readdirSync(output)){
        if(/^(?:Microsoft\.[A-Za-z.]+\.dll|Mono\.Cecil\.dll|StackReader\.(?:dll|runtimeconfig\.json|deps\.json))$/u.test(entry))
          assets[entry]=readFileSync(resolve(output,entry)).toString('base64')
      }
      this.emitFile({type:'asset',fileName:'mixed-debug/reader.json',source:JSON.stringify(assets)})
    }
    this.emitFile({type:'asset',fileName:'hosted-agent.yml',source:readFileSync(resolve('apps/desktop/src/main/hosted-agent.yml'),'utf8')})
    for(const file of ['MixedAdapter.cs','StartupHook.cs','SourceMap.cs','Toolbox.cs','FormDesigner.cs','SXCLAW.UI.cs']){
      this.emitFile({type:'asset',fileName:'mixed-debug/'+file,source:readFileSync(resolve('apps/desktop/src/main/mixed-debug',file),'utf8')})
    }
    this.emitFile({ type: 'asset', fileName: 'jvm-debug/SxclawJvmDebug.java', source: readFileSync(resolve('apps/desktop/src/main/jvm-debug/SxclawJvmDebug.java'), 'utf8') })
  }
})

// Keep the standalone compiler byte-for-byte intact. Electron's injected
// CommonJS shim can otherwise split string literals in this generated module.
const compilerId = 'monaco-editor/languages/features/typescript/lib/typescriptServices'
const compilerAsset = 'refactor-typescript.mjs'
const libraryId = 'monaco-editor/languages/features/typescript/lib/lib'
const libraryAsset = 'refactor-libs.mjs'
const refactorCompiler = (): Plugin => ({
  name: 'sxclaw-refactor-compiler',
  buildStart() {
    this.emitFile({ type: 'asset', fileName: libraryAsset, source: readFileSync(
      resolve('node_modules/monaco-editor/esm/vs/languages/features/typescript/lib/lib.js')
    ) })
    this.emitFile({ type: 'asset', fileName: compilerAsset, source: readFileSync(
      resolve('node_modules/monaco-editor/esm/vs/languages/features/typescript/lib/typescriptServices.js')
    ) })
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
      refactorCompiler(),
      externalizeDepsPlugin({
        exclude: [
          '@babel/parser',
          '@jitl/quickjs-singlefile-cjs-release-sync',
          'quickjs-emscripten-core',
          'ignore',
          'monaco-editor',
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
          '@openassist/mcp',
          '@openassist/tools'
        ]
      })
    ],
    build: {
      rollupOptions: {
        external: ['better-sqlite3', 'node-pty', compilerId, libraryId],
        output: { paths: { [compilerId]: './' + compilerAsset, [libraryId]: './' + libraryAsset } },
        input: {
          index: resolve('apps/desktop/src/main/index.ts'),
          'refactor-worker': resolve('apps/desktop/src/main/refactor-worker.ts'),
          'code-example-worker': resolve('apps/desktop/src/main/code-example-worker.ts'),
          'solution-worker': resolve('apps/desktop/src/main/solution-worker.ts'),
          'code-project-worker': resolve('apps/desktop/src/main/code-project-worker.ts'),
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
        input: {
          index: resolve('apps/desktop/src/preload/index.ts'),
          'extension-storage': resolve('apps/desktop/src/preload/extension-storage.ts')
        },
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
    plugins: [
      {
        name: 'sxclaw-monaco-sanitizer',
        enforce: 'pre',
        resolveId(source, importer) {
          // Monaco also vendors a copy. A package override alone leaves it in the bundle.
          if (source === './dompurify/dompurify.js' &&
              importer?.replaceAll('\\', '/').endsWith('/monaco-editor/esm/vs/base/browser/domSanitize.js')) {
            return resolve('node_modules/dompurify/dist/purify.es.mjs')
          }
        }
      },
      react(), tailwindcss(), wasmBase64()
    ],
    build: {
      rollupOptions: {
        input: resolve('apps/renderer/index.html')
      }
    }
  }
})
