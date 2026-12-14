import { existsSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { expect, test } from 'playwright/test'
import { launchApp, closeApp, enterApp, enterCode, openFolder } from './harness'

for (const stack of ['NuGet', 'vcpkg'] as const) {
  test(stack + ' restores a real dependency, builds an executable and consumes the library', async () => {
    test.setTimeout(600_000)
    const nupkg = join(homedir(), '.nuget/packages/newtonsoft.json/13.0.3/newtonsoft.json.13.0.3.nupkg')
    if (stack === 'NuGet') test.skip(!existsSync(nupkg), 'Newtonsoft.Json offline fixture package required')
    const vs = 'C:/Program Files (x86)/Microsoft Visual Studio/2022/BuildTools'
    if (stack === 'vcpkg') test.skip(!existsSync(join(vs, 'VC/vcpkg/vcpkg.exe')), 'vcpkg and MSVC required')
    const root = await mkdtemp(join(tmpdir(), 'sx-dependency-'))
    const workspaceFile = (name: string, contents: string) => writeFile(join(root, name), contents)
    const instance = await launchApp({env: {OPENASSIST_E2E_WORKSPACE: root, VCPKG_ROOT: join(vs, 'VC/vcpkg')}})
    const { page } = instance
    try {
      if (stack === 'NuGet') {
        await mkdir(join(root, 'feed'))
        await copyFile(nupkg, join(root, 'feed/newtonsoft.json.13.0.3.nupkg'))
        await workspaceFile('NuGet.Config', '<configuration><packageSources><clear/><add key="offline" value="./feed"/></packageSources><config><add key="globalPackagesFolder" value="./packages"/></config></configuration>')
        await workspaceFile('Demo.csproj', '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net10.0</TargetFramework><OutputType>Exe</OutputType><RestorePackagesWithLockFile>true</RestorePackagesWithLockFile></PropertyGroup><ItemGroup><PackageReference Include="Newtonsoft.Json" Version="13.0.3"/></ItemGroup></Project>')
        await workspaceFile('Program.cs', 'System.Console.WriteLine(Newtonsoft.Json.Linq.JObject.Parse(@"{""answer"":42}")["answer"]);')
      } else {
        await mkdir(join(root, 'ports/sxmath'), {recursive:true})
        await workspaceFile('vcpkg.json', '{"name":"desktop-demo","version-string":"1","dependencies":["sxmath"]}')
        await workspaceFile('vcpkg-configuration.json', '{"default-registry":null,"overlay-ports":["ports"]}')
        await workspaceFile('ports/sxmath/vcpkg.json', '{"name":"sxmath","version-string":"1"}')
        await workspaceFile('ports/sxmath/portfile.cmake', 'file(INSTALL "${CMAKE_CURRENT_LIST_DIR}/sxmath.hpp" DESTINATION "${CURRENT_PACKAGES_DIR}/include")\nfile(INSTALL "${CMAKE_CURRENT_LIST_DIR}/copyright" DESTINATION "${CURRENT_PACKAGES_DIR}/share/sxmath")')
        await workspaceFile('ports/sxmath/copyright', 'SXCLAW test fixture')
        await workspaceFile('ports/sxmath/sxmath.hpp', 'inline int answer() { return 42; }')
        await workspaceFile('CMakeLists.txt', 'cmake_minimum_required(VERSION 3.20)\nproject(Demo LANGUAGES CXX)\nfind_path(SXMATH sxmath.hpp REQUIRED)\nadd_executable(Demo main.cpp)\ntarget_include_directories(Demo PRIVATE "${SXMATH}")')
        await workspaceFile('main.cpp', '#include <sxmath.hpp>\n#include <iostream>\nint main(){std::cout<<answer();}')
      }
      await enterApp(page); await enterCode(page); await openFolder(page, root)
      const trust = page.locator('.trust-bar-state')
      await expect(trust).toBeEnabled()
      if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
      for (const prefix of stack === 'NuGet' ? ['nuget:restore:', 'nuget:locked:', 'dotnet:build'] : ['vcpkg:restore','cmake:configure','cmake:build']) {
        const id = await page.evaluate(async prefix => {
          const catalogue = await window.desktopApi.codetasks.detect()
          if (!catalogue.ok) throw new Error(catalogue.error.message)
          const task = catalogue.data.tasks.find(t => t.id === prefix || prefix.endsWith(':') && t.id.startsWith(prefix))
          if (!task) throw new Error('Missing ' + prefix + ' in ' + catalogue.data.tasks.map(t => t.id).join(', '))
          const result = await window.desktopApi.codetasks.run({taskId:task.id, allowNetwork:true})
          if (!result.ok) throw new Error(result.error.message)
          return result.data.id
        }, prefix)
        await expect.poll(() => page.evaluate(async id => {
          const result = await window.desktopApi.codetasks.getState()
          if (!result.ok) throw new Error(result.error.message)
          const row = result.data.runs.find(r => r.id === id)
          if (row?.state === 'failed') throw new Error(JSON.stringify(row).slice(-4000))
          return row?.state
        }, id), {timeout:300_000, message:prefix}).toBe('passed')
      }
      const program = stack === 'NuGet' ? 'bin/Debug/net10.0/Demo.exe' : 'build/Debug/Demo.exe'
      expect(execFileSync(join(root,program),{encoding:'utf8'}).trim()).toBe('42')
    } finally {
      await closeApp(instance)
      await rm(root,{recursive:true,force:true,maxRetries:8,retryDelay:200})
    }
  })
}
