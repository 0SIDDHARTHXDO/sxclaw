import { expect, it } from 'vitest'
import { chromium } from 'playwright'
import { auditPage } from './layout-audit'

it.skipIf(process.env.SXCLAW_TEST_REAL_BROWSER !== '1')('finds responsive regressions, rechecks the repair and restores viewport on abort', async () => {
  const browser = await chromium.launch({headless:true}).catch(() => chromium.launch({headless:true, channel:'chrome'}))
  try {
    const original = {width:1216, height:802}
    const page = await browser.newPage({viewport:original})
    await page.setContent('<style>button { width:120px; height:44px } @media(max-width:450px){ main {width:640px} #cover {position:absolute;inset:0;background:white} }</style><main><button id="save">Save</button><input value="private-value"><button id="empty"></button><img width="20" height="20" src="data:image/png;base64,bad"><div id="cover"></div></main>')
    const samples = await auditPage(page, new AbortController().signal)
    expect(samples.map(sample=>sample.width)).toEqual([390,768,1440])
    expect(samples[0]!.issues).toContainEqual({kind:'control covered at five points',target:'button#save'})
    expect(samples[0]!.issues.some(issue=>issue.kind.includes('horizontal scroll'))).toBe(true)
    expect(samples[1]!.issues.map(issue=>issue.kind)).toEqual(['button missing label','broken image'])
    expect(JSON.stringify(samples)).not.toContain('private-value')
    expect(page.viewportSize()).toEqual(original)
    await page.setContent('<button id="save">Save</button>')
    expect((await auditPage(page, new AbortController().signal)).every(sample=>!sample.truncated && !sample.issues.length)).toBe(true)
    const controller = new AbortController()
    const pending = auditPage(page,controller.signal)
    controller.abort()
    await expect(pending).rejects.toThrow()
    expect(page.viewportSize()).toEqual(original)
  } finally { await browser.close() }
}, 45_000)
