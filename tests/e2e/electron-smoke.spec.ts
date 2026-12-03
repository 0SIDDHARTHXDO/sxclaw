import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { launchApp, closeApp, enterApp, executablePath, projectRoot } from './harness'

/**
 * Production Electron shell smoke tests. The app now enters through the real
 * "Continue offline" control (OPENASSIST_E2E forces the local-only auth path,
 * exactly what a build with sign-in unconfigured shows a user), so every shell
 * assertion crosses the auth gate the way a person would.
 */

const isProcessRunning = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

test.describe('production Electron shell', () => {
  test('opens a secure renderer with the validated preload API', async () => {
    const running = await launchApp()
    try {
      const errors: string[] = []
      running.page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text())
      })
      running.page.on('pageerror', (error) => errors.push(error.message))

      await enterApp(running.page)
      await expect(running.page).toHaveTitle(/SXCLAW/i)
      const security = await running.page.evaluate(() => ({
        desktopApi: typeof window.desktopApi === 'object',
        requireExposed: typeof (globalThis as { require?: unknown }).require !== 'undefined',
        processExposed: typeof (globalThis as { process?: unknown }).process !== 'undefined'
      }))
      expect(security).toEqual({ desktopApi: true, requireExposed: false, processExposed: false })
      expect(errors).toEqual([])
    } finally {
      await closeApp(running)
    }
  })
  test('records startup milestones in the isolated profile', async () => {
    const running = await launchApp()
    try {
      await enterApp(running.page)
      const logPath = join(running.profile, 'logs', 'startup.jsonl')
      await expect.poll(async () => readFile(logPath, 'utf8').catch(() => '')).toContain('"event":"renderer_loaded"')
      const log = await readFile(logPath, 'utf8')
      expect(log).toContain('"event":"database_opened"')
      expect(log).toContain('"event":"secure_storage_initialized"')
      expect(log).toContain('"event":"memory_initialized"')
      expect(log).toContain('"event":"skills_initialized"')
      expect(log).toContain('"event":"ipc_registered"')
      await expect.poll(async () => readFile(logPath, 'utf8')).toContain('"event":"gateway_health"')
      expect(log).not.toMatch(/(?:api[_-]?key|password|token)":"(?!\[REDACTED\])/i)
    } finally {
      await closeApp(running)
    }
  })

  test('shuts down cleanly without leaving the Electron process alive', async () => {
    const running = await launchApp()
    const pid = running.app.process().pid
    const logPath = join(running.profile, 'logs', 'startup.jsonl')
    try {
      await enterApp(running.page)
      await closeApp(running, false)
      if (pid !== undefined) await expect.poll(() => isProcessRunning(pid)).toBe(false)
      const log = await readFile(logPath, 'utf8')
      expect(log).toContain('"event":"shutdown_started"')
      expect(log).toContain('"event":"shutdown_completed"')
    } finally {
      await running.app.close().catch(() => undefined)
      await rm(running.profile, { recursive: true, force: true })
    }
  })
  test('focuses the existing window and exits a second instance', async () => {
    const running = await launchApp()
    const logPath = join(running.profile, 'logs', 'startup.jsonl')
    const second = spawn(
      executablePath,
      [`--user-data-dir=${running.profile}`, projectRoot],
      { env: process.env, stdio: 'ignore' }
    )
    try {
      await enterApp(running.page)
      await expect.poll(async () => readFile(logPath, 'utf8').catch(() => '')).toContain('"event":"second_instance_received"')
      if (second.pid !== undefined) await expect.poll(() => isProcessRunning(second.pid!)).toBe(false)
      await expect(running.page.locator('.app-shell')).toBeVisible()
    } finally {
      if (second.pid !== undefined && isProcessRunning(second.pid)) second.kill()
      await closeApp(running)
    }
  })

  test('shows a safe recovery view when renderer navigation fails', async () => {
    const profile = await mkdtemp(join(tmpdir(), 'sxclaw-e2e-recovery-'))
    const running = await launchApp({
      profile,
      env: { OPENASSIST_E2E_RENDERER_PATH: join(profile, 'missing-renderer.html') }
    })
    try {
      await expect(running.page.getByRole('heading', { name: /could not load the interface/i })).toBeVisible()
      await expect(running.page.locator('.app-shell')).toHaveCount(0)
      const logPath = join(profile, 'logs', 'startup.jsonl')
      await expect.poll(async () => readFile(logPath, 'utf8').catch(() => '')).toContain('"event":"renderer_navigation_failed"')
      await expect.poll(async () => readFile(logPath, 'utf8').catch(() => '')).toContain('"event":"renderer_recovery_loaded"')
    } finally {
      await closeApp(running)
    }
  })

  test('restarts repeatedly from the same clean profile', async () => {
    const profile = await mkdtemp(join(tmpdir(), 'sxclaw-e2e-restart-'))
    try {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const running = await launchApp({ profile })
        await enterApp(running.page)
        await closeApp(running, false)
      }
      const log = await readFile(join(profile, 'logs', 'startup.jsonl'), 'utf8')
      expect(log.match(/"event":"app_ready"/g)).toHaveLength(3)
      expect(log.match(/"event":"shutdown_completed"/g)).toHaveLength(3)
    } finally {
      await rm(profile, { recursive: true, force: true })
    }
  })
})
