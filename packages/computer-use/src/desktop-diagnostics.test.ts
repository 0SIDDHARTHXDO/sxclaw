import { expect, it, vi } from 'vitest'
import { desktopDiagnostics } from './desktop-diagnostics'

it('accepts only known diagnostic topics and stops before executing a cancelled probe', async () => {
  const run = vi.fn()
  await expect(desktopDiagnostics('unknown', run, new AbortController().signal)).rejects.toThrow('Choose')
  await expect(desktopDiagnostics('power', run, AbortSignal.abort())).rejects.toThrow()
  expect(run).not.toHaveBeenCalled()
})

it.skipIf(process.platform !== 'win32').each(['power', 'network', 'unresponsive'])(
  'checks the structure of Windows %s output, including an empty result', async topic => {
    const run = vi.fn().mockResolvedValueOnce({ code: 0, stdout: '[]' }).mockResolvedValueOnce({ code: 0, stdout: '{}' })
    const signal = new AbortController().signal
    expect(JSON.parse(await desktopDiagnostics(topic, run, signal))).toEqual({ topic, count: 0, rows: [] })
    expect(run.mock.calls[0]?.[1]).toContain('-NonInteractive')
    await expect(desktopDiagnostics(topic, run, signal)).rejects.toThrow('incomplete')
  })
