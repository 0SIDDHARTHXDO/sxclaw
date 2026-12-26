import { chromium, expect, test } from 'playwright/test'
import { PowerShellDesktopHost } from '../../packages/computer-use/src/windows-host'
import { chooseVideo, youtubePlaying, youtubeResults } from '../../packages/computer-use/src/browser-playback'

test('links receive physical clicks and covered or shifted targets are refused', async () => {
  test.skip(process.platform !== 'win32')
  test.setTimeout(60000)
  const title = 'SXCLAW pointer ' + process.pid
  const host = new PowerShellDesktopHost()
  const browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--force-renderer-accessibility'] })
  try {
    const page = await browser.newPage()
    await page.setContent(`<title>${title}</title>
      <style>a,button{position:fixed;inset:132px auto auto 96px;width:300px;height:64px;line-height:64px;text-align:center}</style>
      <a href="https://example.invalid/anchor" id="sample"><span>Review local record</span></a>
      <button hidden>Decoy</button><output></output>
      <script>
        for (const event of ['pointerdown','pointerup','click']) document.addEventListener(event, e => {
          e.preventDefault()
          document.querySelector('output').textContent += e.type + ':' + e.target.closest('a,button')?.tagName + ' '
        })
      </script>`)
    const owner = (await host.listWindows()).find(w => w.title.includes(title))!
    expect((await host.focusWindow(title, owner)).ok).toBe(true)
    const link = async () => (await host.findElements('Review local record', owner.hwnd)).find(e => /Hyperlink/i.test(e.role))
    await expect.poll(link).toBeDefined()
    const target = (await link())!
    expect(target.value).toMatch(/\/anchor$/)
    await page.locator('#sample').evaluate(el => el.setAttribute('href', 'https://example.invalid/replaced'))
    await expect(page.locator('#sample')).toHaveAttribute('href', 'https://example.invalid/replaced')
    await expect(host.invokeElement(target.id)).rejects.toThrow(/changed|stale|unavailable/i)
    await expect(page.locator('output')).toBeEmpty()
    await expect.poll(async () => (await link())?.value).toMatch(/\/replaced$/)
    const reviewed = (await link())!
    await expect(host.leftClick({ x: target.rect.x + 5, y: target.rect.y + 5 }, false, -1)).rejects.toThrow(/focus changed/i)
    await page.locator('button').evaluate(el => el.removeAttribute('hidden'))
    await expect(page.locator('button')).toBeVisible()
    expect(await page.evaluate(() => document.elementFromPoint(246,164)?.tagName)).toBe('BUTTON')
    await expect(host.invokeElement(reviewed.id).then(async value => {
      throw new Error('Unexpected delivery ' + value.ok + ' ' + await page.locator('output').textContent())
    })).rejects.toThrow(/changed|covered|no longer|unavailable|stale/i)
    await expect(page.locator('output')).toBeEmpty()
    await page.locator('button').evaluate(el => el.setAttribute('hidden', ''))
    const moved = (await link())!
    await page.locator('#sample').evaluate(el => { el.style.left = '256px' })
    await expect(page.locator('#sample')).toHaveCSS('left', '256px')
    await expect(host.invokeElement(moved.id)).rejects.toThrow(/moved|stale|changed/i)
    await expect(page.locator('output')).toBeEmpty()
    await page.locator('#sample').evaluate(el => {
      if (el instanceof HTMLElement) el.blur()
      el.addEventListener('pointerenter', () => el.setAttribute('href','https://example.invalid/hover'),{once:true})
    })
    const hover = (await link())!
    await expect(host.invokeElement(hover.id)).rejects.toThrow(/changed|stale|unavailable/i)
    await expect(page.locator('output')).toBeEmpty()
    await expect.poll(async () => (await link())?.value).toMatch(/\/hover$/)
    expect((await host.invokeElement((await link())!.id)).ok).toBe(true)
    await expect(page.locator('output')).toHaveText('pointerdown:A pointerup:A click:A')
  } finally {
    await host.dispose()
    await browser.close()
  }
})

test('Windows finds a matching video in a local offline player and checks the delayed Pause control', async () => {
  test.skip(process.platform !== 'win32')
  const query = 'SXCLAW test ' + process.pid
  const host = new PowerShellDesktopHost()
  const browser = await chromium.launch({ channel:'chrome', headless:false, args:['--force-renderer-accessibility'] })
  try {
    const page = await browser.newPage({offline:true})
    await page.route('**/*', route => route.abort())
    await page.setContent('<title>' + query + ' - YouTube</title>' +
      '<style>a{display:block;width:360px;margin:20px;padding:30px}</style>' +
      '<a href="https://www.youtube.com/watch?v=00000000000">Sponsored ' + query + '</a>' +
      '<a id="target" href="https://www.youtube.com/watch?v=abcdefghijk">' + query + ' Official Video</a>' +
      '<output>0</output><button>Play (k)</button>')
    await page.evaluate(name => {
      document.addEventListener('click', event => {
        event.preventDefault()
        const output = document.querySelector('output')!
        output.textContent = String(Number(output.textContent) + 1)
        if ((event.target as HTMLElement).id !== 'target') return
        document.title = name + ' Official Video - YouTube'
        setTimeout(() => { document.querySelector('button')!.textContent = 'Pause (k)' }, 450)
      })
    },query)
    const owner = (await host.listWindows()).find(w => w.title.includes(query))!
    expect((await host.focusWindow(query,owner)).ok).toBe(true)
    expect(youtubeResults({...owner,tier:'full'},query)).toBe(true)
    expect(await youtubePlaying(host,{...owner,tier:'full'},query)).toBe(false)
    const result = async () => chooseVideo(await host.findElements(query,owner.hwnd),query)
    await expect.poll(result).toBeDefined()
    const target = (await result())!
    expect(target.value).toContain('abcdefghijk')
    expect((await host.invokeElement(target.id)).ok).toBe(true)
    await expect.poll(async () => {
      const front = (await host.listWindows())[0]
      return front && front.hwnd === owner.hwnd && youtubePlaying(host,{...front,tier:'full'},query)
    }).toBe(true)
    await expect(page.locator('output')).toHaveText('1')
    expect(page.url()).toBe('about:blank')
  } finally {
    await host.dispose()
    await browser.close()
  }
})
