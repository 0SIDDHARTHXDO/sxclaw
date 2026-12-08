import { afterEach, beforeEach, expect, it } from 'vitest'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { runFileJob } from './operator-file-job'

let root: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'sxclaw-batch-'))
  await Promise.all(['src', 'dst'].map((n) => mkdir(join(root, n))))
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})
function setup(mode: 'index' | 'copy') {
  return {
    source: join(root, 'src'),
    destination: join(root, 'dst'),
    stateDirectory: join(root, 'private'),
    mode,
    signal: new AbortController().signal,
    check: () => {},
    progress: () => {}
  }
}
it('resumes an interrupted copy, verifies existing bytes and preserves conflicts', async () => {
  const options = setup('copy')
  await Promise.all(
    Array.from({ length: 37 }, (_, i) => writeFile(join(options.source, i + '.txt'), 'document ' + i))
  )
  await writeFile(join(options.source, '.env'), 'excluded')
  const stop = new AbortController()
  await expect(
    runFileJob({ ...options, signal: stop.signal, progress: () => stop.abort() })
  ).rejects.toThrow()
  const result = await runFileJob(options)
  expect(result).toMatchObject({ done: 37, reused: 25, excluded: 1, failures: 0 })
  const output = join(options.destination, (await readdir(options.destination))[0]!)
  await writeFile(join(output, '5.txt'), 'conflict!!')
  const retry = await runFileJob(options)
  expect(retry.failures).toBe(1)
  expect(await readFile(join(output, '5.txt'), 'utf8')).toBe('conflict!!')
  expect(await readdir(output)).not.toContain('.env')
})
it('reindexes changed documents and rejects recursive destinations', async () => {
  const options = setup('index')
  const path = join(options.source, 'document')
  await writeFile(path, 'initial')
  await runFileJob(options)
  expect((await runFileJob(options)).reused).toBe(1)
  await writeFile(path, 'a different document')
  const changed = await runFileJob(options)
  expect(changed.reused).toBe(0)
  expect(JSON.parse(await readFile(changed.report, 'utf8')).files.document.sha256).toMatch(/^[a-f0-9]{64}$/)
  await expect(runFileJob({ ...options, destination: options.source })).rejects.toThrow('outside')
})
