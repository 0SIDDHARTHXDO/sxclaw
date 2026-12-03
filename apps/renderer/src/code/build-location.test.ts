import { describe, expect, it } from 'vitest'
import { firstBuildLocation } from './build-location'

describe('firstBuildLocation', () => {
  it('finds a compiler-style file(line,col) location', () => {
    expect(firstBuildLocation('src/main.ts(12,5): error TS2322: bad type')).toEqual({ file: 'src/main.ts', line: 12 })
  })
  it('finds a file:line:col location', () => {
    expect(firstBuildLocation('error at ./src/app.ts:7:3')).toEqual({ file: './src/app.ts', line: 7 })
  })
  it('returns null when the output has no location', () => {
    expect(firstBuildLocation('BUILD FAILED')).toBeNull()
    expect(firstBuildLocation('12 errors')).toBeNull()
  })
})
