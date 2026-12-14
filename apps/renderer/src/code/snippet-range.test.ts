import { expect, test } from 'vitest'
import { snippetStartColumn } from './snippet-range'

test.each([
  ['!bcdn', 2, ['!bcdn'], 1],
  ['   !Bc', 5, ['!bcdn'], 4],
  ['<div>!bcdn', 7, ['!bcdn'], 6],
  ['display: @med', 11, ['@media'], 10],
  ['log.de', 5, ['de', 'log.debug'], 1],
  ['dialog.de', 8, ['log.debug'], 8],
  ['!value', 2, ['value'], 2],
  ['foo.bar', 5, ['bar', '.baz'], 5],
  ['abc', 1, ['!abc'], 1],
  ['v-', 3, ['v-for'], 1],
  ['', 1, ['!bcdn'], 1]
] as const)('replaces the declared snippet trigger in %s', (line, start, prefixes, expected) => {
  expect(snippetStartColumn(line, start, prefixes)).toBe(expected)
})
