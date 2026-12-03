/// <reference types="node" />
import { describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
// JS command is also the source inventory used by release/CI checks.
// @ts-expect-error Script is deliberately executable without a build step.
import { inventoryNativeSelects, nativeSelectSites } from '../../../../scripts/check-native-selects.mjs'

describe('native select source inventory', () => {
  it('ignores comments, string examples and compatibility option data', () => {
    expect(nativeSelectSites('// <select>\nconst example = "<select>"; const view = <NativeSelect><option value="a">A</option></NativeSelect>')).toEqual([])
  })
  it('reports actual JSX and createElement controls with exact locations', () => {
    expect(nativeSelectSites('const a = <select />;\nconst b = React.createElement("select");', 'test.tsx')).toEqual([
      { file: 'test.tsx', line: 1, column: 11, kind: 'jsx' },
      { file: 'test.tsx', line: 2, column: 11, kind: 'createElement' },
    ])
  })
  it('contains no native select controls anywhere in renderer production sources', () => {
    const root = fileURLToPath(new URL('../', import.meta.url))
    expect(inventoryNativeSelects(root)).toEqual([])
  })
})
