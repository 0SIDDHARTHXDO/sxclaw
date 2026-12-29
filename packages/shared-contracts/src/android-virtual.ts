/**
 * Virtual Android Phone contracts (VAVD-001..012).
 *
 * Strict schemas for real host diagnostics, AVD registrations, managed emulator
 * state, screenshots and the Flutter run session. Approval/confirmation are
 * literals at the IPC boundary, so an unapproved create or unconfirmed delete
 * cannot be expressed. Nothing here represents a device that does not exist.
 */

import { androidTestClassSchema } from './android'
import { z } from 'zod'

const text = (max: number): z.ZodString => z.string().min(1).max(max)
const pathOrNull = z.string().max(1_000).nullable()

export const androidHostReportSchema = z.object({
  platform: z.enum(['win32', 'darwin', 'linux', 'other']),
  arch: text(20),
  cpuModel: z.string().max(300).nullable(),
  cpuCount: z.number().int().min(1).max(1_024),
  memory: z.object({
    totalBytes: z.number().int().nonnegative(),
    availableBytes: z.number().int().nonnegative(),
    minimumBytes: z.number().int().positive(),
    sufficient: z.boolean()
  }).strict(),
  disk: z.object({
    path: pathOrNull,
    freeBytes: z.number().int().nonnegative().nullable(),
    recommendedBytes: z.number().int().positive(),
    sufficient: z.boolean().nullable()
  }).strict(),
  hypervisor: z.object({
    present: z.boolean().nullable(),
    firmwareVirtualization: z.boolean().nullable(),
    slat: z.boolean().nullable(),
    backend: z.enum(['whpx', 'hyperv', 'aehd', 'haxm', 'kvm', 'hvf', 'unknown', 'none']),
    verified: z.boolean(),
    detail: text(2_000)
  }).strict(),
  graphics: z.object({
    adapters: z.array(text(300)).max(20),
    accelCheck: z.string().max(2_000).nullable(),
    accelOk: z.boolean().nullable()
  }).strict(),
  issues: z.array(text(1_000)).max(30),
  checkedAt: z.number().int().nonnegative()
}).strict()

export const androidAvdSchema = z.object({
  name: text(64),
  path: pathOrNull,
  target: z.string().max(200).nullable(),
  basedOn: z.string().max(300).nullable(),
  tag: z.string().max(100).nullable(),
  abi: z.string().max(100).nullable(),
  device: z.string().max(100).nullable(),
  registered: z.boolean(),
  broken: z.boolean(),
  sizeBytes: z.number().int().nonnegative().nullable()
}).strict()

export const androidDeviceProfileSchema = z.object({
  id: text(100),
  name: text(200),
  oem: z.string().max(100).nullable(),
  tag: z.string().max(100).nullable(),
  pixel: z.boolean()
}).strict()

export const androidVirtualSystemImageSchema = z.object({
  id: text(200),
  api: text(40),
  tag: text(60),
  abi: text(40),
  kind: z.enum(['google_apis', 'google_apis_playstore', 'default', 'other']),
  installed: z.boolean(),
  compatible: z.boolean(),
  bytes: z.number().int().nonnegative().nullable(),
  license: z.enum(['play', 'sdk', 'unknown'])
}).strict()

export const managedEmulatorSchema = z.object({
  avd: text(64),
  embedded: z.boolean().optional(),
  serial: text(40),
  port: z.number().int().min(5_554).max(5_682),
  phase: z.enum(['starting', 'booting', 'running', 'stopping', 'stopped', 'crashed', 'failed']),
  pid: z.number().int().positive().nullable().optional(),
  startedAt: z.number().int().nonnegative(),
  bootedAt: z.number().int().nonnegative().nullable(),
  stoppedAt: z.number().int().nonnegative().nullable(),
  exitCode: z.number().int().nullable(),
  error: z.string().max(4_000).nullable(),
  outputTail: z.string().max(8_000)
}).strict()

