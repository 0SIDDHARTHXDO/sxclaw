import { describe, it, expect } from 'vitest'
import {
  accessStripe, formatFileSize, groupThousands, formatModified,
  indexSummary, indexProgressLabel, indexFraction, stillIndexingNote,
  folderResidency, breadcrumbs, filterFiles, compareFiles, sortFiles,
  fileContextMenu, folderError, filesEmptyCopy, folderEmptyCopy, fileAccessibleName,
  matchFilesShortcut, flatFileOrder, moveFileSelection, toggleFileSelection, fileRangeIds,
  selectedFiles, canExcludeFile, canAttachFile,
  DEFAULT_EXCLUSIONS, type FolderScope, type FileItem,
} from './filesModel'

const NOW = new Date(2026, 5, 15, 12, 0, 0).getTime()
const DAY = 86_400_000

function folder(over: Partial<FolderScope> = {}): FolderScope {
  return {
    id: 'f1', name: 'Invoices', path: '/Users/sid/Invoices', access: 'read',
    index: { status: 'done', fileCount: 128 }, residency: 'on-device', exclusions: [], ...over,
  }
}
function file(over: Partial<FileItem> = {}): FileItem {
  return {
    id: 'i1', name: 'Q3-report', ext: 'pdf', kind: 'pdf', sizeBytes: 245_760,
    modifiedMs: NOW - 2 * 3_600_000, usedByCount: 2, access: 'read', ...over,
  }
}

describe('access stripe', () => {
  it('maps access to the 2 px left stripe colour', () => {
    expect(accessStripe('read')).toBe('signal')
    expect(accessStripe('read-write')).toBe('volt')
    expect(accessStripe('excluded')).toBe('none')
  })
})

describe('formatFileSize', () => {
  it('scales through units with ≤1 decimal', () => {
    expect(formatFileSize(0)).toBe('0 B')
    expect(formatFileSize(512)).toBe('512 B')
    expect(formatFileSize(1024)).toBe('1 KB')
    expect(formatFileSize(245_760)).toBe('240 KB')
    expect(formatFileSize(1_572_864)).toBe('1.5 MB')
    expect(formatFileSize(5_368_709_120)).toBe('5 GB')
  })
  it('guards bad input', () => {
    expect(formatFileSize(-1)).toBe('')
    expect(formatFileSize(NaN)).toBe('')
  })
})
describe('groupThousands', () => {
  it('inserts comma separators', () => {
    expect(groupThousands(0)).toBe('0')
    expect(groupThousands(128)).toBe('128')
    expect(groupThousands(4210)).toBe('4,210')
    expect(groupThousands(12_800)).toBe('12,800')
    expect(groupThousands(1_234_567)).toBe('1,234,567')
  })
  it('truncates fractions before grouping', () => {
    expect(groupThousands(4210.9)).toBe('4,210')
  })
})

describe('formatModified', () => {
  it('uses relative buckets then falls back to a date', () => {
    expect(formatModified(NOW + 5000, NOW)).toBe('soon')
    expect(formatModified(NOW - 30_000, NOW)).toBe('just now')
    expect(formatModified(NOW - 5 * 60_000, NOW)).toBe('5m')
    expect(formatModified(NOW - 3 * 3_600_000, NOW)).toBe('3h')
    expect(formatModified(NOW - 2 * DAY, NOW)).toBe('2d')
  })
  it('formats an ISO-style date past a week', () => {
    const old = new Date(2026, 0, 9, 8, 0, 0).getTime()
    expect(formatModified(old, NOW)).toBe('2026-01-09')
  })
})

describe('index copy', () => {
  it('summarises queued, indexing, and done folders', () => {
    expect(indexSummary({ status: 'queued' })).toBe('Queued for indexing')
    expect(indexSummary({ status: 'indexing', indexed: 4210, total: 12_800 })).toBe('Indexing 4,210 of 12,800')
    expect(indexSummary({ status: 'indexing', indexed: 4210 })).toBe('Indexing 4,210 of …')
    expect(indexSummary({ status: 'done', fileCount: 12_800 })).toBe('12,800 files')
    expect(indexSummary({ status: 'done', fileCount: 1 })).toBe('1 file')
  })
  it('builds the progressbar valuetext and fraction', () => {
    expect(indexProgressLabel({ status: 'indexing', indexed: 4210, total: 12_800 })).toBe('4,210 of 12,800 files')
    expect(indexProgressLabel({ status: 'indexing', indexed: 4210 })).toBe('4,210 of ? files')
    expect(indexFraction({ status: 'indexing', indexed: 6400, total: 12_800 })).toBeCloseTo(0.5)
    expect(indexFraction({ status: 'indexing', indexed: 4210 })).toBe(0)
    expect(indexFraction({ status: 'indexing', indexed: 20, total: 10 })).toBe(1)
  })
})

