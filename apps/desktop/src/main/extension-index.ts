import { setTimeout as delay } from 'node:timers/promises'

// The workbench CLI writes extensions.json in a separate process. Reopen
// the file on every attempt so an atomic replacement is visible too.
export async function extensionIndex(read: () => Promise<string>): Promise<unknown> {
  for (const wait of [0, 40, 100, 250, 500]) {
    if (wait) await delay(wait)
    try {
      const index: unknown = JSON.parse((await read()).replace(/^\uFEFF/u, ''))
      if (Array.isArray(index)) return index
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code === 'ENOENT') return []
      if (!(error instanceof SyntaxError) && code !== 'EBUSY') throw error
    }
  }
  throw new Error('The extension list could not be read. Finish installing packages and refresh Extension tools.')
}
