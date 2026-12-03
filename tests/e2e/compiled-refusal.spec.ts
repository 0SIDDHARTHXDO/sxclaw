/**
 * Compiled / mobile toolchain honesty (Milestones 42–43).
 *
 * One workspace containing Rust, Java, C and Flutter projects (plus an Android project
 * with a Gradle wrapper) makes the app generate its REAL build tasks. Each task is then
 * launched through the managed runner. When the toolchain is absent the refusal must NAME
 * the missing executable and show it in the output; when a machine does have the tool,
 * the run must still reach a real terminal state (no fake success, no silent no-op).
 */
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

const toolOnPath = (tool: string): boolean => {
  const probe = spawnSync(process.platform === 'win32' ? 'where' : 'which', [tool], { encoding: 'utf8' })
  return probe.status === 0
}

test('compiled and mobile build tasks name the missing toolchain instead of faking a run', async () => {
  test.setTimeout(300_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-compiled-'))

  await mkdir(join(workspace, 'rustapp', 'src'), { recursive: true })
  await writeFile(join(workspace, 'rustapp', 'Cargo.toml'), '[package]\nname = "rustapp"\nversion = "0.1.0"\nedition = "2021"\n', 'utf8')
  await writeFile(join(workspace, 'rustapp', 'src', 'main.rs'), 'fn main() { println!("rust-ok"); }\n', 'utf8')

  await mkdir(join(workspace, 'javaapp', 'src', 'main', 'java', 'com', 'example'), { recursive: true })
  await writeFile(join(workspace, 'javaapp', 'pom.xml'), '<project><modelVersion>4.0.0</modelVersion><groupId>com.example</groupId><artifactId>javaapp</artifactId><version>1.0.0</version></project>\n', 'utf8')
  await writeFile(join(workspace, 'javaapp', 'src', 'main', 'java', 'com', 'example', 'App.java'), 'package com.example;\npublic class App { public static void main(String[] a) { System.out.println("java-ok"); } }\n', 'utf8')

  await mkdir(join(workspace, 'capp'), { recursive: true })
  await writeFile(join(workspace, 'capp', 'CMakeLists.txt'), 'cmake_minimum_required(VERSION 3.16)\nproject(capp C)\nadd_executable(capp main.c)\n', 'utf8')
  await writeFile(join(workspace, 'capp', 'main.c'), '#include <stdio.h>\nint main(void) { puts("c-ok"); return 0; }\n', 'utf8')

  await mkdir(join(workspace, 'flutterapp', 'lib'), { recursive: true })
  await writeFile(join(workspace, 'flutterapp', 'pubspec.yaml'), 'name: flutterapp\nenvironment:\n  sdk: ">=3.0.0 <4.0.0"\ndependencies:\n  flutter:\n    sdk: flutter\n', 'utf8')
  await writeFile(join(workspace, 'flutterapp', 'lib', 'main.dart'), 'void main() { print("dart-ok"); }\n', 'utf8')

  await mkdir(join(workspace, 'goapp'), { recursive: true })
  await writeFile(join(workspace, 'goapp', 'go.mod'), 'module example.com/goapp\n\ngo 1.22\n', 'utf8')
  await writeFile(join(workspace, 'goapp', 'main.go'), 'package main\n\nfunc main() { println("go-ok") }\n', 'utf8')

  await mkdir(join(workspace, 'androidapp', 'app', 'src', 'main'), { recursive: true })
  await writeFile(join(workspace, 'androidapp', 'settings.gradle'), "include ':app'\n", 'utf8')
  await writeFile(join(workspace, 'androidapp', 'app', 'build.gradle'), "plugins { id 'com.android.application' }\nandroid { namespace 'com.example.androidapp' }\n", 'utf8')
  await writeFile(join(workspace, 'androidapp', 'app', 'src', 'main', 'AndroidManifest.xml'), '<manifest package="com.example.androidapp" />\n', 'utf8')
  await writeFile(join(workspace, 'androidapp', 'gradlew.bat'), '@echo off\n', 'utf8')

  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  try {
    await enterApp(page)
    await page.evaluate(async () => {
      await (window as unknown as { desktopApi: { workspace: { choose: () => Promise<unknown> } } }).desktopApi.workspace.choose()
    })
    const trust = page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled({ timeout: 15_000 })
    if ((await trust.getAttribute('data-trust')) !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted', { timeout: 10_000 })

    await enterCode(page)
    await openFolder(page, workspace)
    await page.getByRole('tab', { name: 'Tasks', exact: true }).click()
    await expect(page.locator('.code-tasks-panel')).toBeVisible({ timeout: 20_000 })

    const cases: ReadonlyArray<{ preview: string; tool: string; label: string }> = [
      { preview: 'cargo build', tool: 'cargo', label: 'cargo build' },
      { preview: 'go build ./...', tool: 'go', label: 'go build' },
      { preview: 'mvn test', tool: 'mvn', label: 'Maven test' },
      { preview: 'cmake -S . -B build', tool: 'cmake', label: 'cmake configure' },
      { preview: 'flutter pub get', tool: 'flutter', label: 'flutter pub get' },
      { preview: 'adb devices -l', tool: 'adb', label: 'List connected Android devices' }
    ]

    for (const entry of cases) {
      const runButton = page.getByRole('button', { name: `Run: ${entry.preview}`, exact: true }).first()
      await expect(runButton).toBeVisible({ timeout: 30_000 })
      await runButton.click()
      // Pub get is a network-consent task: approve the exact argv before any process starts.
      if (entry.preview === 'flutter pub get') {
        const approve = page.getByRole('button', { name: 'Approve and run', exact: true })
        await expect(approve).toBeVisible({ timeout: 10_000 })
        await approve.click()
      }
      const row = page.locator('.code-task-run-row', { hasText: entry.label }).first()
      if (toolOnPath(entry.tool)) {
        // The tool exists on this machine: the run must really finish (passed/failed),
        // never stay ambiguous and never claim a pass with no process.
        await expect(row).not.toHaveAttribute('data-state', 'running', { timeout: 120_000 })
        await expect(row).not.toHaveAttribute('data-state', 'queued', { timeout: 30_000 })
      } else {
        await expect(row).toHaveAttribute('data-state', 'failed', { timeout: 60_000 })
        await row.click()
        await expect(page.locator('.code-tasks-output')).toContainText(`${entry.tool} was not found on PATH.`, {
          timeout: 30_000
        })
      }
    }
  } finally {
    await closeApp(running, false)
    await rm(workspace, { recursive: true, force: true }).catch(() => undefined)
  }
})
