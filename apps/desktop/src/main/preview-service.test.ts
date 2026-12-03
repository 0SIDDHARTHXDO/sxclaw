/**
 * Static preview service tests (Milestone 29).
 *
 * Real HTTP against the real server on a loopback socket — every assertion below
 * is a request/response, not a stub. The traversal cases are the point: a preview
 * that can read outside its workspace is a file-disclosure primitive reachable by
 * anything that can reach the port.
 */

import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { PreviewService, resolveTarget, type PreviewState } from './preview-service'

const roots: string[] = []

const makeSite = async (): Promise<string> => {
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-preview-'))
  roots.push(root)
  await mkdir(join(root, 'src'), { recursive: true })
  await writeFile(join(root, 'index.html'), '<!doctype html><title>site</title><link rel="stylesheet" href="./styles.css"><script type="module" src="./src/main.js"></script>', 'utf8')
  await writeFile(join(root, 'styles.css'), 'body { color: rgb(1, 2, 3) }', 'utf8')
  await writeFile(join(root, 'src', 'main.js'), 'console.log("preview-ok")', 'utf8')
  await writeFile(join(root, 'data.json'), '{"ok":true}', 'utf8')
  // A secret OUTSIDE the served root, and a symlink inside pointing at it.
  await writeFile(join(root, '..', `secret-${root.split(/[\\/]/u).pop()}.txt`), 'TOP-SECRET', 'utf8')
  await symlink(join(root, '..', `secret-${root.split(/[\\/]/u).pop()}.txt`), join(root, 'escape.txt')).catch(() => undefined)
  return root
}

const services: PreviewService[] = []

const start = async (root: string, options: { port?: number; directory?: string } = {}): Promise<{ service: PreviewService; state: PreviewState; events: PreviewState[] }> => {
  const events: PreviewState[] = []
  const service = new PreviewService({ onState: (state) => events.push(state) })
  services.push(service)
  const state = await service.start({ workspaceRoot: root, ...options })
  return { service, state, events }
}

afterEach(async () => {
  for (const service of services.splice(0)) await service.stop()
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }).catch(() => undefined)
})

