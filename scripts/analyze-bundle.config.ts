/**
 * Temporary analysis config (Milestone 33) — not part of the app.
 *
 * Reuses the real `electron.vite.config.ts` and adds ONE plugin that records, for
 * every emitted renderer chunk, the rendered byte size of each module Rollup put in
 * it. That is the same data a bundle-visualizer plugin would collect, obtained from
 * Rollup's own `generateBundle` hook so no dependency is added.
 *
 * Run:
 *   npx electron-vite build -c scripts/analyze-bundle.config.ts --sourcemap
 *   node scripts/profile-entry.mjs      (needs that sourcemapped build in out/)
 * Neither tool adds a dependency: the sizes come from Rollup's generateBundle hook and
 * the timings from the renderer's own CDP profiler, mapped through the emitted map.
 */

import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, type UserConfig } from 'electron-vite'
import base from '../electron.vite.config'

interface ModuleInfo {
  readonly id: string
  readonly renderedLength: number
  readonly originalLength: number | null
}

const moduleRecorder = () => ({
  name: 'sxclaw-module-recorder',
  generateBundle(_options: unknown, bundle: Record<string, unknown>) {
    const chunks: Record<string, { file: string; bytes: number; modules: ModuleInfo[] }> = {}
    for (const [fileName, output] of Object.entries(bundle)) {
      const chunk = output as {
        readonly type?: string
        readonly code?: string
        readonly modules?: Record<string, { readonly renderedLength?: number; readonly originalLength?: number | null }>
      }
      if (chunk.type !== 'chunk' || chunk.modules === undefined) continue
      const modules = Object.entries(chunk.modules)
        .map(([id, info]) => ({
          id,
          renderedLength: info.renderedLength ?? 0,
          originalLength: info.originalLength ?? null
        }))
        .filter((module) => module.renderedLength > 0)
        .sort((left, right) => right.renderedLength - left.renderedLength)
      chunks[fileName] = { file: fileName, bytes: chunk.code?.length ?? 0, modules }
    }
    writeFileSync(resolve('.utim_tmp/bundle-modules.json'), `${JSON.stringify(chunks, null, 2)}\n`, 'utf8')
  }
})

const config = base as UserConfig
const renderer = config.renderer ?? {}
const plugins = renderer.plugins ?? []
const analysis: UserConfig = {
  ...config,
  renderer: {
    ...renderer,
    plugins: [...plugins, moduleRecorder()]
  }
}

export default defineConfig(analysis)
