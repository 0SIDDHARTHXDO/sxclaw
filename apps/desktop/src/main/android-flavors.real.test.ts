import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseAndroidDiagnostics } from './android-diagnostics'
import { createAndroidWarehouse } from '../../../../tests/fixtures/android-warehouse'
import { expect, it } from 'vitest'
import { unzipSync } from 'fflate'
import { CodeTaskService } from './code-task-service'
import { inspectBuiltAndroidApk, inspectBuiltAndroidBundle } from './android-artifact'

it.runIf(process.env.SXCLAW_ANDROID_MATRIX === '1')('builds distinct APKs and an AAB from a two-dimension Kotlin and Java app offline', async () => {
  const root = createAndroidWarehouse()
  const script = join(root, 'app/build.gradle.kts')
  const moduleText = readFileSync(script, 'utf8')
  expect(moduleText).toContain('compileSdk = 35')
  const buildTools = process.env.SXCLAW_ANDROID_BUILD_TOOLS ?? '34.0.0'
  expect(['34.0.0', '36.0.0']).toContain(buildTools)
  writeFileSync(script, moduleText.replace('compileSdk = 35', 'compileSdk = 35\n    buildToolsVersion = "' + buildTools + '"'))
  const service = new CodeTaskService({ getWorkspaceRoot: () => root, getWorkspaceTrust: () => 'trusted',
    runTimeoutMs: 300_000, onEvent: () => {} })
  try {
    const {tasks} = await service.detect()
    expect(tasks.filter(task => task.id.startsWith('gradle:assemble-'))).toHaveLength(8)
    for (const [variant, action] of [['freeEastDebug','assemble'],['proWestDebug','assemble'],['proWestDebug','bundle']] as const) {
      const target = {project:'',module:'app',variant}
      const startedAt = Date.now()
      const result = await service.runAndroidToCompletion({...target,action})
      expect(result.run.state, result.output.slice(-2500)).toBe('passed')
      if (action === 'assemble') {
        const built = await inspectBuiltAndroidApk({...target,root,startedAt,env:process.env as Record<string,string>})
        const id = variant === 'proWestDebug' ? 'pro.west' : 'free.east'
        expect(built?.apk.packageName).toBe('org.sxclaw.warehouse.' + id)
        expect(built?.activity).toBe('org.sxclaw.warehouse.MainActivity')
        console.log(variant, built?.apk.packageName, built?.apk.sha256)
      } else {
        const bytes = readFileSync(join(root,'app/build/outputs/bundle/proWestDebug/app-pro-west-debug.aab'))
        const bundle = await inspectBuiltAndroidBundle({...target, root, startedAt})
        expect(bundle?.bytes).toBe(bytes.length)
        const contents = Object.keys(unzipSync(bytes))
        expect(bundle?.entries).toBe(contents.length)
        expect(contents).toEqual(expect.arrayContaining(['BundleConfig.pb','base/manifest/AndroidManifest.xml','base/dex/classes.dex']))
        console.log(variant, 'bundle', bytes.length)
      }
    }
  } finally { await service.shutdown() }
}, 960_000)

it.runIf(process.env.SXCLAW_INSPECT_DEFECT === '1')('builds a debug fixture with an intentionally undersized unlabelled button', async () => {
  const root = createAndroidWarehouse(true)
  const service = new CodeTaskService({ getWorkspaceRoot: () => root, getWorkspaceTrust: () => 'trusted',
    runTimeoutMs: 300_000, onEvent: () => {} })
  try {
    const result = await service.runAndroidToCompletion({project:'',module:'app',variant:'freeEastDebug',action:'assemble'})
    expect(result.run.state,result.output.slice(-2000)).toBe('passed')
  } finally {await service.shutdown()}
}, 360_000)

it.runIf(process.env.SXCLAW_ANDROID_LEDGER === '1')('diagnoses a failed Java partition, repairs it and packages a Kotlin ledger', async () => {
  const root = createAndroidWarehouse()
  const source = join(root, 'app/src/main/java/org/sxclaw/warehouse')
  const partitions = Array.from({length:128}, (_, i) => 'Region' + i)
  const calls = partitions.map((name,i)=>{
    writeFileSync(join(source,name+'.java'),`package org.sxclaw.warehouse;
public class ${name} {
    public static long stock() {
        long total = 0;
        for (int i = 0; i < 8192; ++i) total += (i % 101 + 1) * ${i+1};
        return total;
    }
}
`)
    return '        total += '+name+'.stock();'
  })
  writeFileSync(join(source,'Inventory.java'),`package org.sxclaw.warehouse;
public class Inventory {
    public static long total() {
        long total = 0;
${calls.join('\n')}
        return total;
    }
}`)
  const screen = join(source,'MainActivity.kt')
  const activity = readFileSync(screen,'utf8')
  expect(activity).toContain('Inventory.units(42)')
  writeFileSync(screen,activity.replace('Inventory.units(42)','Inventory.total()'))
  const target = {project:'',module:'app',variant:'proEastDebug',action:'assemble' as const}
  const broken = join(source,'Region89.java')
  const original = readFileSync(broken,'utf8')
  writeFileSync(broken,original.replace('return total;', 'return missingPartition;'))
  const service = new CodeTaskService({getWorkspaceRoot:()=>root,getWorkspaceTrust:()=>'trusted',
    runTimeoutMs:300_000,onEvent:()=>{}})
  try {
    const failed = await service.runAndroidToCompletion(target)
    expect(failed.run.state).toBe('failed')
    const issue = parseAndroidDiagnostics(failed.output).find(d=>d.file?.endsWith('Region89.java'))
    expect(issue,failed.output.slice(-1800)).toMatchObject({source:'javac',severity:'error',line:6})
    console.log('Detected Region89.java',issue?.line,issue?.message)
    writeFileSync(broken,original)
    const startedAt=Date.now()
    const result=await service.runAndroidToCompletion(target)
    expect(result.run.state,result.output.slice(-1800)).toBe('passed')
    const built=await inspectBuiltAndroidApk({...target,root,startedAt,env:process.env as Record<string,string>})
    expect(built?.apk.packageName).toBe('org.sxclaw.warehouse.pro.east')
    console.log('proEastDebug',built?.apk.packageName,built?.apk.sha256)
  }finally{ await service.shutdown() }
}, 690_000)
