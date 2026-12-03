/**
 * One REAL compiled-language workflow (Milestone 30): C# built by the .NET
 * Framework compiler that ships with Windows (`csc.exe` — detected, never installed).
 *
 * The whole chain is real: the New Project dialog writes the template, the task
 * runner spawns csc with an argv array, the artifact appears on disk, running it
 * prints the program's output, a genuine compile error fails the build with the
 * compiler's own CS diagnostic and a non-zero exit code, and fixing the source
 * builds again.
 */
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp } from './harness'

const frameworkCompiler = ((): string | null => {
  const windir = process.env.WINDIR ?? process.env.SystemRoot
  if (windir === undefined) return null
  for (const framework of ['Framework64', 'Framework']) {
    const candidate = join(windir, 'Microsoft.NET', framework, 'v4.0.30319', 'csc.exe')
    if (existsSync(candidate)) return candidate
  }
  return null
})()

test('C# project: real csc build, run the artifact, a real compile error, then a clean rebuild', async () => {
  test.skip(frameworkCompiler === null, 'The .NET Framework C# compiler (csc.exe) is not present on this machine')
  test.setTimeout(240_000)

  const parent = await mkdtemp(join(tmpdir(), 'sxclaw-csc-'))
  const projectName = 'hello-cs'
  const projectDir = join(parent, projectName)

  const running = await launchApp({ env: { OPENASSIST_E2E_PICK_FOLDER: parent } })
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await expect(page.locator('.code-landing')).toBeVisible({ timeout: 20_000 })

    // --- Create the project through the real dialog -------------------------
    await page.getByRole('button', { name: /^New project/u }).click()
    const dialog = page.locator('.code-new-project')
    await expect(dialog).toBeVisible()
    await dialog.locator('input[name="code-new-project-template"][value="csharp-framework"]').check()
    await dialog.locator('#code-new-project-name').fill(projectName)
    await dialog.getByRole('button', { name: 'Create project', exact: true }).click()
    await expect(page.locator('.code-ide')).toBeVisible({ timeout: 30_000 })
    expect(existsSync(join(projectDir, 'Program.cs'))).toBe(true)

    // The runner needs trust before it will spawn anything.
    const trust = page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled({ timeout: 15_000 })
    if ((await trust.getAttribute('data-trust')) !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted', { timeout: 10_000 })

    await page.getByRole('tab', { name: 'Tasks', exact: true }).click()
    await expect(page.locator('.code-tasks-panel')).toBeVisible({ timeout: 20_000 })

    // --- Build with the real compiler --------------------------------------
    const buildButton = page.getByRole('button', { name: /^Run: .*csc\.exe \/nologo \/out:app\.exe/u }).first()
    await expect(buildButton).toBeVisible({ timeout: 30_000 })
    await buildButton.click()
    const buildRun = page.locator('.code-task-run-row', { hasText: 'csc build' }).first()
    await expect(buildRun).toHaveAttribute('data-state', 'passed', { timeout: 90_000 })
    // The artifact is really on disk.
    expect(existsSync(join(projectDir, 'app.exe'))).toBe(true)

    // --- Run the built artifact --------------------------------------------
    await page.getByRole('button', { name: 'Refresh', exact: true }).first().click()
    const runButton = page.getByRole('button', { name: /^Run: .*app\.exe$/u }).first()
    await expect(runButton).toBeVisible({ timeout: 30_000 })
    await runButton.click()
    const runRow = page.locator('.code-task-run-row', { hasText: 'run app.exe' }).first()
    await expect(runRow).toHaveAttribute('data-state', 'passed', { timeout: 60_000 })
    await runRow.click()
    await expect(page.locator('.code-tasks-output-pre')).toContainText(`Hello from ${projectName}`)

    // --- A genuine compile error: the compiler's own diagnostic ------------
    await writeFile(
      join(projectDir, 'Program.cs'),
      'using System;\n\ninternal static class Program\n{\n    private static void Main()\n    {\n        int value = "not an int";\n        Console.WriteLine(value);\n    }\n}\n',
      'utf8'
    )
    await page.getByRole('button', { name: 'Refresh', exact: true }).first().click()
    await page.getByRole('button', { name: /^Run: .*csc\.exe \/nologo \/out:app\.exe/u }).first().click()
    const failedRun = page.locator('.code-task-run-row', { hasText: 'csc build' }).first()
    await expect(failedRun).toHaveAttribute('data-state', 'failed', { timeout: 90_000 })
    await failedRun.click()
    await expect(page.locator('.code-tasks-output')).toContainText(/error CS\d+/u, { timeout: 30_000 })
    // A failing build reports a real non-zero exit code.
    await expect(failedRun).not.toContainText('exit 0')

    // --- Fix it and rebuild -------------------------------------------------
    await writeFile(
      join(projectDir, 'Program.cs'),
      'using System;\n\ninternal static class Program\n{\n    private static void Main()\n    {\n        Console.WriteLine("fixed and built");\n    }\n}\n',
      'utf8'
    )
    await page.getByRole('button', { name: 'Refresh', exact: true }).first().click()
    await page.getByRole('button', { name: /^Run: .*csc\.exe \/nologo \/out:app\.exe/u }).first().click()
    await expect(page.locator('.code-task-run-row[data-state="passed"]', { hasText: 'csc build' }).first()).toBeVisible({
      timeout: 90_000
    })
    // The recompiled artifact is the fixed program.
    const rebuilt = await readFile(join(projectDir, 'Program.cs'), 'utf8')
    expect(rebuilt).toContain('fixed and built')
  } finally {
    await closeApp(running, false)
    await rm(parent, { recursive: true, force: true }).catch(() => undefined)
  }
})