describe('PreviewService', () => {
  it('redirects directory pages so their relative CSS and scripts resolve under the page', async () => {
    const root = await makeSite()
    await mkdir(join(root, 'guide'))
    await writeFile(join(root, 'guide', 'index.html'), '<link rel="stylesheet" href="./page.css">')
    await writeFile(join(root, 'guide', 'page.css'), 'body{color:red}')
    const {state}=await start(root)
    const response=await fetch(`${state.url}guide?mode=dark`, {redirect:'manual'})
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('/guide/?mode=dark')
    const page=await fetch(`${state.url}guide?mode=dark`)
    expect(page.url).toBe(`${state.url}guide/?mode=dark`)
    expect(await (await fetch(new URL('./page.css',page.url))).text()).toContain('color:red')
  })

  it('serializes concurrent starts and stops so no orphan server survives', async () => {
    const first=await makeSite(); const second=await makeSite()
    const service=new PreviewService({onState:()=>{}}); services.push(service)
    const opening=service.start({workspaceRoot:first})
    const replacing=service.start({workspaceRoot:second})
    const closing=service.stop()
    const [a,b,c]=await Promise.all([opening,replacing,closing])
    expect(c.status).toBe('stopped');expect(service.state.status).toBe('stopped')
    await expect(fetch(a.url!)).rejects.toBeDefined()
    await expect(fetch(b.url!)).rejects.toBeDefined()
  })

  it('refuses a preview root redirected through an out-of-workspace junction',async()=>{
    const root=await makeSite();const outside=await makeSite()
    await symlink(outside,join(root,'linked'),process.platform==='win32'?'junction':'dir')
    const {state}=await start(root,{directory:'linked'})
    expect(state.status).toBe('failed');expect(state.error).toContain('outside the workspace')
  })

  it('prefers generated output to an unprocessed public template',async()=>{
    const root=await mkdtemp(join(tmpdir(),'sxclaw-preview-build-'));roots.push(root)
    for(const folder of ['public','dist']) {
      await mkdir(join(root,folder));await writeFile(join(root,folder,'index.html'),folder)
    }
    const {state}=await start(root)
    expect(await (await fetch(state.url!)).text()).toBe('dist')
  })

  it('serves the site on loopback with correct MIME types and no-store caching', async () => {
    const root = await makeSite()
    const { state } = await start(root)
    expect(state.status).toBe('running')
    expect(state.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/u)

    const index = await fetch(`${state.url}`)
    expect(index.status).toBe(200)
    expect(index.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(index.headers.get('cache-control')).toBe('no-store')
    expect(index.headers.get('x-content-type-options')).toBe('nosniff')
    expect(await index.text()).toContain('<title>site</title>')

    const css = await fetch(`${state.url}styles.css`)
    expect(css.headers.get('content-type')).toBe('text/css; charset=utf-8')

    const script = await fetch(`${state.url}src/main.js`)
    expect(script.headers.get('content-type')).toBe('text/javascript; charset=utf-8')
    expect(await script.text()).toContain('preview-ok')

    const json = await fetch(`${state.url}data.json`)
    expect(json.headers.get('content-type')).toBe('application/json; charset=utf-8')
  })

  it('answers HEAD without a body and refuses other methods', async () => {
    const root = await makeSite()
    const { state } = await start(root)
    const head = await fetch(`${state.url}index.html`, { method: 'HEAD' })
    expect(head.status).toBe(200)
    expect(head.headers.get('content-length')).not.toBeNull()
    expect(await head.text()).toBe('')

    const post = await fetch(`${state.url}index.html`, { method: 'POST' })
    expect(post.status).toBe(405)
    expect(post.headers.get('allow')).toBe('GET, HEAD')
  })

  it('cannot be walked out of: traversal, encoded separators and out-of-root symlinks all 404', async () => {
    const root = await makeSite()
    const { state } = await start(root)
    const secret = `secret-${root.split(/[\\/]/u).pop()}.txt`

    // A raw HTTP client, so the URL is sent exactly as written (fetch normalises).
    const request = (path: string): Promise<{ status: number; body: string }> =>
      new Promise((resolve, reject) => {
        void import('node:net').then(({ connect }) => {
          const socket = connect(Number(state.port), '127.0.0.1', () => {
            socket.write(`GET ${path} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n`)
          })
          let raw = ''
          socket.on('data', (chunk) => { raw += chunk.toString('utf8') })
          socket.on('error', reject)
          socket.on('close', () => {
            const status = Number(/^HTTP\/1\.1 (\d{3})/u.exec(raw)?.[1] ?? 0)
            resolve({ status, body: raw })
          })
        })
      })

    for (const path of [
      '/../secret.txt',
      '/..%2fsecret.txt',
      '/%2e%2e/secret.txt',
      '/..%5csecret.txt',
      `/../${secret}`,
      '/escape.txt'
    ]) {
      const response = await request(path)
      expect(response.status, path).toBe(404)
      expect(response.body).not.toContain('TOP-SECRET')
    }
  })

  it('returns 404 for a missing file and for a directory without index.html', async () => {
    const root = await makeSite()
    await mkdir(join(root, 'empty'), { recursive: true })
    const { state } = await start(root)
    expect((await fetch(`${state.url}missing.css`)).status).toBe(404)
    expect((await fetch(`${state.url}empty/`)).status).toBe(404)
    // A directory WITH an index resolves to it.
    expect((await fetch(`${state.url}?x=1`)).status).toBe(200)
  })

  it('falls back to another port when the preferred one is taken, and reports the real port', async () => {
    const root = await makeSite()
    const first = await start(root)
    const blocker = await fetch(`${first.state.url}`)
    expect(blocker.status).toBe(200)

    // Ask the second preview for the SAME port the first one holds.
    const second = await start(root, { port: first.state.port ?? 0 })
    expect(second.state.status).toBe('running')
    expect(second.state.port).not.toBe(first.state.port)
    expect((await fetch(`${second.state.url}`)).status).toBe(200)
  })

  it('stops cleanly: the socket refuses connections and the state reports stopped', async () => {
    const root = await makeSite()
    const { service, state, events } = await start(root)
    const url = state.url as string
    await service.stop()
    await expect(fetch(url)).rejects.toBeDefined()
    expect(service.state.status).toBe('stopped')
    expect(events.some((event) => event.status === 'stopped')).toBe(true)
  })

  it('refuses a directory outside the workspace and a root that is not a folder', async () => {
    const root = await makeSite()
    const { service } = await start(root)
    const escaped = await service.start({ workspaceRoot: root, directory: '..' })
    expect(escaped.status).toBe('failed')
    expect(escaped.error).toMatch(/outside the workspace/u)

    const missing = await service.start({ workspaceRoot: join(root, 'nope') })
    expect(missing.status).toBe('failed')
  })

  it('parses request paths into safe segments', () => {
    expect(resolveTarget('/')).toEqual([])
    expect(resolveTarget('/src/main.js')).toEqual(['src', 'main.js'])
    expect(resolveTarget('/a%20b/c.css')).toEqual(['a b', 'c.css'])
    expect(resolveTarget('/../x')).toBeNull()
    expect(resolveTarget('/a/../x')).toBeNull()
    expect(resolveTarget('/a%2f..%2fx')).toBeNull()
    expect(resolveTarget('/a%5c..%5cx')).toBeNull()
    expect(resolveTarget('/a\\..\\x')).toBeNull()
    expect(resolveTarget('/a%00b')).toBeNull()
    expect(resolveTarget('/%ZZ')).toBeNull()
  })
})

describe('PreviewService entry discovery', () => {
  it('prefers compiled output to root source HTML while honouring an explicit root', async () => {
    const root = await makeSite()
    await mkdir(join(root, 'dist'))
    await writeFile(join(root, 'index.html'), '<script type="module" src="/src/main.tsx"></script>')
    await writeFile(join(root, 'dist', 'index.html'), '<h1>Compiled application</h1>')
    const { service, state } = await start(root)
    expect(state.root).toBe(join(root, 'dist'))
    expect(await (await fetch(state.url!)).text()).toContain('Compiled application')
    const explicit = await service.start({ workspaceRoot: root, directory: '.' })
    expect(explicit.root).toBe(root)
    expect(await (await fetch(explicit.url!)).text()).toContain('/src/main.tsx')
  })

  it('serves a built SPA from dist/ when the root has no index.html', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sxclaw-preview-spa-'))
    roots.push(root)
    await mkdir(join(root, 'dist'), { recursive: true })
    await writeFile(join(root, 'dist', 'index.html'), '<!doctype html><title>spa</title>', 'utf8')
    const { state } = await start(root)
    expect(state.status).toBe('running')
    const index = await fetch(`${state.url}`)
    expect(index.status).toBe(200)
    expect(await index.text()).toContain('<title>spa</title>')
  })

  it('names the searched folders honestly when no web entry exists', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sxclaw-preview-console-'))
    roots.push(root)
    await writeFile(join(root, 'main.py'), 'print(1)', 'utf8')
    const { state } = await start(root)
    expect(state.status).toBe('failed')
    expect(state.error).toContain('E-PREVIEW-NO-ENTRY')
    expect(state.error).toContain('public/')
    expect(state.error).toContain('Tasks')
  })
})
