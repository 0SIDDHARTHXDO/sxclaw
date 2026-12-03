// §31 operation errors for the Settings ▸ Memory surface (MemoryPanel). It follows
// the same shape as `code/codeErrorModel`: each store operation is a stable,
// locale-free id and the panel supplies the localized "What happened" title at render
// time, so the raw cause is preserved in Why/Details and the title is never generic.
import type { SxError } from '@openassist/shared-contracts'
import { presentOpError, type OpError } from '../errors/opError'

export type MemoryOp = 'load' | 'save' | 'undo' | 'search' | 'append' | 'redactions'

export type MemoryErrorKey =
  | 'memoryErrLoad'
  | 'memoryErrSave'
  | 'memoryErrUndo'
  | 'memoryErrSearch'
  | 'memoryErrAppend'
  | 'memoryErrRedactions'

const MEMORY_OP_TITLE: Record<MemoryOp, MemoryErrorKey> = {
  load: 'memoryErrLoad',
  save: 'memoryErrSave',
  undo: 'memoryErrUndo',
  search: 'memoryErrSearch',
  append: 'memoryErrAppend',
  redactions: 'memoryErrRedactions'
}

export function memoryErrorToSx(
  err: OpError<MemoryOp>,
  text: Record<MemoryErrorKey, string>
): SxError {
  return presentOpError(err, (op) => text[MEMORY_OP_TITLE[op]])
}

// The scoped memory-items manager (MemoryItemsPanel) has ONE manage IPC plus a local
// import-validation condition: `manage` covers any apply() failure (create/update/delete/
// policy/export/import), `import` is the local "that file is not a memory export" refusal
// (its localized text carries the cause).
export type MemoryItemsOp = 'manage' | 'import'

export type MemoryItemsErrorKey = 'memoryErrItemsManage' | 'memoryErrItemsImport'

const MEMORY_ITEMS_OP_TITLE: Record<MemoryItemsOp, MemoryItemsErrorKey> = {
  manage: 'memoryErrItemsManage',
  import: 'memoryErrItemsImport'
}

export function memoryItemsErrorToSx(
  err: OpError<MemoryItemsOp>,
  text: Record<MemoryItemsErrorKey, string>
): SxError {
  return presentOpError(err, (op) => text[MEMORY_ITEMS_OP_TITLE[op]])
}
