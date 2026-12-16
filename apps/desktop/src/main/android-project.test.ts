/**
 * Android project model tests (Gradle DSL, variants, manifest, APK outputs).
 * Pure/static parsing over real temp files; real Gradle evaluation is gated.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  androidVariants,
  discoverAndroidProjects,
  parseAndroidManifest,
  parseGradleIncludes,
  parseGradleModel,
  parseGradleWrapperProperties,
  parseRootProjectName,
  readAndroidProject,
  resolveAndroidApk
} from './android-project'

const roots: string[] = []

const workspace = (): string => {
  const root = mkdtempSync(join(tmpdir(), 'sxclaw-android-proj-'))
  roots.push(root)
  return root
}

const file = (root: string, relativePath: string, content = ''): string => {
  const absolute = join(root, ...relativePath.split('/'))
  mkdirSync(join(absolute, '..'), { recursive: true })
  writeFileSync(absolute, content)
  return absolute
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

const KOTLIN_BUILD = `
plugins {
  id("com.android.application")
  id("org.jetbrains.kotlin.android")
}

android {
  namespace = "com.example.demo"
  compileSdk = 35

  defaultConfig {
    applicationId = "com.example.demo"
    minSdk = 24
    targetSdk = 35
    versionCode = 1
    versionName = "1.0"
  }

  buildTypes {
    getByName("release") { isMinifyEnabled = false }
    create("staging") { isDebuggable = true }
  }

  flavorDimensions += "tier"
  productFlavors {
    create("free") { dimension = "tier" }
    create("paid") { dimension = "tier" }
  }
}
`

const MANIFEST = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
  <application android:label="Demo">
    <activity android:name=".MainActivity" android:exported="true">
      <intent-filter>
        <action android:name="android.intent.action.MAIN" />
        <category android:name="android.intent.category.LAUNCHER" />
      </intent-filter>
    </activity>
  </application>
</manifest>
`

describe('Gradle model', () => {
  it('reads a Kotlin DSL app with flavours, extra build types and variants', () => {
    const model = parseGradleModel(KOTLIN_BUILD)
    expect(model).toMatchObject({
      isAndroid: true,
      application: true,
      library: false,
      kotlin: true,
      namespace: 'com.example.demo',
      applicationId: 'com.example.demo',
      compileSdk: 35,
      minSdk: 24,
      targetSdk: 35,
      buildTypes: ['release', 'staging'],
      productFlavors: ['free', 'paid'],
      flavorDimensions: ['tier']
    })
    expect(model.variantState).toBe('static')
    expect(model.variants).toEqual(model.variantCandidates)
    expect(model.variantCandidates).toEqual(['freeDebug', 'freeRelease', 'freeStaging', 'paidDebug', 'paidRelease', 'paidStaging'])
  })

  it('reads a Groovy library with buildTypes and the default variants', () => {
    const model = parseGradleModel(`
plugins { id 'com.android.library' }
android {
  namespace 'com.example.lib'
  compileSdkVersion 34
  defaultConfig { minSdkVersion 21; targetSdkVersion 34 }
  buildTypes {
    debug { }
    release { minifyEnabled true }
  }
}
`)
    expect(model).toMatchObject({ library: true, application: false, namespace: 'com.example.lib', compileSdk: 34, minSdk: 21, targetSdk: 34 })
    expect(model.buildTypes).toEqual(['debug', 'release'])
    expect(model.variants).toEqual(['debug', 'release'])
    expect(model.isAndroid).toBe(true)
  })

  it('orders Groovy flavors by dimension and keeps suffixed IDs unknown until inspection', () => {
    const model = parseGradleModel(`plugins { id 'com.android.application' }
      android {
        defaultConfig { applicationId 'org.example.shop' }
        flavorDimensions 'tier', 'zone'
        productFlavors {
          north { dimension 'zone' }
          free { dimension 'tier'; applicationIdSuffix '.free' }
          pro { dimension 'tier' }
        }
      }`)
    expect(model.variants).toEqual(['freeNorthDebug','freeNorthRelease','proNorthDebug','proNorthRelease'])
    expect(model.applicationId).toBeNull()
  })

  it.each([
    'flavorDimensions += "tier" + suffix',
    'flavorDimensions += listOf("tier", "tier")',
    'flavorDimensions += listOf("tier", "undeclared")',
    'flavorDimensions += "other"',
    'flavorDimensions += "tier"; flavorDimensions += "tier"',
    'flavorDimensions += "tier"; variantFilter { ignore = true }',
    'flavorDimensions += "tier"; productFlavors { create("more") { dimension = "tier" } }'
  ])('keeps ambiguous Gradle dimensions unresolved for %s', declaration => {
    expect(parseGradleModel(KOTLIN_BUILD.replace('flavorDimensions += "tier"', declaration)))
      .toMatchObject({variantState:'unresolved', variants:[]})
  })

  it('rejects malformed, filtered and oversized matrices without offering partial tasks', () => {
    for (const replacement of [
      'create("free") { dimension = "tier" }',
      'create("paid") { dimension = provider.get() }',
      'create("paid") { dimension = "tier"; dimension = "other" }',
      'create("paid") { dimension = "tier"; if (enabled) { clear() } }',
      Array.from({length:9}, (_,i) => 'create("plan'+i+'") { dimension = "tier" }').join('\n')
    ]) {
      expect(parseGradleModel(KOTLIN_BUILD.replace('create("paid") { dimension = "tier" }', replacement)))
        .toMatchObject({variantState:'unresolved', variants:[]})
    }
  })

  it('does not treat a JVM-only Gradle file as Android', () => {
    expect(parseGradleModel("plugins { id 'java' }").isAndroid).toBe(false)
    expect(parseGradleModel("plugins { kotlin(\"jvm\") version \"2.0.0\" }").isAndroid).toBe(false)
  })

  it('ignores commented Android plugin ids', () => {
    const model = parseGradleModel("// plugins { id 'com.android.application' }\nplugins { id 'java' }")
    expect(model.isAndroid).toBe(false)
  })

  it('caps and dedupes variants', () => {
    expect(androidVariants(['debug', 'release'], [])).toEqual(['debug', 'release'])
    expect(androidVariants([], ['a', 'b'])).toEqual(['aDebug', 'aRelease', 'bDebug', 'bRelease'])
  })
})

describe('manifest, includes and wrapper', () => {
  it('reads the package and resolves a relative launcher activity', () => {
    expect(parseAndroidManifest(MANIFEST, 'com.example.demo')).toEqual({
      packageName: 'com.example.demo',
      launcherActivity: 'com.example.demo.MainActivity'
    })
    const declared = parseAndroidManifest(MANIFEST.replace('<manifest ', '<manifest package="org.example" '), 'ignored')
    expect(declared.packageName).toBe('org.example')
    expect(declared.launcherActivity).toBe('org.example.MainActivity')
  })

  it('returns null for a missing launcher activity instead of guessing', () => {
    expect(parseAndroidManifest('<manifest><application/></manifest>', 'com.x')).toEqual({ packageName: 'com.x', launcherActivity: null })
  })

  it('parses includes in Kotlin and Groovy spelling', () => {
    expect(parseGradleIncludes('include(":app", ":core")')).toEqual(['app', 'core'])
    expect(parseGradleIncludes("include ':app'\ninclude ':lib'")).toEqual(['app', 'lib'])
  })

  it('reads the root project name and wrapper version', () => {
    expect(parseRootProjectName('rootProject.name = "DemoApp"')).toBe('DemoApp')
    expect(parseGradleWrapperProperties('distributionUrl=https\\://services.gradle.org/distributions/gradle-8.9-all.zip')).toBe('8.9')
  })
})

describe('project discovery', () => {
  const fixture = (): string => {
    const root = workspace()
    file(root, 'settings.gradle.kts', [
      'pluginManagement { repositories { google(); mavenCentral(); gradlePluginPortal() } }',
      'dependencyResolutionManagement { repositories { google(); mavenCentral() } }',
      'rootProject.name = "DemoApp"',
      'include(":app")',
      ''
    ].join('\n'))
    file(root, 'app/build.gradle.kts', KOTLIN_BUILD)
    file(root, 'app/src/main/AndroidManifest.xml', MANIFEST)
    file(root, 'gradlew', '#!/bin/sh\n')
    file(root, 'gradle/wrapper/gradle-wrapper.properties', 'distributionUrl=https\\://services.gradle.org/distributions/gradle-8.9-bin.zip\n')
    return root
  }

  it('discovers the Android project and reads its modules, manifest and wrapper', () => {
    const root = fixture()
    expect(discoverAndroidProjects(root)).toEqual([''])
    const project = readAndroidProject(root, '')
    expect(project?.name).toBe('DemoApp')
    expect(project?.wrapper).toEqual({ present: true, version: '8.9' })
    expect(project?.modules).toHaveLength(1)
    const module = project?.modules[0]
    expect(module?.path).toBe('app')
    expect(module?.model.variants).toEqual(module?.model.variantCandidates)
    expect(module?.model.variantState).toBe('static')
    expect(module?.model.variantCandidates).toEqual(['freeDebug', 'freeRelease', 'freeStaging', 'paidDebug', 'paidRelease', 'paidStaging'])
    expect(module?.manifest.launcherActivity).toBe('com.example.demo.MainActivity')
  })

  it('ignores a JVM-only Gradle project and finds a nested Android project', () => {
    const root = workspace()
    file(root, 'settings.gradle.kts', 'rootProject.name = "jvm"\ninclude(":core")')
    file(root, 'core/build.gradle.kts', "plugins { kotlin(\"jvm\") version \"2.0.0\" }")
    expect(discoverAndroidProjects(root)).toEqual([])
    file(root, 'android/settings.gradle.kts', 'rootProject.name = "mobile"\ninclude(":app")')
    file(root, 'android/app/build.gradle.kts', KOTLIN_BUILD)
    file(root, 'android/app/src/main/AndroidManifest.xml', MANIFEST)
    expect(discoverAndroidProjects(root)).toEqual(['android'])
    expect(readAndroidProject(root, 'android')?.name).toBe('mobile')
  })

  it('refuses an escaping project path', () => {
    const root = fixture()
    expect(readAndroidProject(root, '../outside')).toBeNull()
  })
})

describe('APK resolution', () => {
  const apkFixture = (): string => {
    const root = workspace()
    file(root, 'app/build/outputs/apk/debug/app-debug.apk', 'SIGNED')
    file(root, 'app/build/outputs/apk/debug/app-debug-unsigned.apk', 'UNSIGNED')
    file(root, 'app/build/outputs/apk/debug/app-debug-androidTest.apk', 'TEST')
    return root
  }

  it('selects the signed APK and excludes the test APK', () => {
    const root = apkFixture()
    expect(resolveAndroidApk({ workspaceRoot: root, project: '', module: 'app', variant: 'debug' })).toMatchObject({
      ok: true,
      apk: 'app/build/outputs/apk/debug/app-debug.apk',
      unsigned: false
    })
  })

  it('reports a missing variant output with the expected folder', () => {
    const root = apkFixture()
    const resolution = resolveAndroidApk({ workspaceRoot: root, project: '', module: 'app', variant: 'release' })
    expect(resolution.ok).toBe(false)
    if (resolution.ok) return
    expect(resolution.code).toBe('E-ANDROID-NO-APK')
    expect(resolution.message).toContain('app/build/outputs/apk/release')
  })

  it('refuses an invalid variant or escaping module', () => {
    const root = apkFixture()
    expect(resolveAndroidApk({ workspaceRoot: root, project: '', module: 'app', variant: '../debug' })).toMatchObject({ ok: false, code: 'E-ANDROID-INVALID' })
    expect(resolveAndroidApk({ workspaceRoot: root, project: '', module: '../app', variant: 'debug' })).toMatchObject({ ok: false, code: 'E-ANDROID-INVALID' })
  })
})
