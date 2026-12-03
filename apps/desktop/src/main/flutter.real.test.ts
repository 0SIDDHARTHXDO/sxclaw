/**
 * REAL Flutter toolchain discovery (VAVD-M5 groundwork), environment-gated.
 *
 * With a Flutter SDK on PATH this runs the real `flutter --version` and
 * `flutter devices --machine` and prints the parsed devices. It does NOT start
 * an app, hot reload or debug; the gated Playwright journey owns that and M12 is
 * not complete until it passes on the managed emulator. On this host the test
 * is SKIPPED because Flutter is not installed.
 */

import { describe, expect, it } from 'vitest'
import { FlutterDiscoveryService } from './flutter'
import { envToolRunner } from './android-process'
import { resolveExecutable } from '@openassist/computer-use'

const flutterPath = process.env.SXCLAW_REAL_FLUTTER_ACCEPTANCE === '1' ? resolveExecutable('flutter', { workspaceRoot: null, env: Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined)) }) : null

describe.skipIf(flutterPath === null)('REAL Flutter discovery (gated)', () => {
  it('reports a real version and parses the real device list', async () => {
    const service = new FlutterDiscoveryService({
      flutterPath,
      environment: { ...process.env },
      run: envToolRunner(() => undefined)
    })
    const status = await service.status()
    console.log(`FLUTTER_STATUS ${JSON.stringify(status)}`)
    expect(status.available).toBe(true)
    expect(status.version).not.toBeNull()
    expect(status.message).toBeNull()
  }, 180_000)
})
