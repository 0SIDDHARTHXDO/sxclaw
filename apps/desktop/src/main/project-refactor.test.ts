import { describe, expect, it } from 'vitest'
import type { ProjectRefactorInput } from '@openassist/shared-contracts'
import { planProjectChanges } from './project-refactor'
import { sourceHash } from './rename-transaction'

const model = 'export function price(n: number) { return n * 2 }\nexport const currency = "INR"\n'
const files = new Map([
  ['/src/math.ts', model],
  ['/src/app.ts', "import { price as quote, currency } from './math'\nexport const total = quote(2) + currency\n"],
  ['/src/other.ts', 'export const other = 3\n'],
  ['/src/missing.ts','export const result = price(2) + currency\n']
])
const run = (action: ProjectRefactorInput['action'], value: string, select: string, path = 'src/math.ts', sources = files) => {
  const content = sources.get('/' + path)!
  const start = content.indexOf(select)
  return planProjectChanges({ action, path, value, start, end: start + select.length, baseHash: sourceHash(content) }, sources)
}
describe('Project refactoring in a virtual compiler host', () => {
  it.each(['src/other.ts', 'src/new.ts'])('moves into %s and rewrites named import aliases', path => {
    const changes = run('move', path, model.split('\n')[0]!)
    expect(changes.find(c => c.path === 'src/math.ts')?.next).toContain('export { price } from')
    expect(changes.find(c => c.path === path)?.next).toContain('function price')
    const app = changes.find(c => c.path === 'src/app.ts')!.next
    expect(app).toContain('price as quote')
    expect(app).toContain('quote(2)')
    expect(app).toContain(path.slice(3,-3))
    expect(app).toContain('./math')
  })
  it('extracts a named function with its typed argument', () => {
    const change = run('extractFunction','double','n * 2')[0]!
    expect(change.next).toContain('double(n)')
    expect(change.next).toContain('function double(n: number)')
  })
  it('prevents a type-compatible local shadow from intercepting an extracted function', () => {
    const sources = new Map(files).set('/src/math.ts',
      'export function price(n: number, double: (x: number) => number) { return n * 2 }')
    expect(() => run('extractFunction','double','n * 2','src/math.ts',sources)).toThrow(/already used/)
    sources.set('/src/math.ts', model + '// double\n')
    expect(run('extractFunction','double','n * 2','src/math.ts',sources)[0]?.next).toContain('function double')
  })
  it('extracts a named local constant', () => {
    const change = run('extractConstant','amount','n * 2')[0]!
    expect(change.next).toContain('const amount')
    expect(change.next).toContain('return amount')
  })
  it('repairs missing imports and refuses multiple exporters', () => {
    const [change] = run('fixImports','','','src/missing.ts')
    expect(change?.next).toMatch(/import \{ (?=price, currency|currency, price).* \} from ['"].\/math['"]/)
    const ambiguous = new Map(files).set('/src/b.ts','export const price = () => 1')
    expect(() => run('fixImports','','','src/missing.ts',ambiguous)).toThrow(/Choose the import/)
  })
  it('repairs moved relative imports with aliases and retains the JS extension', () => {
    const sources = new Map(files).set('/src/old.ts', "import {price as cost} from '../old/math.js'\nexport const sale = cost(21)")
    const [change] = run('fixImports','','','src/old.ts',sources)
    expect(change?.next).toContain("import {price as cost} from './math.js'")
    sources.set('/lib/math.ts', model)
    expect(() => run('fixImports','','','src/old.ts',sources)).toThrow(/Choose the path/)
  })
  it('updates imports that resolve through a configured alias and preserves a type export', () => {
    const source = 'export interface Item { price: number }\r\n'
    const sources = new Map([
      ['/src/item.ts',source],
      ['/src/view.ts',"import type { Item as Product } from '@/item'\r\nexport const p: Product = {price: 42}\r\n"]
    ])
    const changes = planProjectChanges({action:'move',value:'src/new.ts',path:'src/item.ts',baseHash:sourceHash(source),
      start:0,end:source.trim().length},sources,JSON.stringify({ compilerOptions:{baseUrl:'.',paths:{'@/*':['src/*']}} }))
    expect(changes.find(change=>change.path==='src/view.ts')?.next).toMatch(/Item as Product.*new/)
    expect(changes.find(change=>change.path==='src/item.ts')?.next).toContain('export { type Item }')
  })
  it('rejects escapes, stale content, duplicate declarations and invalid selections', () => {
    for (const path of ['../x.ts','/etc/x.ts','src/.hidden.js','C:/x.ts','node_modules/x.ts','src/math.ts']) {
      expect(() => run('move',path,model)).toThrow()
    }
    expect(() => run('move','src/other.ts','')).toThrow()
    expect(() => planProjectChanges({action:'move',start:0,end:20,path:'src/math.ts',value:'x.ts',baseHash:'wrong'},files)).toThrow(/changed/)
    expect(() => run('extractFunction','price','n * 2')).toThrow()
  })
})
