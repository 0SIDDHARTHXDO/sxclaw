import { describe, expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { auditVsixCompatibility, nativeAddonScan, toolInventory, BuildPerformanceLedger, inspectProfilers, inspectRemoteCapabilities } from './capability-closure'

describe('capability closure preflight', () => {
  it('reports the exact VSIX runtime and unsupported contribution risks', () => {
    const report = auditVsixCompatibility({
      contributes: { languages: [], commands: [], debuggers: [] },
      main: './extension.js',
      hasNativeModules: true,
      hasWebview: true,
      extensionDependencies: ['publisher.dep']
    })
    expect(report.state).toBe('partial')
    expect(report.supportedContributions).toEqual(['languages', 'commands'])
    expect(report.unsupportedContributions).toEqual(['debuggers'])
    expect(report.runtimeRequired).toBe(true)
    expect(report.nativeModuleRisk).toBe(true)
    expect(report.dependencyCount).toBe(1)
  })

  it('does not claim remote readiness when no backend executable is present', () => {
    const report = inspectRemoteCapabilities({ PATH: '' })
    expect(report.state).toBe('blocked')
    expect(report.devcontainerCli).toBe(false)
  })

  it('detects optional profiler binaries from a supplied PATH', () => {
    const report = inspectProfilers({ PATH: 'C:\\tools' })
    expect(report.state).toBe('unmeasured')
    expect(report.gpuTrace).toBe(false)
  })

  it('keeps bounded median and cache-hit metrics', () => {
    const ledger = new BuildPerformanceLedger(10)
    ledger.add({ key: 'app', durationMs: 10, cacheHit: false, at: 1 })
    ledger.add({ key: 'app', durationMs: 4, cacheHit: true, at: 2 })
    ledger.add({ key: 'app', durationMs: 6, cacheHit: true, at: 3 })
    expect(ledger.summary('app')).toEqual({ count: 3, medianMs: 6, cacheHitRate: 2 / 3 })
    expect(ledger.summary('missing')).toEqual({ count: 0, medianMs: null, cacheHitRate: 0 })
  })
})


it('distinguishes runtime review from declarative support and tree views from webviews', () => {
  expect(auditVsixCompatibility({browser:'./extension.js'}).state).toBe('partial')
  expect(auditVsixCompatibility({contributes:{views:{tasks:[{id:'tree'}]}}}).webviewRequired).toBe(false)
  expect(auditVsixCompatibility({contributes:{views:{tasks:[{type:'webview'}]}}}).webviewRequired).toBe(true)
  expect(auditVsixCompatibility({contributes:{authentication:[]}}).authenticationRequired).toBe(true)
})
it('checks real files and never substitutes node for the Dev Containers CLI', async () => {
  const root=mkdtempSync(join(tmpdir(),'sx-tools-'))
  try {
    const suffix = process.platform === 'win32' ? '.exe' : ''
    for (const file of ['node','nsys','ssh']) writeFileSync(join(root,file+suffix),'',{mode:0o755})
    mkdirSync(join(root,'docker'+suffix))
    expect(toolInventory({PATH:root})).toEqual({remote:['SSH'],gpu:['Nsight Systems']})
    expect(await nativeAddonScan(root)).toBe('absent')
    expect(await nativeAddonScan(root,0)).toBe('incomplete')
    writeFileSync(join(root,'docker'+suffix,'addon.node'),'')
    expect(await nativeAddonScan(root)).toBe('found')
  } finally { rmSync(root,{recursive:true,force:true}) }
})
