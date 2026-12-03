import { describe, expect, it } from 'vitest'
import { BANNED_ERROR_PHRASES } from '@openassist/shared-contracts'
import { en } from '../locales/en'
import { hi } from '../locales/hi'
import { opError } from '../errors/opError'
import { memoryErrorToSx, memoryItemsErrorToSx, type MemoryItemsOp, type MemoryOp } from './memoryErrorModel'

const OPS: readonly MemoryOp[] = ['load', 'save', 'undo', 'search', 'append', 'redactions']

describe('memoryErrorToSx', () => {
  it('titles every memory operation from its own locale key', () => {
    const titles = OPS.map((op) => memoryErrorToSx(opError(op, { code: 'E-MEM', message: 'disk full' }), en).what)
    expect(titles).toEqual([
      en.memoryErrLoad, en.memoryErrSave, en.memoryErrUndo, en.memoryErrSearch, en.memoryErrAppend, en.memoryErrRedactions
    ])
    // Every title is distinct, specific, and never the banned generic phrase.
    expect(new Set(titles).size).toBe(OPS.length)
    for (const title of titles) {
      for (const phrase of BANNED_ERROR_PHRASES) expect(title).not.toContain(phrase)
    }
  })

  it('keeps the backend cause in Why and localizes the title to Hindi', () => {
    const sx = memoryErrorToSx(opError('save', { code: 'E-MEM-WRITE', message: 'The memory file is locked.' }), en)
    expect(sx.why).toBe('The memory file is locked.')
    expect(memoryErrorToSx(opError('search', 'x'), hi).what).toBe(hi.memoryErrSearch)
    expect(memoryErrorToSx(opError('redactions', 'x'), hi).what).toBe(hi.memoryErrRedactions)
  })
})

describe('memoryItemsErrorToSx', () => {
  it('titles the manage and import ops distinctly and localizes to Hindi', () => {
    const ops: readonly MemoryItemsOp[] = ['manage', 'import']
    const titles = ops.map((op) => memoryItemsErrorToSx(opError(op, 'x'), en).what)
    expect(titles).toEqual([en.memoryErrItemsManage, en.memoryErrItemsImport])
    expect(new Set(titles).size).toBe(2)
    expect(memoryItemsErrorToSx(opError('import', 'x'), hi).what).toBe(hi.memoryErrItemsImport)
  })
})
