import type { Page } from 'playwright'

export const layouts = [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 }
] as const

export interface LayoutSample {
  width: number
  controls: number
  truncated: boolean
  issues: { kind: string; target: string }[]
}

// Runs inside the isolated page. Collect geometry and opaque selectors only.
// No input values, accessible names, form submission, synthetic clicks or screenshots.
function inspectLayout(): LayoutSample {
  const width = document.documentElement.clientWidth
  const issues: LayoutSample['issues'] = []
  let controls = 0
  let truncated = false
  const issue = (kind: string, node: Element) => {
    if (issues.length >= 24) { truncated = true; return }
    const tag = node.tagName.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 32)
    const target = node.id && /^[a-zA-Z][\w-]{0,39}$/.test(node.id)
      ? tag + '#' + node.id
      : tag + ':nth-child(' + (node.parentNode ? Array.prototype.indexOf.call(node.parentNode.children,node) + 1 : 1) + ')'
    issues.push({kind,target})
  }
  if (document.documentElement.scrollWidth > width + 2)
    issue('horizontal scroll +' + (document.documentElement.scrollWidth - width) + 'px', document.documentElement)
  const selector = 'button,a[href],input:not([type=hidden]),select,textarea,[role=button],img'
  const root = document.querySelector('dialog[open], [role=dialog][aria-modal=true]') ?? document
  const nodes = root.querySelectorAll<HTMLElement>(selector)
  truncated = nodes.length > 600
  for (let i = 0; i < Math.min(600, nodes.length); i++) {
    const node = nodes[i]!
    const box = node.getBoundingClientRect()
    if (!box.width || !box.height || node.closest('[inert],[hidden],[aria-hidden=true]')) continue
    const style = getComputedStyle(node)
    if (style.visibility !== 'visible' || style.opacity === '0') continue
    if (node instanceof HTMLImageElement) {
      if (node.complete && node.currentSrc && !node.naturalWidth) issue('broken image', node)
      continue
    }
    if (node.matches(':disabled,[aria-disabled=true]')) continue
    controls++
    const button = node.matches('button,[role=button]')
    if (button && !node.innerText.trim() && !node.matches('[aria-label],[aria-labelledby],[title]') &&
        !node.querySelector('img[alt],svg title,[aria-label]')) issue('button missing label', node)
    if (button && node.scrollWidth > node.clientWidth + 2 && ['hidden','clip'].includes(style.overflowX) &&
        style.textOverflow !== 'ellipsis') issue('button text clipped', node)
    if (box.bottom < 1 || box.top >= innerHeight || box.right <= 0 || box.left >= width) continue
    if (box.left < -2 || box.right > width + 2) {
      let container = node.parentElement
      while (container && !['scroll','auto'].includes(getComputedStyle(container).overflowX)) container = container.parentElement
      if (!container) issue('partly outside viewport', node)
    }
    if (box.width < 5 || box.height < 5 || style.pointerEvents === 'none') continue
    const left = Math.max(0, box.left), top = Math.max(0,box.top)
    const w = Math.min(width,box.right) - left, h = Math.min(innerHeight,box.bottom) - top
    const covered = [[.5,.5],[.2,.5],[.8,.5],[.5,.2],[.5,.8]].every(([x,y])=>{
      const hit = document.elementFromPoint(left + w*x!, top + h*y!)
      return hit && !node.contains(hit) && !(hit instanceof HTMLLabelElement && hit.control === node)
    })
    if (covered) issue('control covered at five points',node)
  }
  return {width,controls,truncated,issues}
}

export async function auditPage(page: Page, signal: AbortSignal): Promise<LayoutSample[]> {
  const previous = page.viewportSize()
  const initial = page.url()
  const samples: LayoutSample[] = []
  try {
    for (const size of layouts) {
      signal.throwIfAborted()
      await page.setViewportSize(size)
      await page.waitForTimeout(180)
      signal.throwIfAborted()
      if (page.url() !== initial) throw Error('Navigation during layout checks. Recheck the current page.')
      const sample = await page.evaluate(inspectLayout)
      if (sample.width !== size.width || page.url() !== initial) throw Error('Viewport changed during layout checks.')
      samples.push(sample)
    }
    return samples
  } finally {
    if (previous && !page.isClosed()) await page.setViewportSize(previous)
  }
}
