import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { test, expect } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

// Capture the actual packaged renderer using only invented local sample data.
const projects = [
  {
    name: 'Atlas', shot: 'desktop', file: 'main.cpp',
    files: {
      'CMakeLists.txt': 'cmake_minimum_required(VERSION 3.20)\nproject(Atlas)\nadd_executable(atlas main.cpp)\ntarget_compile_features(atlas PRIVATE cxx_std_20)',
      'README.md': '# Atlas\nA walking route planner.',
      'main.cpp': [
        '#include <array>', '#include <iostream>', '#include <string_view>', '',
        'struct Waypoint {', '    std::string_view name;', '    double distance;', '    int elevation;', '};', '',
        'constexpr std::array route {', '    Waypoint{ "Pine forest",  2.8,  480 },',
        '    Waypoint{ "North ridge",  3.5,  860 },', '    Waypoint{ "Summit lake",  1.6, 1180 }', '};', '',
        'int main() {', '    double total = 0.0;', '    for (const auto& stop : route) {',
        '        total += stop.distance;', '        std::cout << stop.name << "  "',
        '                  << stop.elevation << " m\\n";', '    }', '',
        '    std::cout << "Trail length: " << total << " km\\n";','}', ''
      ].join('\n')
    }
  },
  {
    name: 'Orbit', shot: 'mobile', file: 'Forecast.kt',
    files: {
      'settings.gradle.kts': 'rootProject.name = "Orbit"\ninclude(":app")',
      'build.gradle.kts': 'plugins { id("com.android.application") version "8.7.2" apply false }',
      'app/build.gradle.kts': 'plugins { id("com.android.application") }\nandroid { namespace = "demo.orbit"\n compileSdk = 35 }',
      'app/src/main/AndroidManifest.xml': '<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application android:label="Orbit"/></manifest>',
      'app/src/main/java/demo/orbit/Forecast.kt': [
        'package demo.orbit', '', 'import java.time.LocalTime', '',
        'data class Forecast(', '    val city: String,', '    val temperature: Int,',
        '    val sunrise: LocalTime,', '    val sunset: LocalTime', ') {',
        '    fun isDaylight(time: LocalTime): Boolean {', '        return time >= sunrise && time < sunset', '    }','}',
        '', 'fun Forecast.summary(time: LocalTime): String {',
        '    val sky = when {', '        !isDaylight(time) -> "Night"', '        temperature > 28 -> "Warm"', '        else -> "Mild"', '    }',
        '    return listOf(city, sky, temperature.toString() + "°C")', '        .joinToString(" · ")', '}', ''
      ].join('\n')
    }
  },
  {
    name: 'Aurora', shot: 'web', file: 'trails.ts',
    files: {
      'package.json': '{"name":"aurora","version":"1.0.0","private":true}',
      'tsconfig.json': '{"compilerOptions":{"target":"ES2022","strict":true}}',
      'README.md': '# Aurora\nPlan a route by elevation and distance.',
      'trails.ts': [
        'export type Trail = {','  name: string','  elevation: number','  distance: number','  tags: string[]','}', '',
        'export const routes: Trail[] = [','  {','    name: "Summit Lake",','    elevation: 1180,',
        '    distance: 7.9,','    tags: ["alpine", "lake"]','  },', '  {','    name: "North Ridge",',
        '    elevation: 860,','    distance: 6.3,','    tags: ["forest", "ridge"]','  }',']','',
        'export function trailsNearby(maxDistance: number) {','  return routes',
        '    .filter(trail => trail.distance <= maxDistance)', '    .sort((a, b) => a.elevation - b.elevation)','}', ''
      ].join('\n')
    }
  }
]

test('capture the dedicated Computer Use workspace with an unsent draft', async ({}, info) => {
  test.skip(!process.env.SXCLAW_PACKAGED_EXECUTABLE, 'Requires the packaged desktop client')
  const running = await launchApp()
  try {
    const { page } = running
    await enterApp(page)
    await page.getByRole('button', { name: 'Computer Use', exact: true }).click()
    await page.locator('.op-composer textarea').fill('Compare the two exports and flag differences in the totals.')
    await page.mouse.move(2, 2)
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: info.outputPath('operator.png'), animations: 'disabled' })
  } finally {
    await closeApp(running)
  }
})

for (const project of projects) {
  test('capture the packaged Windows editor with ' + project.name, async ({}, info) => {
    test.skip(!process.env.SXCLAW_PACKAGED_EXECUTABLE, 'Requires the packaged desktop client')
    test.setTimeout(300000)
    const root = await mkdtemp(join(tmpdir(), 'sx-showcase-'))
    const running = await launchApp()
    const { page } = running
    try {
      await enterApp(page)
      await enterCode(page)
      const dir = join(root, project.name)
      for (const [file, source] of Object.entries(project.files)) {
        await mkdir(dirname(join(dir, file)), { recursive: true })
        await writeFile(join(dir, file), source)
      }
      await openFolder(page, dir)
      const tree = page.locator('.code-tree')
      const path = Object.keys(project.files).find(file => file.endsWith(project.file))!
      for (const part of path.split('/')) {
        await tree.getByText(part, { exact: true }).first().click({ timeout: 10000 })
      }
      await expect(page.locator('.code-monaco-host .view-lines')).toContainText(project.shot === 'mobile' ? 'Forecast' : project.shot === 'desktop' ? 'Waypoint' : 'Trail')
      await page.mouse.move(2, 2)
      await page.evaluate(() => document.fonts.ready)
      await page.screenshot({ path: info.outputPath(project.shot + '.png'), animations: 'disabled' })
    } finally {
      await closeApp(running)
      await rm(root, { recursive: true, force: true })
    }
  })
}
