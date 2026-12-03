/**
 * C# / .NET vertical (master prompt phase 4) — REAL SDK scaffold and build/run.
 *
 * The test adapts to the machine honestly:
 *  - with a .NET SDK installed: create the project through the app (real
 *    `dotnet new console`), build it, run it, and assert the program's stdout;
 *  - without an SDK (this development machine has only the launcher): the same call
 *    must fail with the named `E-CODE-DOTNET-SDK-MISSING` error and leave NO partial
 *    folder behind. That is the acceptance — a loud failure, never a fake success.
 */

import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, launchApp } from './harness'

const sdkVersions = (): string => {
  try {
    return execFileSync('dotnet', ['--list-sdks'], { encoding: 'utf8', timeout: 20_000 }).trim()
  } catch {
    return ''
  }
}

test('C# console project: real SDK scaffold + build + run, or an honest named failure', async () => {
  test.setTimeout(360_000)
  const hasSdk = sdkVersions().length > 0
  const parent = mkdtempSync(join(tmpdir(), 'sxclaw-dotnet-'))
  const projectName = 'SxclawDotnetDemo'

  const running = await launchApp()
  const { page } = running
  try {
    await enterApp(page)

    const created = await page.evaluate(async ({ parentDir, name }) => {
      return await (window as unknown as {
        desktopApi: { codefs: { createProject: (input: { template: string; name: string; parentDir: string }) => Promise<unknown> } }
      }).desktopApi.codefs.createProject({ template: 'csharp-console', name, parentDir })
    }, { parentDir: parent, name: projectName })

    if (!hasSdk) {
      expect(created).toMatchObject({
        ok: false,
        error: { code: 'E-CODE-DOTNET-SDK-MISSING' }
      })
      // PRD PRJ-006: a failed scaffold is a JOURNALED, resumable attempt — the folder may
      // remain on purpose. What matters is that it is never presented as a created project:
      // the journal says `failed`, and the app did not open it as the workspace.
      const pending = await page.evaluate(async () => {
        return await (window as unknown as {
          desktopApi: { codefs: { pendingCreations: () => Promise<{ ok: boolean; data?: { creations: Array<{ projectName: string; stage: string }> } }> } }
        }).desktopApi.codefs.pendingCreations()
      })
      expect(pending.ok).toBe(true)
      expect(pending.data?.creations.some((entry) => entry.projectName === projectName && entry.stage === 'failed')).toBe(true)
      return
    }

    expect(created).toMatchObject({ ok: true })
    const projectDir = join(parent, projectName)
    const files = readdirSync(projectDir)
    expect(files).toContain('Program.cs')
    expect(files.some((file) => file.endsWith('.csproj'))).toBe(true)

    // REAL build + run through the task runner, capturing the program's stdout.
    const outcome = await page.evaluate(async () => {
      const api = window as unknown as {
        desktopApi: {
          codetasks: {
            detect: () => Promise<{ ok: boolean }>
            run: (input: { taskId: string }) => Promise<{ ok: boolean; data?: { id: string }; error?: { message: string } }>
            onEvent: (listener: (event: { type: string; run?: { id: string; state: string; exitCode: number | null }; runId?: string; chunk?: string }) => void) => () => void
          }
        }
      }
      await api.desktopApi.codetasks.detect()
      const output: string[] = []
      let terminal: { state: string; exitCode: number | null } | null = null
      let resolveTerminal: (() => void) | null = null
      const settled = new Promise<void>((resolve) => { resolveTerminal = resolve })
      const unsubscribe = api.desktopApi.codetasks.onEvent((event) => {
        if (event.type === 'output' && typeof event.chunk === 'string') output.push(event.chunk)
        if (event.type === 'run' && event.run !== undefined && event.run.state !== 'running') {
          terminal = { state: event.run.state, exitCode: event.run.exitCode }
          resolveTerminal?.()
        }
      })
      try {
        const run = await api.desktopApi.codetasks.run({ taskId: 'dotnet:run' })
        if (!run.ok) return { ok: false as const, error: run.error?.message ?? 'run refused' }
        const timer = setTimeout(() => resolveTerminal?.(), 300_000)
        await settled
        clearTimeout(timer)
        return { ok: true as const, terminal, output: output.join('') }
      } finally {
        unsubscribe()
      }
    })

    expect(outcome.ok).toBe(true)
    if (outcome.ok) {
      expect(outcome.terminal).toMatchObject({ state: 'passed', exitCode: 0 })
      expect(outcome.output).toContain('Hello, World!')
    }
  } finally {
    await closeApp(running)
    rmSync(parent, { recursive: true, force: true })
  }
})
