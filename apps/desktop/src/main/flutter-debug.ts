/**
 * Flutter/Dart DAP launch configuration (VAVD-M5 / M12).
 *
 * Flutter's official adapter (`flutter debug-adapter`) runs the app itself:
 * it builds `flutter run --machine`, connects to the Dart VM service and
 * implements breakpoints, stepping, scopes/variables and evaluate. This module
 * only builds the DAP `launch` arguments it documents:
 *
 *  - `program`   -> flutter `--target` (the Dart entry point)
 *  - `cwd`       -> the Flutter project directory
 *  - `toolArgs`  -> extra flutter-tool args; `-d <serial>` targets EXACTLY one
 *                   device (virtual or physical)
 *  - `args`      -> arguments passed to the Dart program
 *
 * Hot reload/restart are the adapter's own `hotReload`/`hotRestart` custom
 * requests. Nothing here is evidence that the adapter or the VM service works:
 * the real acceptance test remains environment-gated.
 */

export const FLUTTER_ADAPTER_ID = 'flutter-debug-adapter'
export const FLUTTER_ADAPTER_DAP_ID = 'flutter'

export interface FlutterLaunchConfigInput {
  readonly program: string
  readonly cwd: string
  readonly deviceId: string
  readonly args: readonly string[]
  readonly stopOnEntry: boolean
}

/** The exact launch request body for Flutter's official DAP adapter. */
export function flutterLaunchConfig(input: FlutterLaunchConfigInput): Record<string, unknown> {
  return {
    type: 'dart',
    request: 'launch',
    name: 'SXCLAW Flutter',
    program: input.program,
    cwd: input.cwd,
    noDebug: false,
    stopOnEntry: input.stopOnEntry,
    // `flutter_adapter.dart` passes user tool args to `flutter run --machine`
    // before `--target`, so `-d <serial>` deterministically selects the device.
    toolArgs: ['-d', input.deviceId],
    args: [...input.args],
    // Forward daemon logs into the DAP output stream for the Debug Console.
    sendLogsToClient: true
  }
}

export type FlutterCustomCommand = 'hotReload' | 'hotRestart'

/** Custom request bodies are empty: the adapter tracks its own appId. */
export function flutterCustomRequest(command: FlutterCustomCommand): { command: string; args: Record<string, never> } {
  return { command, args: {} }
}
