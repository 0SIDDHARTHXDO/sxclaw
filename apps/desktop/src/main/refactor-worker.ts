import { parentPort, workerData } from 'node:worker_threads'
import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, join, relative, sep } from 'node:path'
import type { ProjectRefactorInput } from '@openassist/shared-contracts'
import { assertModulePath, isScript, planProjectChanges, reviewScriptTypes } from './project-refactor'

const ignored = new Set(['node_modules','dist','build','out','target','bin','obj','venv','vendor','coverage','__pycache__'])
function run(root: string, input: ProjectRefactorInput) {
  assertModulePath(input.path)
  if (input.action === 'move') assertModulePath(input.value)
  const base = realpathSync(root)
  const sources = new Map<string, string>()
  const dirs = new Set<string>()
  let budget = 32 * 1024 * 1024
  let entries = 0
  let config: string | undefined
  const walk = (folder: string, depth: number): void => {
    if (depth > 32 || realpathSync(folder) !== folder) throw new Error('Open a smaller project without directory aliases.')
    dirs.add(relative(base,folder).split(sep).join('/'))
    for (const item of readdirSync(folder,{withFileTypes:true})) {
      if (++entries > 100_000) throw new Error('Open a smaller project to analyze its sources.')
      if (item.name.startsWith('.') || ignored.has(item.name)) continue
      const path = join(folder, item.name)
      if (item.isSymbolicLink()) continue
      if (item.isDirectory()) { walk(path,depth + 1); continue }
      const projectConfig = depth === 0 && ['tsconfig.json','jsconfig.json'].includes(item.name)
      if (!item.isFile() || (!isScript(item.name) && !projectConfig)) continue
      const size = statSync(path).size
      budget -= size
      if (budget < 0 || size > 2 * 1024 * 1024 || (!projectConfig && sources.size >= 1024)) {
        throw new Error('Open a smaller project. Limits are 1,024 source files, 2 MiB per file and 32 MiB total.')
      }
      if (realpathSync(path) !== path) throw new Error('A source path changed during discovery. Try again.')
      const bytes = readFileSync(path)
      const text = bytes.toString('utf8')
      if (text.includes('\0') || !bytes.equals(Buffer.from(text))) throw new Error('Expected UTF-8 text in ' + basename(path))
      if (projectConfig) {
        if (config === undefined || item.name === 'tsconfig.json') config = text
      } else sources.set('/' + relative(base, path).split(sep).join('/'), text)
    }
  }
  walk(base,0)
  if (input.action === 'move') {
    const parent = dirname(input.value).split(sep).join('/')
    if (!dirs.has(parent === '.' ? '' : parent)) throw new Error('Choose a destination inside an existing project folder.')
  }
  return planProjectChanges(input, sources, config)
}

try {
  const { root, input } = workerData as { root: string; input: ProjectRefactorInput }
  parentPort?.postMessage({ok:true, changes:workerData.kind === 'types'
    ? reviewScriptTypes(workerData.sources) : run(root,input)})
} catch (error) {
  parentPort?.postMessage({ok:false, error:error instanceof Error ? error.message : 'Project analysis failed.'})
}
