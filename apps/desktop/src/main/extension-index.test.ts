import { expect, it, vi } from 'vitest'
import { extensionIndex } from './extension-index'

it('reopens a partial extension index and handles a BOM', async () => {
  const read = vi.fn(async () => '\uFEFF[{"version":"1.0.0"}]').mockResolvedValueOnce('[{')
  await expect(extensionIndex(read)).resolves.toEqual([{version:'1.0.0'}])
  expect(read).toHaveBeenCalledTimes(2)
})

it('distinguishes a new extension directory from a permission error', async () => {
  const failure = (code:string) => async () => { throw Object.assign(new Error(code), {code}) }
  await expect(extensionIndex(failure('ENOENT'))).resolves.toEqual([])
  await expect(extensionIndex(failure('EACCES'))).rejects.toThrow('EACCES')
})

it('reports a persistently malformed index after bounded retries', async () => {
  const read = vi.fn(async () => '[{')
  await expect(extensionIndex(read)).rejects.toThrow('refresh Extension tools')
  expect(read).toHaveBeenCalledTimes(5)
})
