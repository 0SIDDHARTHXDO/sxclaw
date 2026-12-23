/**
 * Android SDK, Gradle and device contracts (AND-001..020 / VAVD prerequisites).
 *
 * These shapes describe REAL probes and REAL command results. A missing tool is
 * reported as `null`/`false` plus an actionable `missing` row — never as a
 * placeholder capability. Size caps keep a hostile or broken toolchain from
 * flooding the renderer, and every installer call is bound to a server-side plan
 * plus an explicit approval flag.
 */

import { z } from 'zod'
import { dapBreakpointGroupSchema } from './ide'

export const androidDebugInputSchema = z.object({
  serial: z.string().min(1).max(64), packageName: z.string().min(1).max(255),
  project: z.string().max(500), module: z.string().max(300),
  breakpoints: z.array(dapBreakpointGroupSchema).max(64).default([])
}).strict()
export type AndroidDebugInput = z.infer<typeof androidDebugInputSchema>

const boundedString = (max: number): z.ZodString => z.string().min(1).max(max)
const pathOrNull = z.string().max(1_000).nullable()

export const androidSystemImageSchema = z.object({
  api: boundedString(40),
  tag: boundedString(40),
  abi: boundedString(40)
}).strict()

export const androidSdkLayoutSchema = z.object({
  root: boundedString(1_000),
  platforms: z.array(boundedString(60)).max(60),
  buildTools: z.array(boundedString(60)).max(60),
  cmdlineTools: z.array(boundedString(60)).max(20),
  adbPath: pathOrNull,
  sdkmanagerPath: pathOrNull,
  avdmanagerPath: pathOrNull,
  emulatorPath: pathOrNull,
  systemImages: z.array(androidSystemImageSchema).max(100),
  licenses: z.array(boundedString(120)).max(40)
}).strict()

export const androidJdkStatusSchema = z.object({
  /** JDK home MAIN composes as JAVA_HOME for Gradle when the user has not set one. */
  home: pathOrNull,
  javaPath: pathOrNull,
  javacPath: pathOrNull,
  version: z.string().max(120).nullable(),
  major: z.number().int().min(1).max(99).nullable(),
  ready: z.boolean()
}).strict()

export const androidToolchainStatusSchema = z.object({
  jdk: androidJdkStatusSchema,
  sdk: androidSdkLayoutSchema.nullable(),
  gradle: z.object({ path: pathOrNull, version: z.string().max(120).nullable() }).strict(),
  kotlin: z.object({ path: pathOrNull, version: z.string().max(120).nullable() }).strict(),
  adb: z.object({ path: pathOrNull, version: z.string().max(120).nullable() }).strict(),
  emulator: z.object({ path: pathOrNull, avds: z.array(boundedString(120)).max(100) }).strict(),
  ready: z.object({
    jdk: z.boolean(),
    sdk: z.boolean(),
    adb: z.boolean(),
    gradle: z.boolean(),
    /** Official emulator binary + one system image + one AVD (VAVD-M1/M2). */
    virtualDevice: z.boolean()
  }).strict(),
  /** Human-readable, actionable gaps. Empty means every probe succeeded. */
  missing: z.array(boundedString(300)).max(60)
}).strict()

export const androidSourceSetSchema = z.object({
  name: boundedString(80),
  kind: z.enum(['main', 'variant', 'unit-test', 'android-test', 'unknown', 'generated']),
  javaRoots: z.array(boundedString(1_024)).max(16),
  kotlinRoots: z.array(boundedString(1_024)).max(16),
  resourceRoots: z.array(boundedString(1_024)).max(16),
  assetRoots: z.array(boundedString(1_024)).max(16),
  manifests: z.array(boundedString(1_024)).max(16),
  sourceFiles: z.array(boundedString(1_024)).max(200),
  resourceFiles: z.array(boundedString(1_024)).max(200),
  assetFiles: z.array(boundedString(1_024)).max(200),
  /** Existing generated output is navigation-only, never an evaluated classpath. */
  readOnly: z.boolean()
}).strict()
export type AndroidSourceSet = z.infer<typeof androidSourceSetSchema>

