import { describe, expect, it } from 'vitest'
import { baseName } from './base-name'

describe('baseName', () => {
  it('returns the final segment of a posix path', () => {
    expect(baseName('src/app/main.ts')).toBe('main.ts')
    expect(baseName('a/b/c/d.tsx')).toBe('d.tsx')
  })

  it('returns a bare name unchanged', () => {
    expect(baseName('main.ts')).toBe('main.ts')
    expect(baseName('file')).toBe('file')
  })

  it('ignores trailing separators', () => {
    expect(baseName('src/app/')).toBe('app')
    expect(baseName('src/')).toBe('src')
    expect(baseName('a/b///')).toBe('b')
  })

  it('handles windows-style and mixed separators', () => {
    expect(baseName('C:\\Users\\x\\prog.exe')).toBe('prog.exe')
    expect(baseName('a\\b\\c.ts')).toBe('c.ts')
    expect(baseName('a/b\\c.ts')).toBe('c.ts')
  })

  it('falls back to the input when there is no usable segment', () => {
    expect(baseName('')).toBe('')
    expect(baseName('/')).toBe('/')
  })
})
