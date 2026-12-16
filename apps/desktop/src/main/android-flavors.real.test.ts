import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createAndroidWarehouse } from '../../../../tests/fixtures/android-warehouse'
import { expect, it } from 'vitest'
import { unzipSync } from 'fflate'
import { CodeTaskService } from './code-task-service'
import { inspectBuiltAndroidApk, inspectBuiltAndroidBundle } from './android-artifact'

it.runIf(process.env.SXCLAW_ANDROID_MATRIX === '1')('builds distinct APKs and an AAB from a two-dimension Kotlin and Java app offline', async () => {
  const root = createAndroidWarehouse()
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
