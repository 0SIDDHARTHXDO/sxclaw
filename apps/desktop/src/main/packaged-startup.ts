import { join } from 'node:path'

// A first launch immediately after an upgrade can transiently fail to read
// the local document. Never retry a cancelled navigation or a missing file.
export async function loadPackagedRenderer(
  load: () => Promise<void>,
  canRetry: () => boolean,
  onRetry: (attempt: number) => void
): Promise<void> {
  const delays = [300, 1100]
  for (let attempt = 0; ; attempt++) {
    try {
      await load()
      return
    } catch (error) {
      const failure = error as { code?: string; errno?: number; message?: string } | null
      const transient = failure?.code !== undefined
        ? failure.code === 'ERR_FAILED'
        : failure?.errno !== undefined
          ? failure.errno === -2
          : failure?.message?.startsWith('ERR_FAILED (-2) loading ')
      const delay = delays[attempt]
      if (!transient || delay === undefined) throw error
      if (!canRetry()) return
      await new Promise<void>((resolve) => setTimeout(resolve, delay))
      if (!canRetry()) return
      onRetry(attempt + 1)
    }
  }
}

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
