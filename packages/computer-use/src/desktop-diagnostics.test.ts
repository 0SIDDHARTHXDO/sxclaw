import { expect, it, vi } from 'vitest'
import { platform } from 'node:os'
import type { ExecVector } from './adapters-real'
import { compareDiagnostics, desktopDiagnostics, healthReceipt } from './desktop-diagnostics'

vi.mock('node:os', async importOriginal => ({
  ...await importOriginal<typeof import('node:os')>(),
  platform: vi.fn(() => 'win32')
}))

it('accepts only known diagnostic topics and stops before executing a cancelled probe', async () => {
  const run = vi.fn()
  await expect(desktopDiagnostics('unknown', run, new AbortController().signal)).rejects.toThrow('Choose')
  await expect(desktopDiagnostics('power', run, AbortSignal.abort())).rejects.toThrow()
  expect(run).not.toHaveBeenCalled()
})

it.each(['power', 'network', 'unresponsive'])(
  'checks the structure of Windows %s output, including an empty result', async topic => {
    const run = vi.fn().mockResolvedValueOnce({ code: 0, stdout: '[]' }).mockResolvedValueOnce({ code: 0, stdout: '{}' })
    const signal = new AbortController().signal
    expect(JSON.parse(await desktopDiagnostics(topic, run, signal))).toEqual({ topic, count: 0, rows: [] })
    expect(run.mock.calls[0]?.[1]).toContain('-NonInteractive')
    await expect(desktopDiagnostics(topic, run, signal)).rejects.toThrow('incomplete')
  })

it('summarizes only fixed probes, marks failures and never forwards raw data or errors in a health check', async () => {
  const signal = new AbortController().signal
  const exec = vi.fn<ExecVector>(async (_, args) => {
    const query = args.at(-1)!
    if (query.includes('Get-WinEvent')) throw Error('private event log detail')
    if (query.includes('Win32_Service')) return { code: 1, stdout: '', stderr: 'private error' }
    if (query.includes('Win32_Battery')) return { code: 0, stdout: 'private malformed response', stderr: '' }
    const rows = query.includes('Win32_LogicalDisk') ? [{ Size: 1000, FreeSpace: 45, Label: 'private drive' }]
      : query.includes('Get-NetAdapter') ? [{ Status: 'Disconnected', SSID: 'private name' }]
        : query.includes('Get-Process') ? [{ ProcessName: 'private app', Responding: false }]
          : []
    return { code: 0, stdout: JSON.stringify(rows), stderr: '' }
  })
  const raw = await desktopDiagnostics('health', exec, signal)
  const receipt = healthReceipt(raw)
  expect(receipt).toContain('5/8 Windows checks available')
  expect(receipt).toContain('4.5% free')
  expect(receipt).toContain('Unavailable · power, services, crashes')
  expect(receipt).not.toContain('private')
  const result = JSON.parse(raw)
  expect(raw).not.toContain('private')
  expect(result).toMatchObject({
    topic: 'health',
    resources: { totalMemoryBytes: expect.any(Number), freeMemoryBytes: expect.any(Number) },
    checks: { storage: { lowestFreePercent: 4.5 }, network: { up: 0 }, unresponsive: { count: 1 }, drivers: { count: 0 } },
    findings: { storage: expect.stringContaining('10%'), network: expect.stringContaining('adapter'), unresponsive: expect.stringContaining('Repeat') },
    unavailable: ['power', 'services', 'crashes']
  })
  expect(result.checks).not.toHaveProperty('crashes')
  expect(exec).toHaveBeenCalledTimes(8)
  for (const [file, args, options] of exec.mock.calls) {
    expect(file).toMatch(/powershell\.exe$/i)
    expect(args.slice(0, 3)).toEqual(['-NoProfile', '-NonInteractive', '-Command'])
    expect(args[3]).not.toMatch(/\b(?:set|remove|start|stop|invoke)-/i)
    expect(options).toMatchObject({ timeoutMs: 6000, signal })
  }
})

it('stops scheduling probes on cancellation and never reports a cancelled probe as merely unavailable', async () => {
  const controller = new AbortController()
  const exec = vi.fn<ExecVector>(async () => {
    controller.abort(Error('Operator stopped'))
    throw Error('private error')
  })
  await expect(desktopDiagnostics('health', exec, controller.signal)).rejects.toThrow('Operator stopped')
  expect(exec).toHaveBeenCalledTimes(1)
})

it('retains local resource metrics on other platforms without spawning PowerShell', async () => {
  vi.mocked(platform).mockReturnValueOnce('linux')
  const exec = vi.fn()
  const signal = new AbortController().signal
  const result = JSON.parse(await desktopDiagnostics('health', exec, signal))
  expect(result.resources.platform).toBe('linux')
  expect(result.checks).toEqual({})
  expect(result.unavailable).toContain('storage')
  expect(exec).not.toHaveBeenCalled()
})

it('separates comparable changes from lost coverage and rejects cross-topic comparisons', () => {
  const prior = JSON.stringify({
    topic: 'health', resources: { freeMemoryBytes: 600, cpuBusyPercent: 10 },
    checks: { storage: { lowestFreePercent: 4 }, network: { up: 1 }, drivers: { count: 2 } }
  })
  const current = JSON.stringify({
    topic: 'health', resources: { freeMemoryBytes: 500, cpuBusyPercent: 20 },
    checks: { storage: { lowestFreePercent: 24 }, network: { up: 1 }, services: { count: 0 } }
  })
  const comparison = JSON.parse(compareDiagnostics(current, prior))
  expect(comparison.freeMemoryChangeBytes).toBe(-100)
  expect(comparison.previousMetrics).toEqual({ storage: { lowestFreePercent: 4 } })
  expect(comparison.notComparable).toEqual(expect.arrayContaining(['drivers', 'services']))
  expect(comparison.notComparable).not.toContain('storage')
  expect(() => compareDiagnostics(current, '{"topic":"services"}')).toThrow('topics differ')
})

it('does not return private Windows error text, malformed JSON or model supplied topics', async () => {
  const exec = vi.fn()
    .mockResolvedValueOnce({ code: 1, stdout: '', stderr: 'private path' })
    .mockResolvedValueOnce({ code: 0, stdout: 'private text', stderr: '' })
  const signal = new AbortController().signal
  await expect(desktopDiagnostics('health; Get-Process', exec, signal)).rejects.toThrow('Choose')
  await expect(desktopDiagnostics('constructor', exec, signal)).rejects.toThrow('Choose')
  await expect(desktopDiagnostics('crashes', exec, signal)).rejects.toThrow('This check is unavailable')
  await expect(desktopDiagnostics('crashes', exec, signal)).rejects.toThrow('Invalid Windows diagnostic response.')
  expect(exec).toHaveBeenCalledTimes(2)
})
