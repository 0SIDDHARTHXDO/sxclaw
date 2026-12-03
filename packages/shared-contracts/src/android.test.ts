import { describe, expect, it } from 'vitest'
import {
  androidBuildInputSchema,
  androidSdkInstallInputSchema,
  androidSdkPlanInputSchema,
  androidStatusDataSchema,
  androidProjectSchema,
  androidToolchainStatusSchema
} from './android'

const baseStatus = {
  jdk: { home: null, javaPath: null, javacPath: null, version: null, major: null, ready: false },
  sdk: null,
  gradle: { path: null, version: null },
  kotlin: { path: null, version: null },
  adb: { path: null, version: null },
  emulator: { path: null, avds: [] },
  ready: { jdk: false, sdk: false, adb: false, gradle: false, virtualDevice: false },
  missing: ['JDK: install a JDK 17+.']
}

describe('Android contracts', () => {
  it('accepts a truthful all-missing toolchain report', () => {
    expect(androidToolchainStatusSchema.parse(baseStatus)).toEqual(baseStatus)
    expect(androidStatusDataSchema.parse({ environment: baseStatus, projects: [] })).toBeTruthy()
  })

  it('refuses to describe an SDK layout without a root', () => {
    expect(() => androidToolchainStatusSchema.parse({
      ...baseStatus,
      sdk: { platforms: [], buildTools: [], cmdlineTools: [], adbPath: null, sdkmanagerPath: null, avdmanagerPath: null, emulatorPath: null, systemImages: [], licenses: [] }
    })).toThrow()
  })

  it('requires explicit approval for an SDK install at the boundary', () => {
    expect(() => androidSdkInstallInputSchema.parse({ planId: 'plan-1', approved: false })).toThrow()
    expect(androidSdkInstallInputSchema.parse({ planId: 'plan-1', approved: true })).toEqual({ planId: 'plan-1', approved: true })
    expect(() => androidSdkInstallInputSchema.parse({ planId: 'plan-1' })).toThrow()
  })

  it('bounds install plans to ten validated package rows', () => {
    expect(androidSdkPlanInputSchema.parse({ packages: ['platforms;android-35'] })).toEqual({ packages: ['platforms;android-35'] })
    expect(() => androidSdkPlanInputSchema.parse({ packages: [] })).toThrow()
    expect(() => androidSdkPlanInputSchema.parse({ packages: Array.from({ length: 11 }, (_value, index) => `p${index}`) })).toThrow()
  })

  it('hydrates legacy project metadata as unresolved rather than inventing a module type', () => {
    const module = { path: 'app', applicationId: null, namespace: null, minSdk: null, compileSdk: null, targetSdk: null, kotlin: false, variants: [], launcherActivity: null }
    const project = androidProjectSchema.parse({ path: '', name: 'Android', wrapper: { present: false, version: null }, modules: [module] })
    expect(project.metadata).toBe('static')
    expect(project.modules[0]).toMatchObject({ type: 'unknown', variantState: 'unresolved', sourceSets: [], notes: [] })
    expect(() => androidProjectSchema.parse({ ...project, modules: Array.from({ length: 31 }, () => module) })).toThrow()
  })
  it('rejects a variant that could never be a Gradle task suffix', () => {
    expect(() => androidBuildInputSchema.parse({ project: '', module: 'app', variant: 'debug; rm -rf /' })).toThrow()
    expect(androidBuildInputSchema.parse({ project: '', module: 'app', variant: 'freeDebug' })).toEqual({ project: '', module: 'app', variant: 'freeDebug' })
  })
})
