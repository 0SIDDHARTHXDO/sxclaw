import { AndroidToolError, type ToolRunner } from './android-process'
import { isValidSerial, isValidPackageName, isValidActivity } from './android-device'

export interface AndroidDebugEndpoint {
  readonly port: number
  readonly pid: string
  cleanup(): Promise<void>
}

/** Owns one ADB forward for an explicitly approved, already-installed debuggable package. */
export async function prepareAndroidDebugEndpoint(input: {
  adb: string; serial: string; packageName: string; activity: string; run: ToolRunner
  assertCurrent(): Promise<void>
}): Promise<AndroidDebugEndpoint> {
  if (!isValidSerial(input.serial) || !isValidPackageName(input.packageName) || !isValidActivity(input.activity)) throw new AndroidToolError('E-ANDROID-DEBUG-TARGET', 'Select an exact valid device, package and launcher activity.')
  const adb = async (args: string[], timeout = 20_000) => {
    await input.assertCurrent()
    const result = await input.run(input.adb, ['-s', input.serial, ...args], timeout)
    await input.assertCurrent()
    if (result.exitCode !== 0) throw new AndroidToolError('E-ANDROID-DEBUG-ADB', `Android debugger preflight failed: ${result.stderr.slice(-1000)}`)
    return result.stdout.trim()
  }
  const path = await adb(['shell', 'pm', 'path', input.packageName])
  if (!/^package:/u.test(path)) throw new AndroidToolError('E-ANDROID-DEBUG-INSTALL', 'Install the verified debug APK on this device before debugging.')
  // run-as succeeds only for a debuggable package; it does not execute application code.
  await adb(['shell', 'run-as', input.packageName, 'id'])
  const previousDebugPackage = await adb(['shell', 'settings', 'get', 'global', 'debug_app'])
  if (previousDebugPackage && previousDebugPackage !== 'null') throw new AndroidToolError('E-ANDROID-DEBUG-OWNED', 'Another debug-app setting already exists on the device. Clear it explicitly before starting this session.')
  const previousResult = await input.run(input.adb, ['-s', input.serial, 'shell', 'pidof', input.packageName], 20_000)
  await input.assertCurrent()
  if (previousResult.stdout.trim()) throw new AndroidToolError('E-ANDROID-DEBUG-RUNNING', 'This app is already running. Stop it on the device before starting a new owned debug launch; SXCLAW will not force-stop it.')
  if (![0, 1].includes(previousResult.exitCode ?? -1) || previousResult.stderr.trim()) throw new AndroidToolError('E-ANDROID-DEBUG-PID', 'Could not establish whether the selected app is already running.')
  let port: number | null = null
  let configured = false
  const cleanup = async (): Promise<void> => {
    if (port !== null) await input.run(input.adb, ['-s', input.serial, 'forward', '--remove', `tcp:${port}`], 10_000).catch(() => undefined)
    if (configured) {
      const current = await input.run(input.adb, ['-s', input.serial, 'shell', 'settings', 'get', 'global', 'debug_app'], 10_000).catch(() => null)
      if (current?.exitCode === 0 && current.stdout.trim() === input.packageName) await input.run(input.adb, ['-s', input.serial, 'shell', 'am', 'clear-debug-app'], 10_000).catch(() => undefined)
    }
    port = null; configured = false
  }
  try {
    await adb(['shell', 'am', 'set-debug-app', '-w', input.packageName]); configured = true
    await adb(['shell', 'am', 'start', '-n', `${input.packageName}/${input.activity}`])
    let pid = ''
    for (let attempt = 0; attempt < 40; attempt++) {
      await input.assertCurrent()
      pid = await adb(['shell', 'pidof', input.packageName]).catch(() => '')
      if (/^\d+$/u.test(pid)) break
      await new Promise(resolve => setTimeout(resolve, 250))
    }
    if (!/^\d+$/u.test(pid)) throw new AndroidToolError('E-ANDROID-DEBUG-PID', 'The selected package did not produce one identifiable process.')
    const jdwp = await adb(['jdwp'])
    if (!jdwp.split(/\s+/u).includes(pid)) throw new AndroidToolError('E-ANDROID-DEBUG-JDWP', 'The selected process is not exposing JDWP; no debugger was attached.')
    const assigned = await adb(['forward', 'tcp:0', `jdwp:${pid}`])
    port = Number(assigned)
    if (!/^\d+$/u.test(assigned) || port < 1 || port > 65535) throw new AndroidToolError('E-ANDROID-DEBUG-PORT', 'ADB did not allocate a valid local debugger port.')
    return { port, pid, cleanup }
  } catch (error) { await cleanup(); throw error }
}
