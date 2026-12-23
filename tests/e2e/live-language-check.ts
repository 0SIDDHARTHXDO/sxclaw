import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, type Page, type TestInfo } from 'playwright/test'
import { codeAIContextRequestSchema } from '../../packages/shared-contracts/src/code-ai'
import { declineWorkspaceSetup, openFolder } from './harness'

type Project = {
  path: string
  broken: string
  testFile: string
  testCode: string
  other?: Record<string,string>
  build: string[][]
  run: string[]
}

// Only send these small, self-contained boundary cases to the selected provider.
// The replacement must exactly match the expected operator edit before approval.
const javaPath = 'app/src/main/java/org/sxclaw/boundary/'
const projects: Record<string, Project> = {
  typescript: {
    path: 'limits.ts', broken: 'export function ready(done: number, goal: number): boolean { return done > goal; }',
    testFile: 'verify.ts', testCode: "import { ready } from './limits.ts'; if (ready(3,4) || !ready(4,4) || !ready(5,4)) process.exit(23);",
    other: {'package.json':'{"private":true,"type":"module"}'},
    build: [], run: [process.execPath, '--experimental-strip-types', 'verify.ts']
  },
  python: {
    path: 'limits.py', broken: 'def ready(done, goal):\n    return done > goal',
    testFile: 'verify.py', testCode: 'from limits import ready\nif ready(3,4) or not ready(4,4) or not ready(5,4): raise SystemExit(23)',
    build: [], run: ['python', '-B', 'verify.py']
  },
  cpp: {
    path: 'limits.hpp', broken: 'inline bool ready(int done, int goal) { return done > goal; }',
    testFile: 'verify.cpp', testCode: '#include "limits.hpp"\nint main() { return !ready(3,4) && ready(4,4) && ready(5,4) ? 0 : 23; }',
    other: {'CMakeLists.txt':'cmake_minimum_required(VERSION 3.20)\nproject(Boundary CXX)\nadd_executable(boundary verify.cpp)'},
    build: [[process.env.CXX || 'g++', '-std=c++17', '-static', 'verify.cpp', '-o', 'verify.exe']], run: ['./verify.exe']
  },
  csharp: {
    path: 'Limits.cs', broken: 'public static class Limits { public static bool Ready(int done, int goal) => done > goal; }',
    testFile: 'Program.cs', testCode: 'return !Limits.Ready(3,4) && Limits.Ready(4,4) && Limits.Ready(5,4) ? 0 : 23;',
    other: {
      'Boundary.csproj':'<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net11.0</TargetFramework></PropertyGroup></Project>',
      'NuGet.Config':'<configuration><packageSources><clear /></packageSources></configuration>'
    },
    build: [['dotnet', 'build', '-o', 'out', '-p:UseSharedCompilation=false']], run: ['dotnet', 'out/Boundary.dll']
  },
  android: {
    path: javaPath + 'Limits.java', broken: 'package org.sxclaw.boundary;\npublic class Limits { public static boolean ready(int done, int goal) { return done > goal; } }',
    testFile: 'Verify.java', testCode: 'import org.sxclaw.boundary.Limits;\nclass Verify { public static void main(String[] args) { if (Limits.ready(3,4) || !Limits.ready(4,4) || !Limits.ready(5,4)) System.exit(23); } }',
    other: {
      'settings.gradle': "pluginManagement { repositories { google(); mavenCentral(); gradlePluginPortal() } }\ndependencyResolutionManagement { repositories { google(); mavenCentral() } }\nrootProject.name='Boundary'\ninclude ':app'",
      'app/build.gradle': "plugins { id 'com.android.application' version '8.7.3' }\nandroid { namespace 'org.sxclaw.boundary'; compileSdk 35; defaultConfig { minSdk 24; targetSdk 35 } }",
      'app/src/main/AndroidManifest.xml': '<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application android:label="Boundary"><activity android:name=".MainActivity" android:exported="true"><intent-filter><action android:name="android.intent.action.MAIN"/><category android:name="android.intent.category.LAUNCHER"/></intent-filter></activity></application></manifest>',
      [javaPath+'MainActivity.java']: 'package org.sxclaw.boundary;\npublic class MainActivity extends android.app.Activity { protected void onCreate(android.os.Bundle b) { super.onCreate(b); android.widget.TextView v=new android.widget.TextView(this); v.setText(Limits.ready(4,4) ? "Ready" : "Waiting"); setContentView(v); } }'
    },
    build: [['javac', '-d', 'classes', javaPath + 'Limits.java', 'Verify.java']], run: ['java','-cp','classes','Verify']
  }
}
async function command(root: string, command: string[], expected = 0) {
  const [binary, ...args] = command
  if (!binary) throw new Error('Missing test executable')
  const exe = binary.startsWith('./') ? resolve(root,binary) : binary
  const timeout = args.includes('org.gradle.launcher.GradleMain') ? 600_000 : 240_000
  // Leave the Playwright event loop responsive during Gradle and SDK startup.
  const child = spawn(exe,args,{cwd:root,windowsHide:true,timeout,stdio:['ignore','pipe','pipe']})
  let tail = ''
  const capture = (chunk: Buffer) => { tail = (tail + chunk.toString()).slice(-1500) }
  child.stdout.on('data',capture)
  child.stderr.on('data',capture)
  const status = await new Promise<number | null>((done,fail)=>{
    child.once('error',fail)
    child.once('close',done)
  })
  expect(status,tail).toBe(expected)
}
export async function qualifyLanguages(page: Page, modelRef: string, info: TestInfo, names: string[]) {
  for (const name of names) await testCase(name)
  async function testCase(name: string) {
    const p = Object.hasOwn(projects,name) ? projects[name] : undefined
    if (!p) throw new Error('Unknown live fixture')
    const root = await mkdtemp(join(tmpdir(),'sx-live-' + name + '-'))
    const before = p.broken + '\n'
    const expected = before.replace('done > goal','done >= goal')
    const files = {...p.other,[p.testFile]: p.testCode + '\n'}
    for(const [file,body] of Object.entries({...files,[p.path]:before})) {
      const path = join(root,file)
      await mkdir(dirname(path), {recursive:true})
      await writeFile(path,body)
    }
    for(const build of p.build) await command(root,build)
    await command(root,p.run,23)
    console.log(name,'baseline failed at the boundary as expected')
    await openFolder(page, root)
    await declineWorkspaceSetup(page)
    const trust = page.locator('.trust-bar-state')
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust','trusted')
    const context = codeAIContextRequestSchema.parse({
      modelRef, activeFile:p.path, mentions:[p.testFile],
      message:'Fix the boundary condition in '+p.path+' so the supplied test passes. Change only the incorrect comparison operator. Preserve whitespace, names and all other code. Give a single reviewable file proposal. No commands or dependencies.'
    })
    const disclosure = await page.evaluate(input=>window.desktopApi.codeai.context(input),context)
    if (!disclosure.ok) throw new Error(disclosure.error.message)
    const result = await page.evaluate(input=>window.desktopApi.codeai.runAction(input),
      {action:'fix',modelRef,context,contextFingerprint:disclosure.data.fingerprint})
    if(!result.ok) throw new Error(result.error.message)
    if(result.data.kind!=='proposal') throw new Error('Expected a patch for '+name)
    const review = await page.evaluate(patchId=>window.desktopApi.codepatch.review({patchId}),result.data.patchId)
    if(!review.ok) throw new Error(review.error.message)
    expect(review.data.clean).toBe(true)
    expect(review.data.files).toHaveLength(1)
    const file = review.data.files[0]!
    expect(file.path).toBe(p.path)
    expect(file.before).toBe(before)
    const normalize = (s:string)=>s.replace(/\r\n/g,'\n').trimEnd()
    expect(normalize(file.after)).toBe(normalize(expected))
    await page.keyboard.press('Control+Shift+C')
    const changes = page.locator('.code-changes-overlay')
    await expect(changes.locator('.code-changes-file-row')).toHaveCount(1)
    await changes.locator('.code-changes-accept-all').click()
    await expect(changes.getByTestId('patch-undo')).toBeEnabled()
    expect(normalize(await readFile(join(root,p.path),'utf8'))).toBe(normalize(expected))
    for(const [path,body] of Object.entries(files)) expect(await readFile(join(root,path),'utf8')).toBe(body)
    for(const build of p.build) await command(root,build)
    await command(root,p.run)
    console.log(name,'approved change passed the test')
    if(name==='android'){
      const gradle = process.env.GRADLE_HOME
      if(!gradle) throw new Error('Set GRADLE_HOME to Gradle 8.9 for the Android case')
      const offline = process.env.SXCLAW_QA_GRADLE_DOWNLOAD === '1' ? [] : ['--offline']
      await command(root,['java','-classpath',join(gradle,'lib/gradle-launcher-8.9.jar'),'org.gradle.launcher.GradleMain',...offline,'--no-daemon','--max-workers=1','-Dorg.gradle.jvmargs=-Xmx768m',':app:assembleDebug'])
      const apk = await readFile(join(root,'app/build/outputs/apk/debug/app-debug.apk'))
      expect(apk.subarray(0,2).toString()).toBe('PK')
      console.log(name,'APK assembled',apk.length,'bytes')
    }
    await page.screenshot({path:info.outputPath(name+'-review.png')})
    await changes.getByTestId('patch-undo').click()
    await expect.poll(()=>readFile(join(root,p.path),'utf8')).toBe(before)
    await page.keyboard.press('Escape')
    console.log(name,'undo restored original file')
  }
}