export const androidVirtualStatusDataSchema = z.object({
  host: androidHostReportSchema,
  avds: z.array(androidAvdSchema).max(100),
  profiles: z.array(androidDeviceProfileSchema).max(200),
  images: z.array(androidVirtualSystemImageSchema).max(200),
  emulators: z.array(managedEmulatorSchema).max(32),
  disk: z.object({
    totalBytes: z.number().int().nonnegative(),
    freeBytes: z.number().int().nonnegative().nullable(),
    avdRoot: text(1_000)
  }).strict(),
  tools: z.object({
    avdmanager: z.boolean(),
    emulator: z.boolean(),
    adb: z.boolean(),
    flutter: z.boolean()
  }).strict(),
  warnings: z.array(text(2_000)).max(20),
  checkedAt: z.number().int().nonnegative()
}).strict()

export const androidAvdCreateInputSchema = z.object({
  name: text(64).regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u),
  imageId: text(200),
  deviceId: text(100),
  approved: z.literal(true)
}).strict()

export const androidAvdDeleteInputSchema = z.object({
  name: text(64),
  confirmed: z.literal(true)
}).strict()

export const androidAvdDeleteDataSchema = z.object({
  name: text(64),
  removed: z.boolean()
}).strict()

export const androidEmulatorInputSchema = z.object({
  embedded: z.boolean().optional(),
  avd: text(64).regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u)
}).strict()

export const androidEmulatorStopDataSchema = z.object({
  stopped: z.boolean()
}).strict()

const emulatorApp = {
  serial: z.string().regex(/^emulator-[0-9]{4,5}$/u),
  packageName: z.string().max(180).regex(/^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/u)
}
export const androidProfileInputSchema = z.object({
  ...emulatorApp, serial:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/u)
}).strict()
export const androidPairInputSchema = z.object(emulatorApp).strict().extend({
  comparison: emulatorApp.serial, testClass: androidTestClassSchema.optional()
}).refine(input=>input.serial !== input.comparison)
export type AndroidPairInput = z.infer<typeof androidPairInputSchema>
export const androidPairReportSchema = z.object({
  serial: emulatorApp.serial, passed: z.boolean(), output: z.string().max(6000), durationMs:z.number().int().nonnegative()
}).strict()
export type AndroidPairReport = z.infer<typeof androidPairReportSchema>

const measured = z.number().finite().nonnegative().nullable()
export const androidProfileDataSchema = androidProfileInputSchema.extend({
  pid:z.number().int().positive(), capturedAt:z.number().int().nonnegative(),
  cpu:measured, pss:measured, rss:measured, javaHeap:measured, nativeHeap:measured,
  p50:measured.optional(), p99:measured.optional(), missedVsync:measured.optional(),
  slowUi:measured.optional(), slowDraw:measured.optional(),
  graphics:measured, frames:measured, janky:measured, p95:measured,
  battery:z.object({
    level:measured, plugged:z.boolean().nullable(), uid:measured, epoch:measured,
    dischargeMs:measured, usedMah:measured, foregroundMs:measured, cpuMs:measured
  }).strict()
})
export type AndroidProfile = z.infer<typeof androidProfileDataSchema>
export type AndroidProfileInput = z.infer<typeof androidProfileInputSchema>

const point = z.object({ x: z.number().int().min(0).max(16383), y: z.number().int().min(0).max(16383) }).strict()
export const androidInteractInputSchema = z.discriminatedUnion('action', [
  z.object({ serial: emulatorApp.serial, action: z.literal('layout'), avd: androidEmulatorInputSchema.shape.avd,
    compiled:z.object({native:z.boolean().optional(),useBuffer:z.boolean().optional(),layout:z.string().regex(/^[a-z][a-z0-9_]{0,99}$/u),theme:z.string().regex(/^[a-zA-Z0-9_.]{0,128}$/u)}).strict().optional(),
    xml: z.string().min(1).max(300000), wide: z.boolean(), night: z.boolean() }).strict(),
  z.object({serial:emulatorApp.serial,action:z.literal('phone'),avd:androidEmulatorInputSchema.shape.avd,
    command:z.enum(['home','back','recent','store','install','enter','delete'])}).strict(),
  z.object({serial:emulatorApp.serial,action:z.literal('touch'),avd:androidEmulatorInputSchema.shape.avd,
    start:point,end:point,width:z.number().int().positive().max(16384),height:z.number().int().positive().max(16384)}).strict(),
  z.object({ ...emulatorApp, action:z.literal('compose'), component:z.string().max(300).regex(/^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*){2,}$/u) }).strict(),
  z.object({ ...emulatorApp, action:z.literal('inspect') }).strict(),
  z.object({ ...emulatorApp, action:z.literal('launch') }).strict(),
  z.object({ ...emulatorApp, action:z.literal('gesture'), start:point, end:point,
    width:z.number().int().positive().max(16384), height:z.number().int().positive().max(16384) }).strict()
])
export type AndroidInteractInput = z.infer<typeof androidInteractInputSchema>