describe('stillIndexingNote', () => {
  it('counts indexing and queued folders, else null', () => {
    expect(stillIndexingNote([folder(), folder()])).toBeNull()
    expect(stillIndexingNote([folder({ index: { status: 'indexing', indexed: 1, total: 9 } })])).toBe('Still indexing 1 folder')
    expect(stillIndexingNote([
      folder({ index: { status: 'indexing', indexed: 1, total: 9 } }),
      folder({ index: { status: 'queued' } }),
      folder(),
    ])).toBe('Still indexing 2 folders')
  })
})
describe('folderResidency', () => {
  it('shows cloud only when the workspace allows it and the folder is cloud', () => {
    expect(folderResidency(folder({ residency: 'cloud' }), true)).toBe('cloud')
    expect(folderResidency(folder({ residency: 'cloud' }), false)).toBe('on-device')
    expect(folderResidency(folder({ residency: 'on-device' }), true)).toBe('on-device')
  })
})

describe('breadcrumbs', () => {
  it('splits POSIX and Windows paths and accumulates', () => {
    expect(breadcrumbs('/Users/sid/Invoices')).toEqual([
      { id: 'Users', label: 'Users', path: 'Users' },
      { id: 'Users/sid', label: 'sid', path: 'Users/sid' },
      { id: 'Users/sid/Invoices', label: 'Invoices', path: 'Users/sid/Invoices' },
    ])
    expect(breadcrumbs('C:\\Work\\SXCLAW').map((c) => c.label)).toEqual(['C:', 'Work', 'SXCLAW'])
    expect(breadcrumbs('')).toEqual([])
  })
})

describe('filterFiles', () => {
  it('matches on name, case-insensitively', () => {
    const items = [file({ id: 'a', name: 'Q3-report' }), file({ id: 'b', name: 'budget' })]
    expect(filterFiles(items, '').length).toBe(2)
    expect(filterFiles(items, 'q3').map((f) => f.id)).toEqual(['a'])
    expect(filterFiles(items, '  BUD ').map((f) => f.id)).toEqual(['b'])
  })
})

describe('sorting', () => {
  it('keeps folders ahead of files then applies the key', () => {
    const items = [
      file({ id: 'file-b', name: 'beta', kind: 'pdf' }),
      file({ id: 'dir-z', name: 'zeta', kind: 'folder' }),
      file({ id: 'file-a', name: 'alpha', kind: 'pdf' }),
    ]
    expect(sortFiles(items, 'name').map((f) => f.id)).toEqual(['dir-z', 'file-a', 'file-b'])
  })
  it('sorts size, modified, and used-by descending', () => {
    const a = file({ id: 'a', sizeBytes: 100, modifiedMs: 1, usedByCount: 1 })
    const b = file({ id: 'b', sizeBytes: 300, modifiedMs: 3, usedByCount: 9 })
    expect([...[a, b]].sort((x, y) => compareFiles(x, y, 'size')).map((f) => f.id)).toEqual(['b', 'a'])
    expect([...[a, b]].sort((x, y) => compareFiles(x, y, 'modified')).map((f) => f.id)).toEqual(['b', 'a'])
    expect([...[a, b]].sort((x, y) => compareFiles(x, y, 'used-by')).map((f) => f.id)).toEqual(['b', 'a'])
  })
})
describe('fileContextMenu', () => {
  it('labels Reveal per platform and marks Exclude dangerous', () => {
    expect(fileContextMenu('mac').find((m) => m.id === 'reveal')?.label).toBe('Reveal in Finder')
    expect(fileContextMenu('windows').find((m) => m.id === 'reveal')?.label).toBe('Reveal in Explorer')
    expect(fileContextMenu('linux').find((m) => m.id === 'reveal')?.label).toBe('Show in file manager')
    expect(fileContextMenu('mac').find((m) => m.id === 'exclude')?.danger).toBe(true)
    expect(fileContextMenu('mac').map((m) => m.id)).toEqual(['open', 'reveal', 'attach', 'exclude', 'copy-path'])
  })
})

describe('folderError', () => {
  it('returns null for a healthy folder', () => {
    expect(folderError(folder())).toBeNull()
  })
  it('reports missing, denied, and offline states with actions', () => {
    expect(folderError(folder({ missing: true }))).toEqual({
      glyph: 'missing', message: 'Folder not found', actions: ['locate', 'remove'],
    })
    expect(folderError(folder({ denied: true }))?.actions).toEqual(['open-settings', 'remove'])
    expect(folderError(folder({ offline: true }))).toEqual({
      glyph: 'offline', message: 'Folder offline', actions: ['remove'],
    })
  })
})

