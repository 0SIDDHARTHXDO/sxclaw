/**
 * Session J — the extension webview server serves only tokenised HTML/resources.
 */

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ExtensionWebviewServer } from './extension-webview'

const roots: string[] = []

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }).catch(() => undefined)
})

const fixture = async (): Promise<string> => {
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-webview-server-'))
  roots.push(root)
  await mkdir(join(root, 'media'), { recursive: true })
  await writeFile(join(root, 'media', 'main.js'), 'window.__loaded = true;\n', 'utf8')
  await writeFile(join(root, 'media', 'style.css'), 'body{color:red}\n', 'utf8')
  await writeFile(join(root, 'media', 'evil.exe'), 'MZ', 'utf8')
  return root
}

describe('ExtensionWebviewServer', () => {
  it('serves tokenised script-free-frame HTML with the bridge before extension scripts', async () => {
    const root = await fixture()
    const server = new ExtensionWebviewServer({ extensionId: 'acme.webview', packageRoot: root })
    const started = await server.start()
    try {
      server.setHtml('acme.webview.panel', '<!doctype html><html><head><title>x</title></head><body><h1>Hello</h1><script src="app.js"></script></body></html>', true)
      const url = server.url('acme.webview.panel')
      expect(url).not.toBeNull()
      expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/webview\/[a-f0-9]+\//u)
      const response = await fetch(url as string)
      expect(response.status).toBe(200)
      expect(response.headers.get('content-security-policy')).toContain("connect-src 'none'")
      expect(response.headers.get('content-security-policy')).toContain("frame-src 'none'")
      const html = await response.text()
      const bridge = html.indexOf('bridge.js')
      const extensionScript = html.indexOf('app.js')
      expect(bridge).toBeGreaterThan(-1)
      expect(bridge).toBeLessThan(extensionScript)
      expect(html).toContain('<h1>Hello</h1>')
      expect(started.cspSource).toBe(`http://127.0.0.1:${new URL(url as string).port}`)
    } finally {
      await server.stop()
    }
  })

  it('serves only allowlisted package resources and rejects traversal, other tokens and executables', async () => {
    const root = await fixture()
    const server = new ExtensionWebviewServer({ extensionId: 'acme.webview', packageRoot: root })
    await server.start()
    try {
      server.setHtml('acme.webview.panel', '<p>x</p>', true)
      const base = new URL(server.url('acme.webview.panel') as string)
      const prefix = `${base.origin}/resource/${base.pathname.split('/')[2]}/acme.webview.panel/`
      const js = await fetch(`${prefix}media/main.js`)
      expect(js.status).toBe(200)
      expect(js.headers.get('content-type')).toContain('application/javascript')
      expect(await js.text()).toContain('__loaded')
      const css = await fetch(`${prefix}media/style.css`)
      expect(css.status).toBe(200)
      expect(css.headers.get('content-type')).toContain('text/css')
      expect((await fetch(`${prefix}media/evil.exe`)).status).toBe(404)
      expect((await fetch(`${prefix}media/..%2F..%2Fescape.js`)).status).toBe(404)
      expect((await fetch(`${base.origin}/resource/not-the-token/acme.webview.panel/media/main.js`)).status).toBe(404)
      expect((await fetch(`${base.origin}/webview/not-the-token/acme.webview.panel`)).status).toBe(404)
    } finally {
      await server.stop()
    }
  })

  it('honours enableScripts=false by omitting the bridge and blocking scripts', async () => {
    const root = await fixture()
    const server = new ExtensionWebviewServer({ extensionId: 'acme.webview', packageRoot: root })
    await server.start()
    try {
      server.setHtml('acme.webview.panel', '<html><head></head><body><script>window.x=1</script></body></html>', false)
      const response = await fetch(server.url('acme.webview.panel') as string)
      expect(response.headers.get('content-security-policy')).toContain("script-src 'none'")
      expect(await response.text()).not.toContain('bridge.js')
    } finally {
      await server.stop()
    }
  })
})
