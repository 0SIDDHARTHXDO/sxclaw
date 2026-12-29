import { expect, it } from 'vitest'
import { bisectRegression, deltaDebug } from './debug'

it('terminates on irreducible failures and minimizes scattered dependencies', () => {
  const input = Array.from({length: 129}, (_, i) => i)
  let attempts = 0
  expect(deltaDebug(input, xs => {
    if (++attempts > 400) throw Error('Reduction did not terminate')
    return xs.length === input.length
  })).toEqual(input)
  expect(deltaDebug(input, xs => [1, 39, 128].every(x => xs.includes(x)))).toEqual([1, 39, 128])
  expect(deltaDebug([1], () => true)).toEqual([])
})

it('refuses invalid baselines instead of blaming an arbitrary change', async () => {
  let selected = 0
  const run = (failure: number) => bisectRegression({
    commits: Array.from({length: 20}, (_, i) => ({hash: String(i), subject: 'revision'})),
    checkout: async hash => { selected = Number(hash) },
    runOracle: async () => selected < failure
  })
  expect(await run(0)).toHaveProperty('error')
  expect(await run(20)).toHaveProperty('error')
  expect(await run(7)).toMatchObject({culprit:{hash:'7'}, goodHash:'6'})
  expect(selected).toBe(7)
})