export const androidModuleSummarySchema = z.object({
  /** Project-relative directory. File/root fields below are workspace-relative. */
  path: z.string().max(300),
  id: z.string().max(1_200).default(''),
  gradlePath: z.string().max(300).default(':'),
  type: z.enum(['application', 'library', 'unknown']).default('unknown'),
  buildFile: z.string().max(1_024).nullable().default(null),
  agpVersion: z.string().max(80).nullable().default(null),
  sourceSets: z.array(androidSourceSetSchema).max(32).default([]),
  manifestFiles: z.array(boundedString(1_024)).max(32).default([]),
  gradleFiles: z.array(boundedString(1_024)).max(16).default([]),
  variantState: z.enum(['static', 'unresolved']).default('unresolved'),
  variantCandidates: z.array(boundedString(80)).max(24).default([]),
  notes: z.array(boundedString(600)).max(32).default([]),
  applicationId: z.string().max(255).nullable(),
  namespace: z.string().max(255).nullable(),
  minSdk: z.number().int().min(1).max(99).nullable(),
  compileSdk: z.number().int().min(1).max(99).nullable(),
  targetSdk: z.number().int().min(1).max(99).nullable(),
  kotlin: z.boolean(),
  /** Limited literal, unflavoured static targets; never an evaluated AGP graph. */
  variants: z.array(boundedString(80)).max(24),
  launcherActivity: z.string().max(255).nullable()
}).strict()

export const androidProjectSchema = z.object({
  path: z.string().max(500),
  id: z.string().max(600).default(''),
  name: boundedString(200),
  metadata: z.literal('static').default('static'),
  notes: z.array(boundedString(600)).max(32).default([]),
  gradleFiles: z.array(boundedString(1_024)).max(16).default([]),
  wrapper: z.object({ present: z.boolean(), version: z.string().max(60).nullable() }).strict(),
  modules: z.array(androidModuleSummarySchema).max(30)
}).strict()

export const androidStatusDataSchema = z.object({
  environment: androidToolchainStatusSchema,
  projects: z.array(androidProjectSchema).max(20)
}).strict()

export const androidSdkPackageSchema = z.object({
  path: boundedString(200),
  version: z.string().max(120).nullable(),
  description: z.string().max(500).nullable(),
  installed: z.boolean()
}).strict()

export const androidSdkListDataSchema = z.object({
  sdkRoot: boundedString(1_000).nullable(),
  packages: z.array(androidSdkPackageSchema).max(500)
}).strict()

export const androidSdkPlanInputSchema = z.object({
  packages: z.array(boundedString(200)).min(1).max(10)
}).strict()

export const androidSdkPlanDataSchema = z.object({
  planId: boundedString(80),
  packages: z.array(boundedString(200)).min(1).max(10),
  commandPreview: z.string().max(2_000),
  licenseNote: z.string().max(1_000),
  licenseReview: z.array(z.object({ id: z.string().regex(/^[a-f0-9]{64}$/u), name: z.string().max(200), text: z.string().min(1).max(200_000) }).strict()).max(40).optional(),
  freeDiskBytes: z.number().int().nonnegative().nullable(),
  licenseFiles: z.array(boundedString(120)).max(20),
  sizeNote: z.string().max(1_000),
  createdAt: z.number().int().nonnegative()
}).strict()

/** `approved` is a literal: the boundary itself refuses an unapproved install. */
export const androidSdkInstallInputSchema = z.object({
  planId: boundedString(80),
  approved: z.literal(true),
  acceptedLicenseIds: z.array(z.string().regex(/^[a-f0-9]{64}$/u)).max(40).optional()
}).strict()

export const androidSdkInstallDataSchema = z.object({
  installed: z.array(boundedString(200)).max(10),
  output: z.string().max(20_000)
}).strict()

export const androidSdkCancelInputSchema = z.object({
  planId: boundedString(80)
}).strict()

export const androidSdkCancelDataSchema = z.object({
  cancelled: z.boolean()
}).strict()

export const androidDeviceSchema = z.object({
  serial: boundedString(64),
  state: z.enum(['device', 'offline', 'unauthorized', 'bootloader', 'recovery', 'sideload', 'unknown']),
  product: z.string().max(120).nullable(),
  model: z.string().max(120).nullable(),
  device: z.string().max(120).nullable(),
  transportId: z.string().max(40).nullable()
}).strict()

export const androidDevicesDataSchema = z.object({
  devices: z.array(androidDeviceSchema).max(100)
}).strict()

const variantSchema = boundedString(40).regex(/^[A-Za-z][A-Za-z0-9]{0,39}$/u)

export const androidBuildInputSchema = z.object({
  project: z.string().max(500),
  module: z.string().max(300),
  variant: variantSchema,
  action: z.enum(['assemble', 'test', 'clean', 'rebuild', 'repackage', 'lint', 'bundle', 'compose-preview', 'instrumented-test']).optional(),
  allowNetwork: z.boolean().optional()
}).strict()

