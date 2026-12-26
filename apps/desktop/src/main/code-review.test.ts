import { describe, expect, it } from 'vitest'
import { reviewDiff } from './code-review'

const review = (after: string, before = '', path = 'price.test.ts') => reviewDiff({
  before, after, path, change: 'modify', toPath: null, binary: false, addedLines: 0, removedLines: 0
})

describe('local patch review', () => {
  it('avoids reporting comments, embedded strings and previously existing warnings', () => {
    const code = 'debugger;\nconst message = "test.only";\n// debugger;\n'
    expect(review('\n' + code, code)).toEqual([])
    expect(review(code + 'debugger;\n', code)).toMatchObject([{line: 4}])
  })
  it('locates new async, ignored error and test coverage risks', () => {
    const results = review('items.forEach(async item => save(item));\ntry { load() } catch {}\ntest.only("x", () => 1)')
    expect(results.map(result => result.line)).toEqual([1, 2, 3])
    expect(results.every(result => result.severity === 'warning')).toBe(true)
  })
  it('bounds output, flags invalid JSON, syntax regressions and merge markers', () => {
    expect(review('debugger;\n'.repeat(25))).toHaveLength(12)
    expect(review('{', '{}', 'data.json')).toMatchObject([{severity:'error'}])
    expect(review('export const price: =', 'export const price = 1')).toMatchObject([{severity:'error'}])
    expect(review('<<<<<<< HEAD\n', '', 'app.py')).toMatchObject([{severity:'error'}])
  })
})
