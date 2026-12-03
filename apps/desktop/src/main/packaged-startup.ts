import { join } from 'node:path'

export interface RendererLocationOptions {
  readonly isPackaged: boolean
  readonly directory: string
  readonly environment: Readonly<Record<string, string | undefined>>
}

export function rendererLocation({ isPackaged, directory, environment }: RendererLocationOptions): { url: string } | { file: string } {
  if (!isPackaged && environment.ELECTRON_RENDERER_URL) {
    return { url: environment.ELECTRON_RENDERER_URL }
  }
  const testPath = !isPackaged && environment.OPENASSIST_E2E === '1'
    ? environment.OPENASSIST_E2E_RENDERER_PATH
    : undefined
  return { file: testPath ?? join(directory, '../renderer/index.html') }
}

export function shouldRegisterAuthProtocol(
  isPackaged: boolean,
  platform: NodeJS.Platform,
  /** True when the OS already points `axiom://` at SOME handler. */
  hasExistingHandler = false,
  explicitlyRequested = false
): boolean {
  // Installers own normal registration. A dev/unpacked launch must preserve both
  // absent and existing handlers; auth can use the existing loopback callback.
  return explicitlyRequested && !hasExistingHandler && (isPackaged || platform === 'win32')
}
