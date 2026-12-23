import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { commandSpec, AndroidToolError } from './android-process'
import { StringDecoder } from 'node:string_decoder'
import { terminateProcessTree } from './process-utils'

export interface AndroidLicenseText { id: string; name: string; text: string }
const MAX_OUTPUT = 2 * 1024 * 1024

/** sdkmanager remains the licence authority; we never synthesize files in sdk/licenses. */
export async function runAndroidLicenseReview(input: {
  file: string; environment: NodeJS.ProcessEnv; cwd: string; signal: AbortSignal
  accepted?: readonly AndroidLicenseText[]
  /** Other pending agreements seen in the same review. Replay an explicit no. */
  declined?: readonly AndroidLicenseText[]
  assertCurrent(): void
}): Promise<AndroidLicenseText[]> {
  input.signal.throwIfAborted(); input.assertCurrent()
  const spec = commandSpec(input.file, ['--licenses'])
  return new Promise((resolve, reject) => {
    const child = spawn(spec.command, [...spec.args], { cwd: input.cwd, env: input.environment, windowsHide: true, windowsVerbatimArguments: spec.verbatim, stdio: ['pipe', 'pipe', 'pipe'] })
    let output = ''
    let received = 0
    let pending = ''
    let failure: Error | null = null
    const licenses: AndroidLicenseText[] = []
    const stdoutDecoder = new StringDecoder('utf8')
    const stderrDecoder = new StringDecoder('utf8')
    const fail = (error: Error): void => {
      if (failure) return
      failure = error
      child.stdin.destroy()
      if (child.pid) void terminateProcessTree(child.pid).catch(() => undefined)
    }
    const abort = (): void => fail(new AndroidToolError('E-ANDROID-LICENSE-CANCELLED', 'Licence review was cancelled.'))
    const timer = setTimeout(() => fail(new AndroidToolError('E-ANDROID-LICENSE-TIMEOUT', 'sdkmanager licence review timed out.')), 120_000)
    timer.unref?.()
    input.signal.addEventListener('abort', abort, { once: true })
    child.stdin.on('error', error => { if (!failure && (error as NodeJS.ErrnoException).code !== 'EPIPE') fail(new AndroidToolError('E-ANDROID-LICENSE-IO', 'Could not answer the sdkmanager licence prompt.')) })
    const consume = (chunk: Buffer, decoder: StringDecoder): void => {
      if (failure) return
      received += chunk.length
      if (received > MAX_OUTPUT) { fail(new AndroidToolError('E-ANDROID-LICENSE-SIZE', 'sdkmanager licence output exceeded its review limit.')); return }
      const text = decoder.write(chunk).replace(/\u001b\[[0-9;]*[A-Za-z]/gu, '').replace(/\r/g, '')
      output += text; pending += text
      try {
        input.assertCurrent(); input.signal.throwIfAborted()
        const review = /Review licenses that have not been accepted\s*\(y\/N\)\?/iu.exec(pending)
        if (review) {
          pending = pending.slice(review.index + review[0].length)
          child.stdin.write('y\n') // Shows the terms; does not accept any licence.
        }
        const prompt = /Accept\?\s*\(y\/N\)\s*:/iu.exec(pending)
        if (!prompt) return
        const section = pending.slice(0, prompt.index)
        const match = /(?:\d+\/\d+:\s*)?License\s+([A-Za-z0-9_.-]+)\s*:\s*([\s\S]*)/iu.exec(section)
        if (!match || !match[2]?.trim()) throw new AndroidToolError('E-ANDROID-LICENSE-PARSE', 'The sdkmanager licence prompt could not be identified safely. No licence was accepted.')
        const name = match[1]!
        const terms = match[2].replace(/^[-\s]+|[-\s]+$/gu, '').trim()
        const id = createHash('sha256').update(name).update('\0').update(terms).digest('hex')
        if (licenses.some(license => license.name === name && license.id !== id)) throw new AndroidToolError('E-ANDROID-LICENSE-CHANGED', 'Licence text changed during review.')
        const license = { id, name, text: terms }
        licenses.push(license)
        pending = pending.slice(prompt.index + prompt[0].length)
        const matches = (reviewed: AndroidLicenseText): boolean => reviewed.id === id && reviewed.name === name && reviewed.text === terms
        input.assertCurrent(); input.signal.throwIfAborted()
        if (input.accepted === undefined || input.declined?.some(matches)) {
          child.stdin.write('n\n')
        } else if (input.accepted.some(matches)) {
          child.stdin.write('y\n')
        } else {
          child.stdin.write('n\n')
          throw new AndroidToolError('E-ANDROID-LICENSE-CHANGED', 'A new or changed licence was not in the approved review. Review the terms again.')
        }
      } catch (error) { fail(error instanceof Error ? error : new Error('Licence review failed.')) }
    }
    child.stdout.on('data', chunk => consume(chunk, stdoutDecoder))
    child.stderr.on('data', chunk => consume(chunk, stderrDecoder))
    child.once('error', () => { failure ??= new AndroidToolError('E-ANDROID-LICENSE-START', 'sdkmanager licence review could not start.') })
    child.once('close', code => {
      clearTimeout(timer); input.signal.removeEventListener('abort', abort)
      if (failure) { reject(failure); return }
      try { input.assertCurrent(); input.signal.throwIfAborted() } catch (error) { reject(error); return }
      if (code !== 0 || (licenses.length === 0 && !/All SDK package licenses accepted/iu.test(output))) {
        reject(new AndroidToolError('E-ANDROID-LICENSE-REVIEW', 'sdkmanager did not complete a recognized licence review. No acceptance is assumed.')); return
      }
      resolve(licenses)
    })
  })
}
