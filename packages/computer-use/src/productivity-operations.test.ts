import { expect, it } from 'vitest'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ResearchSources } from './research-sources'
import { surveyWorkspace } from './workspace-survey'
import { desktopDiagnostics } from './desktop-diagnostics'
import { defaultExecVector } from './adapters-real'

const signal = new AbortController().signal

it('collects distinct source snapshots and retrieves late text by stable ID', () => {
  const sources = new ResearchSources()
  const article = 'A'.repeat(3200) + 'second section'
  expect(sources.capture('Manual', article)).toBe(1)
  expect(sources.capture('Manual', article)).toBe(1)
  expect(sources.capture('Manual', 'Updated article')).toBe(2)
  expect(sources.review(1)).toContain('Next offset 3200')
  expect(sources.review(1, 3200)).toContain('second section')
  expect(sources.review()).toContain('[2] Manual')
  expect(sources.report()).toContain('[2] Manual\nUpdated article')
  expect(sources.report()).toContain('[Excerpt]')
  expect(() => sources.review(3)).toThrow('Unknown source')
  expect(() => sources.review(1, -1)).toThrow('Offset')
  expect(new ResearchSources().review()).toContain('No sources')
})

it('surveys 1200 project files and distinguishes same-size files by their contents', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-survey-'))
  try {
    for (let d = 0; d < 12; d++) {
      const folder = join(root, 'group' + d)
      await mkdir(folder)
      await Promise.all(Array.from({ length: 100 }, (_, i) => writeFile(join(folder, i + '.txt'), d + '-' + i)))
    }
    await writeFile(join(root, 'copy.txt'), '0-0')
    await writeFile(join(root, '.env'), 'fixture')
    const report = await surveyWorkspace(root, true, signal)
    expect(report.files).toBe(1201)
    expect(report.duplicateGroups).toBe(1)
    expect(report.duplicateExamples?.[0]).toContain('copy.txt')
    expect(report.unhashedCandidates).toBe(0)
    expect(report.skippedEntries).toBe(1)
    expect(report.entryLimitReached).toBe(false)
    await expect(surveyWorkspace(root, false, AbortSignal.abort())).rejects.toThrow()
    await expect(surveyWorkspace(root, false, signal, () => true)).rejects.toThrow('paused')
  } finally { await rm(root, { recursive: true, force: true }) }
}, 30000)

it('reports real system resources and rejects unknown probe names', async () => {
  expect(JSON.parse(await desktopDiagnostics('resources', defaultExecVector, signal)).totalMemoryBytes).toBeGreaterThan(0)
  await expect(desktopDiagnostics('anything else', defaultExecVector, signal)).rejects.toThrow('Choose')
})
it.runIf(process.platform === 'win32').each(['display', 'storage', 'drivers', 'services', 'crashes'])('runs the Windows %s diagnostic', async topic => {
  const result = JSON.parse(await desktopDiagnostics(topic, defaultExecVector, signal))
  expect(result.topic).toBe(topic)
  expect(result.count).toBe(result.rows.length)
}, 30000)