describe('empty copy', () => {
  it('explains the files boundary and offers Add folder', () => {
    expect(filesEmptyCopy().action).toBe('Add folder')
    expect(filesEmptyCopy().title).toContain('only read folders you add')
  })
  it('switches folder copy on an active query', () => {
    expect(folderEmptyCopy(false).title).toBe('This folder is empty.')
    expect(folderEmptyCopy(true).title).toBe('No files match.')
  })
})

describe('fileAccessibleName', () => {
  it('reads name, access, size, modified, used-by, and writer', () => {
    expect(fileAccessibleName(file(), NOW)).toBe('Q3-report, Read, 240 KB, modified 2h, used by 2 tasks')
    expect(fileAccessibleName(file({ usedByCount: 1 }), NOW)).toContain('used by 1 task')
    expect(fileAccessibleName(file({ usedByCount: 0 }), NOW)).not.toContain('used by')
    expect(fileAccessibleName(file({ access: 'excluded', writtenBy: { taskId: 't1', taskTitle: 'Reconcile Q3' } }), NOW))
      .toContain('written by Reconcile Q3')
  })
})

describe('constants', () => {
  it('prefills the sensitive exclusion globs', () => {
    expect(DEFAULT_EXCLUSIONS).toEqual(['node_modules', '.git', '*.key', '*.pem'])
  })
})

describe('keyboard + selection (§11.3 pt14/pt6)', () => {
  const items = [file({ id: 'a' }), file({ id: 'b' }), file({ id: 'c' })]
  const order = flatFileOrder(items)

  it('resolves the §11.3 pt14 file shortcuts and ignores the rest', () => {
    expect(matchFilesShortcut('j', false)).toBe('down')
    expect(matchFilesShortcut('ArrowDown', false)).toBe('down')
    expect(matchFilesShortcut('k', false)).toBe('up')
    expect(matchFilesShortcut('Enter', false)).toBe('open')
    expect(matchFilesShortcut(' ', false)).toBe('quick-look')
    expect(matchFilesShortcut('Delete', false)).toBe('exclude')
    expect(matchFilesShortcut('Backspace', false)).toBe('exclude')
    expect(matchFilesShortcut('A', true, true)).toBe('attach') // Ctrl+Shift+A
    expect(matchFilesShortcut('a', true)).toBeNull()   // Ctrl+A alone is not a Files shortcut
    expect(matchFilesShortcut('Delete', true)).toBeNull() // Ctrl wins, no mapping
    expect(matchFilesShortcut('z', false)).toBeNull()
  })

  it('flattens sorted items and moves J/K clamped, null-wrapping to first/last', () => {
    expect(order).toEqual(['a', 'b', 'c'])
    expect(moveFileSelection(order, null, 1)).toBe('a')
    expect(moveFileSelection(order, null, -1)).toBe('c')
    expect(moveFileSelection(order, 'a', 1)).toBe('b')
    expect(moveFileSelection(order, 'a', -1)).toBe('a')
    expect(moveFileSelection(order, 'c', 1)).toBe('c')
    expect(moveFileSelection(order, 'zzz', 1)).toBe('a')
    expect(moveFileSelection([], 'a', 1)).toBeNull()
  })

  it('toggles selection and builds the Shift+click inclusive range', () => {
    expect(toggleFileSelection([], 'a')).toEqual(['a'])
    expect(toggleFileSelection(['a', 'b'], 'a')).toEqual(['b'])
    expect(fileRangeIds(order, 'a', 'c')).toEqual(['a', 'b', 'c'])
    expect(fileRangeIds(order, 'c', 'a')).toEqual(['a', 'b', 'c']) // direction-independent
    expect(fileRangeIds(order, 'b', 'b')).toEqual(['b'])
    expect(fileRangeIds(order, 'zzz', 'b')).toEqual(['b']) // unknown anchor → just the click
    expect(fileRangeIds(order, 'a', 'zzz')).toEqual([])    // unknown click → nothing
  })

  it('resolves a selection set to files in list order and guards exclude / attach', () => {
    expect(selectedFiles(items, ['c', 'a']).map((f) => f.id)).toEqual(['a', 'c'])
    expect(selectedFiles(items, [])).toEqual([])
    expect(canExcludeFile(file({ access: 'read' }))).toBe(true)
    expect(canExcludeFile(file({ access: 'excluded' }))).toBe(false)
    expect(canAttachFile(file())).toBe(true)
    expect(canAttachFile(file({ missing: true }))).toBe(false)
  })
})



