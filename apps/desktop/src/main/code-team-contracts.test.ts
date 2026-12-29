import { expect, it } from 'vitest'
import { checkTeamImports } from './code-team-contracts'

it.each([
  ['import value from "./api.mjs"', 'export default 3', 'export const value = 3'],
  ['export {value as result} from "./api.mjs"', 'export const value = 4', 'export const count = 4'],
  ['export {default as result} from "./api.mjs"', 'export default 3', '']
])('blocks a broken batch contract for %s', (consumer, before, after) => {
  const batch = (body: string) => new Map([['entry.ts', consumer], ['api.mts', body]])
  expect(() => checkTeamImports(batch(before), batch(after))).toThrow(/New missing export/)
  expect(() => checkTeamImports(batch(after), batch(after))).not.toThrow()
})
it('leaves CommonJS and wildcard exports for project verification', () => {
  for (const body of ['module.exports = 3', 'export * from "./lib"']) {
    expect(() => checkTeamImports(new Map(), new Map([
      ['entry.ts', 'import api from "./api"'], ['api.js', body]
    ]))).not.toThrow()
  }
})
