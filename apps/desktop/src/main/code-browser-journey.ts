import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import type { BrowserWorker } from '@openassist/browser'

const sample = 'Review release notes'
export const browserJourney = z.array(z.object({
  action: z.enum(['click', 'fill', 'visible']),
  id: z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/u)
}).strict()).min(2).max(10).refine(steps =>
  steps.at(-1)?.action === 'visible' && steps.some(step => step.action !== 'visible'))
type Journey = z.infer<typeof browserJourney>

export function describeJourney(steps: Journey) {
  return steps.map(({ action, id }) => action + ' #' + id + (action === 'fill' ? ' with “' + sample + '”' : '')).join(' → ')
}

/** Local smoke tests may act only on named buttons and ordinary text fields.
 * The final assertion must demonstrate a change from the initial DOM. */
export async function runJourney(worker: BrowserWorker, target: string, steps: Journey, signal: AbortSignal,
  authorize: () => Promise<void>, progress: (message: string) => void) {
  const origin = new URL(target).origin
  const check = () => {
    signal.throwIfAborted()
    if (!worker.currentUrl || new URL(worker.currentUrl).origin !== origin) throw new Error('The page left the approved project.')
    if (worker.faultCount) throw new Error('Check the server responses, redirects and JavaScript errors in this page.')
  }
  check()
  const finalSelector = '#' + steps.at(-1)!.id
  const lastAction = steps.map(step => step.action !== 'visible').lastIndexOf(true)
  if (await worker.visible(finalSelector)) throw new Error('Choose a result that is hidden until the action succeeds.')
  for (const [index, step] of steps.entries()) {
    const label = 'Step ' + (index + 1) + '/' + steps.length + ' · ' + step.action + ' #' + step.id
    progress(label)
    const selector = (step.action === 'click' ? 'button' : step.action === 'fill'
      ? 'input:is([type=text],[type=search],:not([type]))' : '') + '#' + step.id
    const until = Date.now() + 4_000
    while (!await worker.visible(selector)) {
      check()
      if (Date.now() >= until) throw new Error(label + ' requires one visible matching element.')
      await delay(80, undefined, {signal})
    }
    await authorize()
    check()
    // The result may have appeared during approval or a previous step.
    if (index === lastAction && await worker.visible(finalSelector))
      throw new Error('The result appeared before the final action. No action was repeated.')
    if (!await worker.visible(selector)) throw new Error(label + ' is no longer visible.')
    check()
    if (step.action === 'click') await worker.click(selector)
    else if (step.action === 'fill') await worker.type(selector, sample)
    check()
  }
  // All assertions after the last action must hold together. A spinner that
  // vanishes as another element becomes visible cannot certify the journey.
  const required = new Set(steps.slice(lastAction + 1).map(step => '#' + step.id))
  for (let sampleIndex = 0; sampleIndex < 3; sampleIndex++) {
    await delay(100, undefined, {signal})
    check()
    for (const selector of required) {
      if (!await worker.visible(selector)) throw new Error('The result disappeared during verification. Check ' + selector + '.')
      check()
    }
  }
}