export const androidScreenshotInputSchema = z.object({
  serial: text(64)
}).strict()

const layoutSize = z.number().int().positive().max(16384)
export const androidViewTreeSchema = z.object({
  packageName: emulatorApp.packageName,
  width: layoutSize, height: layoutSize, density: z.number().int().min(72).max(2000).nullable(),
  nodes: z.array(z.object({
    parent: z.number().int().min(-1).max(999), depth: z.number().int().min(0).max(64),
    id: z.string().max(256), role: z.string().max(160), label: z.string().max(180),
    left: point.shape.x, top: point.shape.y, right: layoutSize, bottom: layoutSize,
    clickable: z.boolean(), enabled: z.boolean(), unlabelled: z.boolean()
  }).strict()).min(1).max(1000)
}).strict()
export type AndroidViewTree = z.infer<typeof androidViewTreeSchema>

export const androidScreenshotDataSchema = z.object({
  layout: androidViewTreeSchema.optional(),
  mime: z.literal('image/png'),
  base64: z.string().max(17_000_000),
  bytes: z.number().int().positive().max(12 * 1024 * 1024),
  capturedAt: z.number().int().nonnegative()
}).strict()

export const flutterDeviceSchema = z.object({
  id: text(120),
  name: text(200),
  targetPlatform: z.string().max(100).nullable(),
  emulator: z.boolean(),
  sdk: z.string().max(200).nullable(),
  supported: z.boolean(),
  hotReload: z.boolean(),
  hotRestart: z.boolean()
}).strict()

export const flutterStatusDataSchema = z.object({
  available: z.boolean(),
  version: z.string().max(120).nullable(),
  devices: z.array(flutterDeviceSchema).max(50),
  message: z.string().max(2_000).nullable()
}).strict()

export const flutterRunInputSchema = z.object({
  project: z.string().max(500).refine((value) => !value.startsWith('/') && !value.replaceAll('\\', '/').split('/').includes('..'), 'project must be workspace-relative'),
  target: text(500).refine((value) => !value.startsWith('/') && !value.replaceAll('\\', '/').split('/').includes('..'), 'target must be project-relative'),
  deviceId: text(120)
}).strict()

export const flutterRunEventSchema = z.object({
  at: z.number().int().nonnegative(),
  kind: text(80),
  message: z.string().max(1_000)
}).strict()

export const flutterRunStateSchema = z.object({
  phase: z.enum(['idle', 'starting', 'started', 'stopping', 'stopped', 'failed']),
  project: z.string().max(500),
  target: text(500),
  deviceId: text(120),
  appId: z.string().max(120).nullable(),
  pid: z.number().int().positive().nullable().optional(),
  debugPort: z.number().int().min(1).max(65_535).nullable(),
  wsUri: z.string().max(2_000).nullable(),
  events: z.array(flutterRunEventSchema).max(120),
  error: z.string().max(4_000).nullable()
}).strict()

export const flutterCommandInputSchema = z.object({
  command: z.enum(['hot-reload', 'hot-restart', 'stop'])
}).strict()

export const flutterCommandDataSchema = z.object({
  code: z.number().int(),
  message: z.string().max(2_000)
}).strict()

export type AndroidVirtualStatusData = z.infer<typeof androidVirtualStatusDataSchema>
export type AndroidAvdCreateInput = z.infer<typeof androidAvdCreateInputSchema>
export type AndroidAvdDeleteInput = z.infer<typeof androidAvdDeleteInputSchema>
export type AndroidEmulatorInput = z.infer<typeof androidEmulatorInputSchema>
export type AndroidScreenshotInput = z.infer<typeof androidScreenshotInputSchema>
export type FlutterRunInput = z.infer<typeof flutterRunInputSchema>
export type FlutterCommandInput = z.infer<typeof flutterCommandInputSchema>
export type FlutterRunState = z.infer<typeof flutterRunStateSchema>
export type FlutterStatusData = z.infer<typeof flutterStatusDataSchema>