export const androidDiagnosticSchema = z.object({
  severity: z.enum(['error', 'warning']),
  source: z.enum(['kotlin', 'javac', 'gradle', 'resource']),
  file: z.string().max(1_000).nullable(),
  line: z.number().int().min(0).max(10_000_000).nullable(),
  column: z.number().int().min(0).max(10_000_000).nullable(),
  message: z.string().max(2_000)
}).strict()

export const androidBuildDataSchema = z.object({
  bundle: z.object({
    path: z.string().min(1).max(1000),
    bytes: z.number().int().positive(),
    sha256: z.string().regex(/^[a-f0-9]{64}$/u),
    entries: z.number().int().positive()
  }).strict().optional(),
  previews: z.array(z.object({
    name: z.string().max(1024), png: z.string().max(2700000), reference: z.string().max(2700000).optional()
  }).strict()).max(24).optional(),
  taskRunId: z.string().max(120).optional(),
  state: z.enum(['queued', 'running', 'passed', 'failed', 'stopped']).optional(),
  durationMs: z.number().int().nonnegative().nullable().optional(),
  /** Full command line as spawned (argv only, never a shell string). */
  commandPreview: z.string().max(2_000),
  exitCode: z.number().int().nullable(),
  output: z.string().max(200_000),
  diagnostics: z.array(androidDiagnosticSchema).max(200),
  apk: z.object({
    path: z.string().max(1_000),
    bytes: z.number().int().nonnegative(),
    unsigned: z.boolean().nullable(),
    signature: z.enum(['unknown', 'verified-signed', 'verified-unsigned']).optional(),
    sha256: z.string().length(64).optional(),
    packageName: z.string().max(255).optional(),
    inspection: z.literal('aapt-badging').optional(),
    contents: z.object({
      count: z.number().int().positive().max(65534),
      sections: z.array(z.object({name: z.string().max(32), bytes: z.number().int().nonnegative()})).max(8),
      largest: z.array(z.object({name: z.string().max(250), bytes: z.number().int().nonnegative()})).max(8)
    }).optional()
  }).strict().nullable()
}).strict()

export const androidInstallApkInputSchema = z.object({
  serial: boundedString(64),
  apk: z.string().max(1_000)
}).strict()

export const androidInstallApkDataSchema = z.object({
  output: z.string().max(8_000)
}).strict()

// ADB invokes the device shell. Accept a qualified class only, never a shell expression.
export const androidTestClassSchema = z.string().max(255).regex(/^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)+(?:#[A-Za-z_]\w*)?$/)

export const androidLaunchInputSchema = z.object({
  testClass: androidTestClassSchema.optional(),
  diagnostic: z.enum(['instrumentation', 'performance']).optional(),
  serial: boundedString(64),
  packageName: z.string().max(255),
  activity: z.string().max(255).nullable()
}).strict().refine(input => input.testClass === undefined || input.diagnostic === 'instrumentation')

export const androidLaunchDataSchema = z.object({
  output: z.string().max(8_000)
}).strict()

export const androidLogcatInputSchema = z.object({
  serial: boundedString(64),
  lines: z.number().int().min(20).max(5_000)
}).strict()

export const androidLogcatDataSchema = z.object({
  output: z.string().max(200_000)
}).strict()

export type AndroidToolchainStatus = z.infer<typeof androidToolchainStatusSchema>
export type AndroidProjectSummary = z.infer<typeof androidProjectSchema>
export type AndroidSdkPackage = z.infer<typeof androidSdkPackageSchema>
export type AndroidSdkPlanData = z.infer<typeof androidSdkPlanDataSchema>
export type AndroidDevice = z.infer<typeof androidDeviceSchema>
export type AndroidDiagnostic = z.infer<typeof androidDiagnosticSchema>
export type AndroidBuildInput = z.infer<typeof androidBuildInputSchema>
export type AndroidBuildData = z.infer<typeof androidBuildDataSchema>
export type AndroidSdkPlanInput = z.infer<typeof androidSdkPlanInputSchema>
export type AndroidSdkInstallInput = z.infer<typeof androidSdkInstallInputSchema>
export type AndroidInstallApkInput = z.infer<typeof androidInstallApkInputSchema>
export type AndroidLaunchInput = z.infer<typeof androidLaunchInputSchema>
export type AndroidLogcatInput = z.infer<typeof androidLogcatInputSchema>
