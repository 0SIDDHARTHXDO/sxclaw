import { describe, expect, it } from 'vitest'
import { mkdtemp, mkdir, readFile, readdir, writeFile, rm, unlink, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { ProjectLens } from './code-project-lens'
import { ProjectClient } from './code-project-client'

const signal = new AbortController().signal
describe('Project intelligence', () => {
  it('keeps the top six stable, promotes a late exact symbol and invalidates on removal', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sxclaw-ranking-'))
    try {
      for (let i=0;i<20;i++) await writeFile(join(root,'price'+i+'.ts'), 'export const priceValue = 1')
      const lens = new ProjectLens(root)
      await lens.refresh(signal)
      const paths = () => lens.query('price').matches.map(hit=>hit.path)
      const first = paths()
      expect(first).toEqual(['price0.ts','price1.ts','price10.ts','price11.ts','price12.ts','price13.ts'])
      expect(paths()).toEqual(first)
      await writeFile(join(root,'z.ts'), 'export const price = 2')
      await lens.refresh(signal)
      expect(paths()).toEqual(['z.ts'])
      await unlink(join(root,'z.ts'))
      await lens.refresh(signal)
      expect(paths()).toEqual(first)
    } finally { await rm(root, {recursive:true,force:true}) }
  })
  it('rebuilds 100 cross-file test links when only a JSONC path mapping changes', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sxclaw-alias-'))
    try {
      for (const dir of ['ui','data','old','tests']) await mkdir(join(root,dir))
      const configure = (folder:string) => writeFile(join(root,'tsconfig.json'),
        '{"compilerOptions": { // prefer the scoped path over the wildcard\n"baseUrl":".","paths":{"@lib/*":["old/*"],"@lib/data/*":["absent/*","'+folder+'/*"],},},}')
      await configure('data')
      for (let i=0; i<100; i++) {
        await Promise.all([
          writeFile(join(root,'data',i+'.ts'),'export const product'+i+' = 1'),
          writeFile(join(root,'old',i+'.ts'),'export const legacy'+i+' = 2'),
          writeFile(join(root,'ui',i+'.ts'),'export * from "@lib/data/'+i+'"'),
          writeFile(join(root,'tests',i+'.test.ts'),'import "../ui/'+i+'"')
        ])
      }
      const lens = new ProjectLens(root)
      expect((await lens.refresh(signal)).parsed).toBe(400)
      for (let i=0; i<100; i++) {
        expect(lens.query('', 'data/'+i+'.ts').matches[0]?.tests).toEqual([{path:'tests/'+i+'.test.ts',depth:2}])
      }
      await configure('old')
      expect(await lens.refresh(signal)).toMatchObject({parsed:0,reused:400})
      for (let i=0; i<100; i++) {
        expect(lens.query('', 'data/'+i+'.ts').matches[0]?.tests).toEqual([])
        expect(lens.query('', 'old/'+i+'.ts').matches[0]?.tests).toEqual([{path:'tests/'+i+'.test.ts',depth:2}])
      }
    } finally { await rm(root, {recursive:true, force:true, maxRetries:4}) }
  })

  it('keeps cache snapshots private to the profile, workspace and owner', async () => {
    const dir=await mkdtemp(join(tmpdir(),'sxclaw-client-'))
    const root=join(dir,'workspace')
    try {
      await mkdir(root)
      await writeFile(join(root,'sample.ts'),'export const sessionName = 1')
      for (const [owner,reused] of [['a',0],['a',1],['b',0]] as const) {
        const client=new ProjectClient(root,owner,undefined,join(dir,'private'))
        try {
          const result=await client.query('sessionName',undefined,true,signal)
          expect(result.stats?.reused).toBe(reused)
        } finally { client.close() }
      }
      expect(await readdir(root)).toEqual(['sample.ts'])
      expect(await readdir(join(dir,'private'))).toHaveLength(2)
    } finally { await rm(dir,{recursive:true,force:true,maxRetries:4}) }
  })

  it('hydrates a bounded metadata cache across lens instances without persisting source text', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sxclaw-lens-cache-'))
    try {
      await writeFile(join(root, 'index.ts'), 'import "https://example.org/app.js?key=neverEcho"; export function checkout() { return true }')
      await writeFile(join(root, 'store.ts'), 'export const cart = 1')
      const cachePath = join(root, 'profile', 'cache.json')
      const first = new ProjectLens(root, cachePath)
      await expect(first.refresh(signal)).resolves.toMatchObject({ indexed: 2, parsed: 2, reused: 0 })
      const cache = await readFile(cachePath, 'utf8')
      expect(cache).not.toContain('checkout()')
      expect(cache).not.toContain('neverEcho')
      expect(await readdir(root)).not.toContain('.sxclaw')
      const second = new ProjectLens(root, cachePath)
      await expect(second.refresh(signal)).resolves.toMatchObject({ indexed: 2, parsed: 0, reused: 2 })
      expect(second.query('checkout').matches[0]?.path).toBe('index.ts')
      await unlink(join(root,'index.ts'))
      await writeFile(join(root,'store.ts'),'export const cart2 = true')
      const third = new ProjectLens(root, cachePath)
      await expect(third.refresh(signal)).resolves.toMatchObject({ indexed:1, parsed:1, reused:0 })
      expect(third.query('checkout').matches).toEqual([])
      await writeFile(cachePath,'{ invalid cache')
      await expect(new ProjectLens(root, cachePath).refresh(signal)).resolves.toMatchObject({indexed:1,parsed:1})
    } finally { await rm(root, { recursive: true, force: true, maxRetries: 4 }) }
  })

  it('resolves package-relative Python imports and avoids ambiguous cross-language edges', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sxclaw-modules-'))
    try {
      await mkdir(join(root,'orders','tests'),{recursive:true})
      const put = (path:string, body:string) => writeFile(join(root,path), body)
      await put('orders/store.py', 'def read_order(): pass')
      await put('orders/store.ts', 'export const order = 1')
      await put('orders/api.py', 'from . import store as storage')
      await put('orders/tests/test_api.py', 'from ..api import get_order')
      await put('orders/page.ts', 'import "./store"')
      const lens = new ProjectLens(root)
      const first = lens.refresh(signal)
      const latest = lens.refresh(signal)
      await expect(first).rejects.toThrow(/superseded/)
      await latest
      expect(lens.query('', 'orders/store.py').matches[0]?.tests).toEqual([{path:'orders/tests/test_api.py', depth:2}])
      expect(lens.query('', 'orders/page.ts').matches[0]?.related).toEqual([])
      await put('orders/page.ts', 'import "./store.ts"')
      await lens.refresh(signal)
      expect(lens.query('', 'orders/page.ts').matches[0]?.related).toContainEqual({path:'orders/store.ts', via:'import'})
    } finally { await rm(root, {recursive:true, force:true, maxRetries:4}) }
  })
  it('traces UI through an API and storage module without including query values', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sxclaw-stack-'))
    try {
      await writeFile(join(root,'client.js'), 'fetch("/api/orders?key=neverEcho")')
      await writeFile(join(root,'server.js'), 'const repo=require("./store.cjs"); if(req.url === "/api/orders") repo.list()')
      await writeFile(join(root,'store.cjs'), 'db.prepare("SELECT id FROM orders")')
      await writeFile(join(root,'schema.sql'), 'CREATE TABLE orders(id integer)')
      const lens = new ProjectLens(root)
      await lens.refresh(signal)
      const map = lens.query('', 'client.js')
      expect(map.matches[0]?.traces[0]?.map(edge => edge.path)).toEqual(['server.js','store.cjs','schema.sql'])
      expect(JSON.stringify(map)).not.toContain('neverEcho')
      await unlink(join(root,'store.cjs'))
      await lens.refresh(signal)
      expect(lens.query('', 'client.js').matches[0]?.traces).toEqual([])
    } finally { await rm(root, {recursive:true,force:true,maxRetries:3}) }
  })
  it('uses business terms, route parameters, imports and database relationships across stacks', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sxclaw-concepts-'))
    try {
      for (const folder of ['.sxclaw', 'app/api/products/[id]', 'src']) await mkdir(join(root,folder),{recursive:true})
      const write = (path:string, value:string) => writeFile(join(root,path),value)
      await write('.sxclaw/rules.json', JSON.stringify({domains:[{words:['maal','catalog'],paths:['src/catalog.ts','hidden.ts']}]}))
      await write('.gitignore', 'hidden.ts')
      await write('hidden.ts','export const hidden = 2')
      await write('auth.ts','export function openSession() {}')
      await write('src/catalog.ts','export const find = () => prisma.product.findMany()')
      await write('app/api/products/[id]/route.ts', 'import { find } from "@/catalog"')
      await write('page.ts', 'fetch(' + String.fromCharCode(96) + '/api/products/$' + '{key}' + String.fromCharCode(96) + ')')
      await write('load.py','__tablename__ = "product"')
      const lens = new ProjectLens(root)
      await lens.refresh(signal)
      expect(lens.query('login').matches[0]?.path).toBe('auth.ts')
      expect(lens.query('maal').matches.map(m => m.path)).toEqual(['src/catalog.ts'])
      expect(lens.query('', 'src/catalog.ts').matches[0]?.related).toContainEqual({path:'load.py',via:'table product'})
      expect(lens.query('', 'app/api/products/[id]/route.ts').matches[0]?.related).toEqual(expect.arrayContaining([
        {path:'src/catalog.ts',via:'possible alias'}, {path:'page.ts',via:'route /api/products/{}'}
      ]))
      await unlink(join(root,'.sxclaw/rules.json'))
      await lens.refresh(signal)
      expect(lens.query('maal').matches).toHaveLength(0)
    } finally { await rm(root, {recursive:true,force:true,maxRetries:3}) }
  })
  it.runIf(process.env.SXCLAW_LARGE_REPO === '1')('resolves real main-process wiring and reuses the SXCLAW tree', async () => {
    const lens = new ProjectLens(process.cwd())
    const start = performance.now()
    const cold = await lens.refresh(signal)
    const indexed = performance.now()
    const service = 'apps/desktop/src/main/code-agent-service.ts'
    expect(lens.query('CodeAgentService').matches[0]?.path).toBe(service)
    const impact = lens.query('', service).matches[0]?.impact
    expect(impact).toContainEqual({ path: 'apps/desktop/src/main/index.ts', via: 'import' })
    expect(impact).toContainEqual({ path: 'apps/desktop/src/main/code-agent-service.test.ts', via: 'import' })
    const warm = await lens.refresh(signal)
    expect(warm.reused).toBeGreaterThanOrEqual(Math.floor(cold.indexed * .99))
    console.log(JSON.stringify({ repoIndexMs: indexed - start, repoRefreshAndQueriesMs: performance.now() - indexed, cold, warm }))
  }, 180_000)

  it('links imports, transitive users, cross-language endpoints and SQL with incremental removal and nested exclusions', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sxclaw-lens-'))
    try {
      const root = join(dir, 'project')
      await mkdir(join(root, 'api'), { recursive: true })
      await mkdir(join(root, 'vendor'))
      await mkdir(join(dir, 'outside'))
      await symlink(join(dir, 'outside'), join(root, 'linked'), 'junction')
      await writeFile(join(dir, 'outside', 'link.ts'), 'export const PRIVATE = true')
      const fixture = {
        'model.ts': 'export class OrderBook { loadOrders() { return fetch("/api/orders") } }',
        'app.ts': 'import { OrderBook } from "./model.js"\nexport const store = new OrderBook()',
        'use.ts': 'import "./app"',
        'api/orders.py': '@app.get("/api/orders")\ndef fetch_orders(): return db.query("select id from orders")',
        'api/db.sql': 'CREATE TABLE orders (id int)',
        'api/.gitignore': '*-private.py', '.gitignore': '/banned.ts', 'banned.ts': '', 'secrets.ts': '',
        'api/site-private.py': '', 'vendor/pkg.js': '', '.env.ts': ''
      }
      for (const [path, text] of Object.entries(fixture)) await writeFile(join(root, path), text)
      const lens = new ProjectLens(root)
      expect(await lens.refresh(signal)).toMatchObject({ indexed: 5, parsed: 5, astFiles: 3, limited: false })
      const first = lens.query('OrderBook').matches[0]!
      expect(first.path).toBe('model.ts')
      expect(first.symbols).toEqual(['OrderBook', 'loadOrders'])
      expect(first.impact).toContainEqual({ path: 'app.ts', via: 'import' })
      expect(first.related).toContainEqual({ path: 'api/orders.py', via: 'route /api/orders' })
      expect(first.downstream).toContain('use.ts')
      expect(lens.query('', 'api/orders.py').matches[0]!.related).toContainEqual({ path: 'api/db.sql', via: 'table orders' })
      expect(await lens.refresh(signal)).toMatchObject({ parsed: 0, reused: 5 })
      await unlink(join(root, 'use.ts'))
      await writeFile(join(root, 'app.ts'), 'export const unrelated = 2')
      expect(await lens.refresh(signal)).toMatchObject({ indexed: 4, parsed: 1, reused: 3 })
      expect(lens.query('', 'model.ts').matches[0]!.impact).not.toContainEqual({ path: 'app.ts', via: 'import' })
      await expect(lens.refresh(AbortSignal.abort())).rejects.toThrow()
      expect(lens.query('', 'app.ts').matches[0]!.symbols).toEqual(['unrelated'])
    } finally { await rm(dir, { recursive: true, force: true, maxRetries: 4 }) }
  })

  it('finds direct and indirect tests once, even for cycles and ignored or deleted consumers', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sxclaw-impact-'))
    try {
      await writeFile(join(root, 'model.ts'), 'import "./client"; export const uniquePrice = 1')
      await writeFile(join(root, 'client.ts'), 'import "./model"')
      await writeFile(join(root, 'api.test.ts'), 'import "./client"')
      await writeFile(join(root, 'price.spec.ts'), 'import "./model";import "./client"')
      const lens = new ProjectLens(root)
      await lens.refresh(signal)
      expect(lens.query('uniquePrice').matches[0]?.tests).toEqual([
        {path:'price.spec.ts',depth:1}, {path:'api.test.ts',depth:2}
      ])
      await writeFile(join(root, '.gitignore'), 'api.test.ts')
      await unlink(join(root, 'price.spec.ts'))
      await lens.refresh(signal)
      expect(lens.query('', 'model.ts').matches[0]?.tests).toEqual([])
      expect(lens.query('', 'api.test.ts').matches).toEqual([])
    } finally { await rm(root, {recursive:true, force:true, maxRetries:4}) }
  })

  it('keeps late imports in large entrypoints and ignores coincidentally matching JS locals', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sxclaw-entry-'))
    try {
      await writeFile(join(root, 'feature.ts'), 'const requestHandler = 1\nexport class PricingEngine {}')
      await writeFile(join(root, 'noise.ts'), 'console.log(requestHandler)')
      const imports = Array.from({ length: 180 }, (_, i) => 'import "./lib' + i + '"').join('\n')
      await writeFile(join(root, 'index.ts'), imports + '\nimport "./feature"\n//' + 'x'.repeat(550_000))
      const lens = new ProjectLens(root)
      expect(await lens.refresh(signal)).toMatchObject({ parsed: 3, astFiles: 3 })
      expect(lens.query('', 'feature.ts').matches[0]?.impact).toEqual([{ path: 'index.ts', via: 'import' }])
    } finally { await rm(root, { recursive: true, force: true, maxRetries: 4 }) }
  })

  it.runIf(process.env.SXCLAW_LARGE_REPO === '1')('50,000 generated source files, one million lines and a single-file update', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sxclaw-scale-'))
    try {
      for (let n = 0; n < 500; n++) {
        const dir = join(root, 'part' + n)
        await mkdir(dir)
        await Promise.all(Array.from({ length: 100 }, (_, i) => {
          const id = n * 100 + i
          const body = 'export function calculateOrder' + id + '(x: number) {\n' + '  x += 1\n'.repeat(17) + '  return x\n}\n'
          return writeFile(join(dir, 'item' + id + '.ts'), body)
        }))
      }
      const cachePath = join(root,'.test-profile','lens.json')
      const lens = new ProjectLens(root,cachePath)
      const start = performance.now()
      const cold = await lens.refresh(signal)
      const indexed = performance.now()
      expect(cold).toMatchObject({ indexed: 50_000, parsed: 50_000, astFiles: 50_000 })
      expect(lens.query('calculateOrder49999').matches[0]?.path).toBe('part499/item49999.ts')
      const query = performance.now()
      const broad = lens.query('calculate')
      const ranked = performance.now()
      expect(broad.matches).toHaveLength(6)
      const repeated = lens.query('calculate')
      const repeatedAt = performance.now()
      expect(repeated).toEqual(broad)
      console.log(JSON.stringify({ broadMs:ranked-query, repeatedMs:repeatedAt-ranked }))
      const updateStart = performance.now()
      await writeFile(join(root, 'part0', 'item0.ts'), 'export const freshMarker = true')
      const warm = await lens.refresh(signal)
      expect(warm).toMatchObject({ indexed: 50_000, parsed: 1, reused: 49_999 })
      expect(lens.query('freshMarker').matches[0]?.path).toBe('part0/item0.ts')
      const updated = performance.now()
      const reopened = new ProjectLens(root,cachePath)
      const restart = await reopened.refresh(signal)
      expect(restart).toMatchObject({indexed:50_000, parsed:0, reused:50_000})
      expect(reopened.query('freshMarker').matches[0]?.path).toBe('part0/item0.ts')
      expect(reopened.query('calculateOrder49999').matches[0]?.path).toBe('part499/item49999.ts')
      console.log(JSON.stringify({ coldMs: indexed - start, queryMs: query - indexed, updateMs: updated - updateStart, reopenMs:performance.now()-updated, cold, warm, restart }))
    } finally { await rm(root, { recursive: true, force: true, maxRetries: 4 }) }
  }, 600_000)
})
